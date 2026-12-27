using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;

namespace XyraL.Toolbox.Engine
{
    public class CopyItem { public string path, local; public bool dir; public long size; }

    /// <summary>One thing in the queue: some files or folders, going one way.</summary>
    public class CopyJob
    {
        public string id, ip, name, to, state = "waiting", error, now; public bool up, check, part;
        public List<string> paths = new List<string>(); public List<CopyItem> items = new List<CopyItem>();
        public long total, done, made, ended, hold; public int files, ready; public string half;
        [JsonIgnore] internal volatile string Ask; [JsonIgnore] internal CancellationTokenSource Cts; [JsonIgnore] internal long Moved, Checked, Beat, Next, Sent;
        [JsonIgnore] internal readonly Queue<(long t, long b)> Pace = new Queue<(long, long)>();
        internal bool Open => state != "done" && state != "failed";
    }

    /// <summary>
    /// Copies files one after another. Every job can be paused and goes on where it stopped, also after a lost
    /// connection or when the app was closed. A big file gets its real name only once all of it is there.
    /// </summary>
    public class Copies : IDisposable
    {
        const long Big = 4_000_000, Back = 4_000_000;
        /// <summary>
        /// When the network goes away, the file server only notices after a minute, and then cuts the file where
        /// it was. Going on before that would leave a hole in the file, so an upload waits it out.
        /// </summary>
        static readonly int Hold = int.TryParse(Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_HOLD"), out var h) ? h : 70000;
        readonly string _dir; readonly Func<int> _ftpPort, _shellPort; readonly Func<string, CancellationToken, Task<Helper>> _help; readonly Action<string, object> _emit; readonly Action<bool> _busy;
        readonly object _lock = new object(); readonly List<CopyJob> _jobs; bool _loop, _closed; CopyJob _now; long _told;

        string List => Path.Combine(_dir, "list.json");
        string Log(CopyJob j) => Path.Combine(_dir, j.id + ".done");
        public bool Running { get { lock (_lock) return _now != null; } }

        public Copies(string dir, Func<int> ftpPort, Func<int> shellPort, Func<string, CancellationToken, Task<Helper>> help, Action<string, object> emit, Action<bool> busy)
        {
            _dir = dir; _ftpPort = ftpPort; _shellPort = shellPort; _help = help; _emit = emit; _busy = busy; Directory.CreateDirectory(dir);
            try { _jobs = File.Exists(List) ? JsonConvert.DeserializeObject<List<CopyJob>>(File.ReadAllText(List)) ?? new List<CopyJob>() : new List<CopyJob>(); }
            catch (JsonException) { _jobs = new List<CopyJob>(); }
            _jobs.RemoveAll(j => j.state == "done" || j.id == null);
            foreach (var j in _jobs.Where(j => j.Open)) { if (j.state != "paused") j.error = "It stopped when the app was closed."; j.state = "paused"; }
            foreach (var f in Directory.GetFiles(dir, "*.done")) if (!_jobs.Any(j => j.id == Path.GetFileNameWithoutExtension(f))) try { File.Delete(f); } catch (IOException) { }
        }

        // ── What the page can do ──
        static object View(CopyJob j) => new { j.id, j.up, j.name, j.to, j.state, j.error, j.total, j.done, j.files, j.ready, j.made, j.ended, j.check, next = j.state == "lost" ? j.Next : 0, local = j.items.FirstOrDefault()?.local };
        public object[] All() { lock (_lock) return _jobs.Select(View).ToArray(); }
        void Changed() { object[] v; lock (_lock) { if (_closed) return; Save(); v = _jobs.Select(View).ToArray(); } _emit("copies", v); }
        void Save() { try { Files.WriteAtomic(List, JsonConvert.SerializeObject(_jobs)); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { } }

        public string Add(CopyJob j)
        {
            j.id = Guid.NewGuid().ToString("N").Substring(0, 12); j.made = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            lock (_lock)
            {
                if (!j.up)
                {
                    // Never over something on the PC, and never the same place as a copy that is still coming.
                    var taken = new HashSet<string>(_jobs.SelectMany(x => x.items).Select(x => x.local), StringComparer.OrdinalIgnoreCase);
                    foreach (var i in j.items)
                    {
                        var n = Files.SafeName(PsPath.Name(i.path)); i.local = Path.Combine(j.to, n);
                        for (int k = 2; File.Exists(i.local) || Directory.Exists(i.local) || File.Exists(i.local + ".part") || !taken.Add(i.local); k++)
                            i.local = Path.Combine(j.to, i.dir ? $"{n} ({k})" : $"{Path.GetFileNameWithoutExtension(n)} ({k}){Path.GetExtension(n)}");
                    }
                }
                _jobs.Add(j);
            }
            Changed(); Go(); return j.id;
        }

        public void Do(string id, string what)
        {
            lock (_lock)
            {
                var j = _jobs.FirstOrDefault(x => x.id == id); if (j == null) return;
                switch (what)
                {
                    case "pause": if (j == _now) Stop(j, "pause"); else if (j.state == "waiting") { j.state = "paused"; j.error = null; } break;
                    case "resume": if (j.state == "paused" || j.state == "failed") { j.state = "waiting"; j.error = null; } else if (j.state == "lost") j.Next = 0; break;
                    case "first":
                        _jobs.Remove(j); _jobs.Insert(0, j); if (j.state != "done" && j != _now) { j.state = "waiting"; j.error = null; if (_now != null) Stop(_now, "yield"); }
                        break;
                    case "remove": if (j == _now) Stop(j, "remove"); else { _jobs.Remove(j); if (j.part) _ = Tidy(j); Forget(j); } break;
                }
            }
            Changed(); Go();
        }

        public void DoAll(string what)
        {
            string[] ids; lock (_lock) ids = _jobs.Where(j => what == "clear" ? j.state == "done" : what == "pause" ? j.state == "waiting" || j == _now : j.state == "paused").OrderBy(j => j == _now).Select(j => j.id).ToArray();
            // The running one goes last, or the next would start the moment it stops.
            foreach (var i in ids) Do(i, what == "clear" ? "remove" : what);
        }

        static void Stop(CopyJob j, string why) { j.Ask = why; try { j.Cts?.CancelAfter(3000); } catch (ObjectDisposedException) { } }
        void Forget(CopyJob j) { try { File.Delete(Log(j)); } catch (IOException) { } }

        // ── The work ──
        void Go() { lock (_lock) { if (_loop || _closed || !_jobs.Any(j => j.state == "waiting")) return; _loop = true; _busy(true); } _ = Task.Run(Loop); }

        async Task Loop()
        {
            while (true)
            {
                CopyJob j;
                lock (_lock)
                {
                    j = _closed ? null : _jobs.FirstOrDefault(x => x.state == "waiting"); _now = j;
                    if (j == null) { _loop = false; _busy(false); return; }
                    j.state = "running"; j.error = null; j.Ask = null; j.Cts = new CancellationTokenSource(); j.Pace.Clear(); j.Moved = 0; j.Sent = 0;
                }
                Changed(); await Work(j).ConfigureAwait(false);
                lock (_lock) { _now = null; j.Cts.Dispose(); j.Cts = null; if (j.Ask == "remove") { _jobs.Remove(j); Forget(j); } }
                Changed(); if (j.state == "done" && j.Ask != "remove") _emit("copydone", View(j));
            }
        }

        async Task Work(CopyJob j)
        {
            var ct = j.Cts.Token; j.Beat = Now; int turn = 0;
            using (var f = new Ftp(j.ip, _ftpPort()) { WantExact = true })
                while (true)
                {
                    try
                    {
                        if (j.hold - Unix > Hold) j.hold = 0; // the clock of this PC was changed
                        if (Unix < j.hold)
                        {
                            j.state = "lost"; j.Next = j.hold; Changed();
                            while (Unix < j.hold && j.Ask == null) await Task.Delay(200).ConfigureAwait(false);
                            if (j.Ask == null) { j.state = "running"; Changed(); }
                        }
                        if (j.Ask != null) { j.state = j.Ask == "yield" ? "waiting" : "paused"; if (j.Ask == "remove") await Tidy(j).ConfigureAwait(false); return; }
                        if (j.up) await Up(j, f, ct).ConfigureAwait(false); else await Down(j, f, ct).ConfigureAwait(false);
                        if (j.Ask == null) { j.state = "done"; j.done = j.total; j.ended = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); Forget(j); return; }
                    }
                    catch (OperationCanceledException) when (j.Ask != null) { Careful(j); }
                    catch (LinkError e)
                    {
                        Careful(j);
                        if (j.Ask == null)
                        {
                            if (j.Moved > 0) { turn = 0; j.Moved = 0; j.Beat = Now; }
                            if (Now - j.Beat > 30 * 60000) { j.state = "paused"; j.error = e.Message; return; }
                            // The PS5 may be restarting. It goes on by itself once the file server is back.
                            j.state = "lost"; j.error = e.Message; j.Pace.Clear(); j.Next = Math.Max(j.hold, Unix + new[] { 4000, 6000, 10000, 15000, 20000 }[Math.Min(turn++, 4)]); Changed();
                            while (Unix < j.Next && j.Ask == null) await Task.Delay(200).ConfigureAwait(false);
                            if (j.Ask == null) { j.state = "running"; Changed(); continue; }
                        }
                    }
                    catch (UserError e) { j.state = "failed"; j.error = e.Message; if (j.Ask != "remove") return; }
                    catch (Exception e) { j.state = "failed"; j.error = e is UnauthorizedAccessException ? "Windows does not allow that: " + e.Message : "Something went wrong: " + e.Message; if (j.Ask != "remove") return; }
                    if (j.Ask == "remove") { await Tidy(j).ConfigureAwait(false); return; }
                    j.state = j.Ask == "yield" ? "waiting" : "paused"; return;
                }
        }

        static long Unix => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        /// <summary>After an upload that did not end properly.</summary>
        static void Careful(CopyJob j) { if (j.up && j.Sent > 0) { j.hold = j.Sent + Hold; j.Sent = 0; } }
        static long Now => System.Diagnostics.Stopwatch.GetTimestamp() * 1000 / System.Diagnostics.Stopwatch.Frequency;

        /// <summary>Tells the page how far it is, four times a second.</summary>
        void Tell(CopyJob j, string now, long at, long moved)
        {
            j.Moved += moved; j.done = at; var t = Now; if (t - _told < 250) return; _told = t;
            j.Pace.Enqueue((t, j.Moved)); while (j.Pace.Count > 2 && t - j.Pace.Peek().t > 6000) j.Pace.Dequeue();
            var p = j.Pace.Peek(); var speed = t > p.t ? (j.Moved - p.b) * 1000.0 / (t - p.t) : 0; var of = j.total * (j.check ? 2 : 1); var k = at + j.Checked;
            _emit("copy", new { j.id, now, j.done, j.total, j.ready, j.files, k = of > 0 ? (double)k / of : 0, speed = (long)Math.Max(0, speed), left = speed > 1000 ? (long)((of - k) / speed) : -1 });
        }

        HashSet<string> Ready(CopyJob j) { var f = Log(j); return new HashSet<string>(File.Exists(f) ? File.ReadAllLines(f, Encoding.UTF8) : new string[0]); }
        void Tick(CopyJob j, string key) => File.AppendAllText(Log(j), key + "\n", new UTF8Encoding(false));
        static string Key(string rel, long size, long time) => size + "|" + time + "|" + rel;

        async Task Up(CopyJob j, Ftp f, CancellationToken ct)
        {
            var plan = new List<(string from, string rel, long size, long time)>(); var dirs = new List<string>(); int cut = 0;
            foreach (var x in j.paths)
            {
                void File1(string p, string rel) { var i = new FileInfo(p); plan.Add((p, rel, i.Length, i.LastWriteTimeUtc.Ticks)); }
                if (File.Exists(x)) { File1(x, Path.GetFileName(x)); continue; }
                if (!Directory.Exists(x)) throw new UserError(x + " is not there any more.");
                var root = Path.GetFileName(x.TrimEnd('\\')); cut = x.TrimEnd('\\').Length; dirs.Add(root);
                dirs.AddRange(Directory.GetDirectories(x, "*", SearchOption.AllDirectories).Select(d => root + d.Substring(cut).Replace('\\', '/')).OrderBy(d => d.Length));
                foreach (var p in Directory.GetFiles(x, "*", SearchOption.AllDirectories)) File1(p, root + p.Substring(cut).Replace('\\', '/'));
            }
            var ready = Ready(j); long at = 0; j.files = plan.Count; j.total = plan.Sum(x => x.size); j.Checked = 0;
            var todo = plan.Where(x => !ready.Contains(Key(x.rel, x.size, x.time))).ToList(); at = j.total - todo.Sum(x => x.size); j.ready = plan.Count - todo.Count; j.done = at; if (j.check) j.Checked = at;
            long need = todo.Where(x => x.size >= Big).Sum(x => x.size); var part = todo.FirstOrDefault(x => x.size >= Big);
            if (need > 0 && j.part) need -= await f.Size(Temp(PsPath.Join(j.to, part.rel), part.size, part.time), ct).ConfigureAwait(false) ?? 0;
            await Room(j, need, ct).ConfigureAwait(false); Changed();

            var there = new HashSet<string>();
            async Task Folder(string p) { if (p == "/" || there.Contains(p)) return; if (!await f.DirExists(p, ct).ConfigureAwait(false)) { await Folder(PsPath.Parent(p)).ConfigureAwait(false); await f.MakeDir(p, ct).ConfigureAwait(false); } there.Add(p); }
            await Folder(PsPath.Clean(j.to)).ConfigureAwait(false);
            // Many small files go through the helper when it runs. What it does not take goes the usual way.
            if (todo.Count(x => x.size < Big) + dirs.Count > 2 && await Has(j, ct).ConfigureAwait(false))
            {
                var fine = new HashSet<string>(); var l = new object(); int bad = 0; bool Ours(string p) { try { PsPath.Writable(PsPath.Join(j.to, p), false); return true; } catch (UserError) { return false; } }
                await Quick(j, () => Helper.Many(t => _help(j.ip, t), dirs.Where(Ours).ToList(), 1, async (h, d) => { await h.Send(Helper.MKDIR, PsPath.Join(j.to, d)).ConfigureAwait(false); return true; },
                    async (h, d) => { try { await h.Answer().ConfigureAwait(false); there.Add(PsPath.Join(j.to, d)); } catch (UserError e) when (!(e is LinkError)) { } }, () => j.Ask != null, ct)).ConfigureAwait(false);
                var sums = new ConcurrentDictionary<string, byte[]>();
                await Quick(j, () => Helper.Many(t => _help(j.ip, t), todo.Where(x => x.size < Big && Ours(x.rel)).ToList(), 3, async (h, x) =>
                {
                    byte[] b; try { using (var s = Open(x.from)) { if (s.Length != x.size) return false; b = new byte[x.size]; for (int k = 0, n; k < b.Length; k += n) if ((n = s.Read(b, k, b.Length - k)) == 0) return false; } } catch (UserError) { return false; }
                    var to = PsPath.Join(j.to, x.rel); await h.Send(Helper.PUT, new DateTimeOffset(new DateTime(x.time, DateTimeKind.Utc)).ToUnixTimeMilliseconds(), to, b).ConfigureAwait(false);
                    if (j.check) { using (var m = SHA256.Create()) sums[x.rel] = m.ComputeHash(b); await h.Send(Helper.HASH, to).ConfigureAwait(false); } return true;
                }, async (h, x) =>
                {
                    var good = true; try { await h.Answer().ConfigureAwait(false); } catch (UserError e) when (!(e is LinkError)) { good = false; }
                    if (j.check) try { good &= (await h.Answer().ConfigureAwait(false)).SequenceEqual(sums[x.rel]); } catch (UserError e) when (!(e is LinkError)) { good = false; }
                    lock (l) { if (!good) { bad++; return; } fine.Add(x.rel); at += x.size; j.ready++; if (j.check) j.Checked = at; Tick(j, Key(x.rel, x.size, x.time)); Tell(j, x.rel, at, x.size); }
                }, () => j.Ask != null || bad > 20, ct)).ConfigureAwait(false);
                todo.RemoveAll(x => fine.Contains(x.rel)); if (j.Ask != null) return;
            }
            foreach (var d in dirs) { if (j.Ask != null) return; await Folder(PsPath.Join(j.to, d)).ConfigureAwait(false); }

            foreach (var x in todo)
                for (int turn = 0; ; turn++)
                {
                    if (j.Ask != null) return;
                    var real = PsPath.Join(j.to, x.rel); var tmp = Temp(real, x.size, x.time); j.now = x.rel;
                    using (var s = Open(x.from))
                    {
                        long from = 0;
                        // The last few MB are sent again, because a PS5 that lost power may not have written them.
                        if (tmp != real && f.Sure(real)) { var z = await f.Size(tmp, ct).ConfigureAwait(false) ?? 0; from = z > x.size ? 0 : Math.Max(0, z - Back); }
                        if (tmp != real && !j.part) { j.part = true; lock (_lock) Save(); }
                        long last = from; Tell(j, x.rel, at + from, 0);
                        var got = await f.Send(tmp, s, from, n => { j.Sent = Unix; Tell(j, x.rel, at + n, Math.Max(0, n - last)); last = n; }, () => j.Ask != null, ct).ConfigureAwait(false); j.Sent = 0;
                        if (got < x.size && j.Ask != null) return;
                        if (new FileInfo(x.from).Length != x.size || got != x.size) throw new UserError($"{Path.GetFileName(x.from)} changed on this PC while it was copied. Try again.");
                    }
                    if (f.Sure(real))
                    {
                        var z = await f.Size(tmp, ct).ConfigureAwait(false);
                        if (z != null && z != x.size) { if (turn < 3) continue; throw new UserError($"{PsPath.Name(real)} arrived incomplete ({z} of {x.size} bytes). Try again."); }
                    }
                    if (j.check && f.Sure(real) && !await Same(j, f, tmp, x.from, x.rel, at + x.size, ct).ConfigureAwait(false))
                    {
                        if (j.Ask != null) return; await f.Delete(tmp, ct).ConfigureAwait(false);
                        if (turn < 2) continue; throw new UserError($"{PsPath.Name(real)} came out different on the PS5, three times. Check the drive it goes to.");
                    }
                    if (tmp != real) await Rename(f, tmp, real, x.size, ct).ConfigureAwait(false);
                    at += x.size; j.ready++; if (j.check) j.Checked = at; Tick(j, Key(x.rel, x.size, x.time)); Tell(j, x.rel, at, 0); break;
                }
            j.part = false;
        }

        async Task Down(CopyJob j, Ftp f, CancellationToken ct)
        {
            var plan = new List<(string remote, string local, long size, long time)>(); var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase); Directory.CreateDirectory(j.to);
            foreach (var i in j.items)
            {
                if (!i.dir)
                {
                    var e = (await f.List(PsPath.Parent(i.path), ct).ConfigureAwait(false)).FirstOrDefault(x => x.name == PsPath.Name(i.path) && !x.dir) ?? throw new UserError(i.path + " is not on the PS5 any more.");
                    plan.Add((i.path, i.local, e.size, e.mtime)); continue;
                }
                Directory.CreateDirectory(i.local);
                foreach (var w in await Walk(j, f, i.path, ct).ConfigureAwait(false))
                {
                    var l = Path.Combine(new[] { i.local }.Concat(w.rel.Split('/').Select(Files.SafeName)).ToArray());
                    if (w.e.dir) { Directory.CreateDirectory(l); continue; }
                    // Two names that only differ in capitals are one name on Windows.
                    var n = l; for (int k = 2; !names.Add(n); k++) n = Path.Combine(Path.GetDirectoryName(l), $"{Path.GetFileNameWithoutExtension(l)} ({k}){Path.GetExtension(l)}");
                    plan.Add((i.path + "/" + w.rel, n, w.e.size, w.e.mtime));
                }
            }
            var ready = Ready(j); j.files = plan.Count; j.total = plan.Sum(x => x.size); var todo = plan.Where(x => !ready.Contains(Key(x.remote, x.size, x.time)) || !File.Exists(x.local)).ToList();
            long at = j.total - todo.Sum(x => x.size); j.ready = plan.Count - todo.Count; j.done = at; j.Checked = j.check ? at : 0;
            var need = j.total - at - todo.Select(x => new FileInfo(x.local + ".part")).Where(x => x.Exists).Sum(x => x.Length);
            var disk = j.to.StartsWith("\\\\") ? null : new DriveInfo(Path.GetPathRoot(Path.GetFullPath(j.to))); if (disk != null && disk.IsReady && disk.AvailableFreeSpace < need) throw new UserError($"This needs {Say(need)}, and drive {disk.Name.TrimEnd('\\')} has {Say(disk.AvailableFreeSpace)} free.");
            Changed(); j.part = true;
            void Done((string remote, string local, long size, long time) x)
            {
                var real = x.local; for (int k = 2; File.Exists(real) || Directory.Exists(real); k++) real = Path.Combine(Path.GetDirectoryName(x.local), $"{Path.GetFileNameWithoutExtension(x.local)} ({k}){Path.GetExtension(x.local)}");
                File.Move(x.local + ".part", real);
                if (x.time > 0) try { File.SetLastWriteTimeUtc(real, DateTimeOffset.FromUnixTimeMilliseconds(x.time).UtcDateTime); } catch (Exception e) when (e is IOException || e is ArgumentException) { }
                at += x.size; j.ready++; if (j.check) j.Checked = at; Tick(j, Key(x.remote, x.size, x.time)); Tell(j, PsPath.Name(x.remote), at, 0);
            }
            if (todo.Count(x => x.size < Big) > 2 && await Has(j, ct).ConfigureAwait(false))
            {
                var fine = new HashSet<string>(); var l = new object(); int bad = 0;
                await Quick(j, () => Helper.Many(t => _help(j.ip, t), todo.Where(x => x.size < Big).ToList(), 3, async (h, x) => { await h.Send(Helper.GET, x.remote).ConfigureAwait(false); if (j.check) await h.Send(Helper.HASH, x.remote).ConfigureAwait(false); return true; }, async (h, x) =>
                {
                    var good = true; byte[] sum = null;
                    using (var o = Open(x.local + ".part", true))
                    {
                        o.SetLength(0); try { await h.Answer(body: o).ConfigureAwait(false); } catch (UserError e) when (!(e is LinkError)) { good = false; }
                        if (o.Length != x.size) good = false; if (j.check) { o.Position = 0; using (var m = SHA256.Create()) sum = m.ComputeHash(o); }
                    }
                    if (j.check) try { good &= (await h.Answer().ConfigureAwait(false)).SequenceEqual(sum); } catch (UserError e) when (!(e is LinkError)) { good = false; }
                    lock (l) { if (!good) { bad++; return; } fine.Add(x.remote); j.Moved += x.size; Done(x); }
                }, () => j.Ask != null || bad > 20, ct)).ConfigureAwait(false);
                todo.RemoveAll(x => fine.Contains(x.remote)); if (j.Ask != null) return;
            }
            foreach (var x in todo)
                for (int turn = 0; ; turn++)
                {
                    if (j.Ask != null) return;
                    var tmp = x.local + ".part"; long got; j.now = PsPath.Name(x.remote); var key = Key(x.remote, x.size, x.time); var same = j.half == key;
                    if (!same && x.size >= Big) { j.half = key; lock (_lock) Save(); }
                    using (var o = Open(tmp, true))
                    {
                        long from = same && f.Sure(x.remote) && o.Length <= x.size ? Math.Max(0, o.Length - Back) : 0, last = from; Tell(j, j.now, at + from, 0);
                        got = await f.Fetch(x.remote, o, from, n => { Tell(j, j.now, at + n, Math.Max(0, n - last)); last = n; }, () => j.Ask != null, ct).ConfigureAwait(false);
                    }
                    if (j.Ask != null && got < x.size) return;
                    if (f.Sure(x.remote) && got != x.size) { if (turn < 3) continue; throw new UserError($"{j.now} keeps changing on the PS5 while it is copied. Close what is using it, then try again."); }
                    if (j.check && !await Same(j, f, x.remote, tmp, j.now, at + x.size, ct).ConfigureAwait(false))
                    {
                        if (j.Ask != null) return; File.Delete(tmp);
                        if (turn < 2) continue; throw new UserError($"{j.now} came out different on this PC, three times. Something may still be writing it.");
                    }
                    Done(x); break;
                }
            j.part = false;
        }

        static FileStream Open(string p, bool write = false)
        {
            try { return write ? new FileStream(p, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read, 1 << 18) : new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 18, FileOptions.SequentialScan); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { throw new UserError($"{Path.GetFileName(p)} could not be {(write ? "written" : "read")} on this PC: {e.Message}"); }
        }

        /// <summary>The name a big file has until it is complete. It holds the size and date, so a changed file is never glued to an old half.</summary>
        static string Temp(string real, long size, long time)
        {
            if (size < Big) return real; uint h = 2166136261; foreach (var c in size + "|" + time) h = (h ^ c) * 16777619;
            var t = real + ".xs" + h.ToString("x8") + ".part"; return Encoding.UTF8.GetByteCount(PsPath.Name(t)) > 250 ? real : t;
        }

        static async Task Rename(Ftp f, string from, string to, long size, CancellationToken ct)
        {
            try { await f.Rename(from, to, ct).ConfigureAwait(false); }
            catch (FtpError) // some drives do not rename over a file that is there
            {
                // Or it did happen, and only the answer got lost.
                if (await f.Size(from, ct).ConfigureAwait(false) == null) { if (await f.Size(to, ct).ConfigureAwait(false) == size) return; throw; }
                try { await f.Delete(to, ct).ConfigureAwait(false); } catch (FtpError) { }
                await f.Rename(from, to, ct).ConfigureAwait(false);
            }
        }

        static string Say(long b) => b < 1e9 ? $"{b / 1e6:0} MB" : $"{b / 1e9:0.0} GB";

        /// <summary>Says no before a big copy that cannot fit. Only when the shell runs, because the file server does not know.</summary>
        async Task Room(CopyJob j, long need, CancellationToken ct)
        {
            if (need < 200_000_000) return; Mount m;
            try { m = PsShell.Holds((await PsShell.Info(j.ip, _shellPort(), ct).ConfigureAwait(false)).mounts, j.to); } catch (UserError) { return; }
            if (m != null && m.free < need) throw new UserError($"This needs {Say(need)}, and the PS5 has {Say(m.free)} free there. Make some room, then try again.");
        }

        // ── With the helper ──
        async Task<bool> Has(CopyJob j, CancellationToken ct) { try { using (await _help(j.ip, ct).ConfigureAwait(false)) return true; } catch (UserError) { return false; } }
        /// <summary>Runs a part that is only there to be fast. When the helper goes away in the middle, the usual way takes over.</summary>
        static async Task Quick(CopyJob j, Func<Task> go) { try { await go().ConfigureAwait(false); } catch (LinkError) { } }
        async Task<List<(string rel, FtpEntry e)>> Walk(CopyJob j, Ftp f, string path, CancellationToken ct)
        {
            try { using (var h = await _help(j.ip, ct).ConfigureAwait(false)) { var l = await h.Walk(path).ConfigureAwait(false); if (l != null) return l; } } catch (UserError) { }
            return await f.Walk(path, ct).ConfigureAwait(false);
        }

        /// <summary>Compares every byte: with the helper by a fingerprint made on each side, and otherwise by reading the copy back.</summary>
        async Task<bool> Same(CopyJob j, Ftp f, string remote, string local, string name, long at, CancellationToken ct)
        {
            long was = j.Checked, last = 0;
            if (f.Sure(remote))
                try
                {
                    using (var h = await _help(j.ip, ct).ConfigureAwait(false))
                    {
                        var mine = Task.Run(() => { using (var s = Open(local)) using (var m = SHA256.Create()) return m.ComputeHash(s); });
                        try { var b = await h.Ask(Helper.HASH, (w, n, of) => { if (j.Ask != null) h.Dispose(); j.Checked = was + n; Tell(j, "Checking " + name, at, n - last); last = n; }, remote).ConfigureAwait(false); return b.SequenceEqual(await mine.ConfigureAwait(false)); }
                        finally { try { await mine.ConfigureAwait(false); } catch (UserError) { } }
                    }
                }
                catch (UserError) { if (j.Ask != null) return false; last = 0; }
                finally { j.Checked = was; }
            using (var c = new Compare(Open(local)))
            {
                await f.Fetch(remote, c, 0, n => { j.Checked = was + n; Tell(j, "Checking " + name, at, n - last); last = n; }, () => j.Ask != null || !c.Same, ct).ConfigureAwait(false);
                var ok = c.Same && c.AtEnd; j.Checked = was; return ok;
            }
        }

        /// <summary>A copy that is taken off the list leaves no half files. What already arrived stays.</summary>
        async Task Tidy(CopyJob j)
        {
            try
            {
                if (!j.up) { foreach (var i in j.items) { if (File.Exists(i.local + ".part")) File.Delete(i.local + ".part"); if (i.dir && Directory.Exists(i.local)) foreach (var p in Directory.GetFiles(i.local, "*.part", SearchOption.AllDirectories)) File.Delete(p); } return; }
                using (var f = new Ftp(j.ip, _ftpPort())) using (var t = new CancellationTokenSource(15000))
                    foreach (var x in j.paths)
                    {
                        var at = PsPath.Join(j.to, Path.GetFileName(x.TrimEnd('\\'))); var half = new System.Text.RegularExpressions.Regex(@"\.xs[0-9a-f]{8}\.part$");
                        if (File.Exists(x)) { foreach (var e in (await f.List(j.to, t.Token).ConfigureAwait(false)).Where(e => !e.dir && half.IsMatch(e.name) && e.name.StartsWith(PsPath.Name(at) + ".xs"))) await f.Delete(PsPath.Join(j.to, e.name), t.Token).ConfigureAwait(false); }
                        else foreach (var e in (await f.Walk(at, t.Token).ConfigureAwait(false)).Where(e => !e.e.dir && half.IsMatch(e.rel))) await f.Delete(at + "/" + e.rel, t.Token).ConfigureAwait(false);
                    }
            }
            catch (Exception e) when (e is UserError || e is IOException || e is OperationCanceledException || e is UnauthorizedAccessException) { }
        }

        public void Dispose()
        {
            lock (_lock)
            {
                if (_closed) return;
                foreach (var j in _jobs.Where(j => j.Open && j.state != "paused")) { j.state = "paused"; j.error = "It stopped when the app was closed."; }
                Save(); _closed = true; try { if (_now != null) { _now.Ask = "pause"; _now.Cts?.Cancel(); } } catch (ObjectDisposedException) { }
            }
        }

        /// <summary>Compares what is written to it with a file.</summary>
        class Compare : Stream
        {
            readonly FileStream _f; readonly byte[] _b = new byte[262144]; public bool Same = true; public Compare(FileStream f) { _f = f; }
            public bool AtEnd => _f.Position == _f.Length;
            public override void Write(byte[] b, int o, int n)
            {
                for (int d = 0; d < n && Same;)
                {
                    var k = _f.Read(_b, 0, Math.Min(n - d, _b.Length)); if (k == 0) { Same = false; return; }
                    for (int i = 0; i < k; i++) if (_b[i] != b[o + d + i]) { Same = false; return; }
                    d += k;
                }
            }
            protected override void Dispose(bool d) { if (d) _f.Dispose(); base.Dispose(d); }
            public override bool CanRead => false; public override bool CanSeek => false; public override bool CanWrite => true; public override void Flush() { }
            public override long Length => throw new NotSupportedException(); public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
            public override int Read(byte[] b, int o, int n) => throw new NotSupportedException(); public override long Seek(long o, SeekOrigin s) => throw new NotSupportedException(); public override void SetLength(long n) => throw new NotSupportedException();
        }
    }
}
