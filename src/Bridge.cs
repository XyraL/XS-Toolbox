using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using XyraL.Toolbox.Engine;

namespace XyraL.Toolbox
{
    /// <summary>What the page can ask the app to do. Each entry checks its own input, because names in it come from the PS5 and the internet.</summary>
    public class Bridge : IDisposable
    {
        delegate Task<object> Do(JObject a, CancellationToken ct);
        readonly Dictionary<string, Do> _do; readonly MainForm _form; readonly string _start;
        readonly ConcurrentDictionary<string, CancellationTokenSource> _jobs = new ConcurrentDictionary<string, CancellationTokenSource>();
        readonly Web _web; JObject _set, _lib; Ftp _browse, _move; string _ftpAt; LineStream _klog, _shell;
        readonly object _lock = new object(); int _busy;
        public int Busy => _busy;

        static string SetFile => Path.Combine(Program.Home, "settings.json");
        static string LibFile => Path.Combine(Program.Home, "payloads.json");
        static string PayloadDir => Path.Combine(Program.Home, "payloads");
        static string SaveDir => Path.Combine(Program.Docs, "Save backups");
        static string LookDir => Path.Combine(Program.Docs, "Looks");
        static string DownDir => Path.Combine(Program.Docs, "From PS5");

        static JObject Read(string f)
        {
            try { return File.Exists(f) ? JObject.Parse(File.ReadAllText(f)) : new JObject(); }
            catch (JsonException) { File.Copy(f, f + ".broken", true); return new JObject(); }
        }

        public Bridge(MainForm form, string file)
        {
            _form = form; _start = file; _web = new Web(Path.Combine(Program.Home, "web")); _set = Read(SetFile); _lib = Read(LibFile);
            _do = new Dictionary<string, Do>
            {
                ["init"] = (a, ct) => R(new { version = Program.Version, settings = _set, library = _lib, start = _start, folders = new { saves = SaveDir, looks = LookDir, down = DownDir } }),
                ["settings"] = (a, ct) => { _set = (JObject)a["settings"]; Files.WriteAtomic(SetFile, _set.ToString()); return R(true); },
                ["cancel"] = (a, ct) => { if (_jobs.TryGetValue(S(a, "job"), out var c)) c.Cancel(); return R(true); },
                ["window"] = (a, ct) =>
                {
                    switch (S(a, "do"))
                    {
                        case "min": _form.WindowState = FormWindowState.Minimized; break;
                        case "max": _form.WindowState = _form.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
                        case "close": _form.BeginInvoke((Action)_form.Close); break;
                    }
                    return R(true);
                },
                ["url"] = (a, ct) => { MainForm.Open(S(a, "url")); return R(true); },
                ["folder"] = (a, ct) =>
                {
                    var d = S(a, "which") == "saves" ? SaveDir : S(a, "which") == "looks" ? LookDir : S(a, "which") == "payloads" ? PayloadDir : DownDir;
                    Directory.CreateDirectory(d); Process.Start("explorer.exe", "\"" + d + "\""); return R(true);
                },
                ["pick"] = (a, ct) =>
                {
                    using (var d = new OpenFileDialog { Multiselect = (bool?)a["many"] ?? false, Filter = S(a, "filter") ?? "All files|*.*", Title = S(a, "title") })
                        return R(d.ShowDialog(_form) == DialogResult.OK ? d.FileNames : new string[0]);
                },
                ["pickFolder"] = (a, ct) =>
                {
                    using (var d = new FolderBrowserDialog { Description = S(a, "title"), ShowNewFolderButton = true })
                        return R(d.ShowDialog(_form) == DialogResult.OK ? d.SelectedPath : null);
                },
                ["dropped"] = (a, ct) => R(((JArray)a["paths"]).Select(p => (string)p).Where(p => File.Exists(p) || Directory.Exists(p)).Select(p => new { path = p, dir = Directory.Exists(p) })),

                // The console
                ["find"] = async (a, ct) => await Discovery.Find(new[] { FtpPort, LoaderPort }, t => Emit("finding", t), ct),
                ["checkIp"] = (a, ct) => R(Net.CheckIp(S(a, "ip"))),
                ["status"] = Status,
                ["ports"] = async (a, ct) =>
                {
                    var ip = Ip(); var l = a["ports"].Select(p => (int)p).ToArray();
                    var r = await Task.WhenAll(l.Select(p => Net.IsOpen(ip, p, 900, ct))); return l.Where((p, i) => r[i]).ToArray();
                },
                ["panel"] = (a, ct) => { new PanelForm(_form, S(a, "title"), Ip(), (int)a["port"]).Show(_form); return R(true); },

                // Sending
                ["inspect"] = (a, ct) => Task.Run(() => Payload.Inspect(S(a, "path"))),
                ["send"] = Send,

                // Payloads
                ["catalog"] = async (a, ct) => await _web.Payloads(B(a, "force"), ct),
                ["menus"] = async (a, ct) => await _web.MenuList(ct),
                ["release"] = async (a, ct) => await _web.Release(S(a, "repo"), S(a, "pattern"), B(a, "force"), ct),
                ["get"] = Get,
                ["forget"] = (a, ct) =>
                {
                    var id = S(a, "id"); if (_lib[id] == null) return R(_lib);
                    var d = Path.Combine(PayloadDir, Files.SafeName(id)); if (Directory.Exists(d)) Directory.Delete(d, true);
                    _lib.Remove(id); Files.WriteAtomic(LibFile, _lib.ToString()); return R(_lib);
                },

                // Files on the PS5
                ["ls"] = async (a, ct) => await F().List(S(a, "path"), ct),
                ["mkdir"] = async (a, ct) => { await F().MakeDir(W(a, "path"), ct); return true; },
                ["rename"] = async (a, ct) => { await F().Rename(W(a, "from"), W(a, "to"), ct); return true; },
                ["measure"] = async (a, ct) => { var w = await F().Walk(S(a, "path"), ct); return new { files = w.Count(x => !x.e.dir), size = w.Where(x => !x.e.dir).Sum(x => x.e.size) }; },
                ["rm"] = Remove,
                ["upload"] = Upload,
                ["download"] = Download,
                ["readText"] = async (a, ct) =>
                {
                    var m = new MemoryStream(); await F().Get(S(a, "path"), m, null, ct, 2_000_000); var b = m.ToArray();
                    if (b.Take(4000).Any(x => x == 0)) throw new UserError("That is not a text file. Download it to open it with another program.");
                    try { return new UTF8Encoding(false, true).GetString(b); } catch (DecoderFallbackException) { throw new UserError("That file has characters this editor would damage. Download it to change it with another program."); }
                },
                ["writeText"] = async (a, ct) => { await F().Put(W(a, "path"), new MemoryStream(new UTF8Encoding(false).GetBytes(S(a, "text") ?? "")), null, ct); return true; },

                // Games and saves
                ["games"] = async (a, ct) => { await Games.Read(M(), Path.Combine(Program.Home, "icons"), g => Emit("game", g), ct); return true; },
                ["saves"] = async (a, ct) => await Saves.List(F(), ct),
                ["backups"] = (a, ct) => Task.Run(() => (object)Saves.Backups(SaveDir)),
                ["backup"] = async (a, ct) => await Saves.Backup(M(), SaveDir, S(a, "user"), S(a, "title"), S(a, "name"), false, P(a), ct),
                ["restore"] = async (a, ct) =>
                {
                    var t = (string)JObject.Parse(File.ReadAllText(Path.Combine(S(a, "dir"), "backup.json")))["title"];
                    var c = (await Discovery.Query(new[] { System.Net.IPAddress.Parse(Ip()) }, 1500, true, ct)).FirstOrDefault();
                    if (c?.titleId == t) throw new UserError("That game is running. Close it on the PS5 first, then put the save back.");
                    return await Saves.Restore(M(), SaveDir, S(a, "dir"), P(a), ct);
                },

                // Logs and shell
                ["klog"] = (a, ct) => Stream(a, "klog", KlogPort, "The system log is not running. Start it with the button, then connect again."),
                ["shell"] = (a, ct) => Stream(a, "shell", ShellPort, "The shell is not running. Start it with the button, then connect again."),
                ["shellSend"] = async (a, ct) => { if (_shell == null) throw new UserError("Connect the shell first."); await _shell.Write(S(a, "text") + "\n"); return true; },
                ["saveText"] = (a, ct) =>
                {
                    using (var d = new SaveFileDialog { FileName = Files.SafeName(S(a, "name")), Filter = "Text file|*.txt" })
                    { if (d.ShowDialog(_form) != DialogResult.OK) return R(false); File.WriteAllText(d.FileName, S(a, "text")); return R(true); }
                },

                // Looks
                ["image"] = async (a, ct) =>
                {
                    var b = Convert.FromBase64String(S(a, "data")); if (b.Length > 32_000_000) throw new UserError("That picture came out over 32 MB, which is more than Home Screen Manager takes.");
                    var n = Files.SafeName(S(a, "name")); Directory.CreateDirectory(LookDir); File.WriteAllBytes(Path.Combine(LookDir, n), b);
                    if (!B(a, "send")) return Path.Combine(LookDir, n);
                    const string dir = "/data/homescreenmanager/pictures"; await M().MakeDirs(dir, ct); await M().Put(dir + "/" + n, new MemoryStream(b), null, ct); return dir + "/" + n;
                },
            };
        }

        static Task<object> R(object o) => Task.FromResult(o);
        static string S(JObject a, string k) => (string)a[k];
        static bool B(JObject a, string k) => (bool?)a[k] ?? false;
        int PortOf(string k, int d) { var p = (int?)_set["ports"]?[k] ?? d; return p > 0 && p < 65536 ? p : d; }
        int FtpPort => PortOf("ftp", 2121); int LoaderPort => PortOf("loader", 9021); int KlogPort => PortOf("klog", 3232); int ShellPort => PortOf("shell", 2323);
        string Ip() { var i = (string)_set["ip"]; if (string.IsNullOrEmpty(i)) throw new UserError("Pick your PS5 first, at the top right."); return Net.CheckIp(i); }
        string W(JObject a, string k) => PsPath.Writable(S(a, k), (bool?)_set["unlocked"] ?? false);
        void Sync() { var at = Ip() + ":" + FtpPort; if (at == _ftpAt) return; _browse?.Dispose(); _move?.Dispose(); _browse = new Ftp(Ip(), FtpPort); _move = new Ftp(Ip(), FtpPort); _ftpAt = at; }
        Ftp F() { lock (_lock) { Sync(); return _browse; } }
        Ftp M() { lock (_lock) { Sync(); return _move; } }

        /// <summary>Progress for one job, a few times a second at most.</summary>
        Action<string, long, long> P(JObject a)
        {
            var job = S(a, "job"); long last = 0;
            return (what, at, of) => { var n = Environment.TickCount & int.MaxValue; if (at < of && Math.Abs(n - last) < 120) return; last = n; Emit("progress", new { job, what, at, of }); };
        }

        async Task<object> Status(JObject a, CancellationToken ct)
        {
            var ip = Ip();
            var q = Discovery.Query(new[] { System.Net.IPAddress.Parse(ip) }, 1200, true, ct); var f = Net.IsOpen(ip, FtpPort, 1200, ct);
            var c = (await q).FirstOrDefault(); var ftp = await f; var on = c != null || ftp || await Discovery.Ping(ip);
            return new { ip, online = on, ftp, name = c?.name, firmware = c?.firmware, titleId = c?.titleId, titleName = c?.titleName, standby = c?.standby ?? false, detail = c != null };
        }

        async Task<object> Send(JObject a, CancellationToken ct)
        {
            var path = S(a, "path"); var id = S(a, "id"); var label = S(a, "label") ?? Path.GetFileName(path);
            if (id != null)
            {
                var l = _lib[id] ?? throw new UserError("Download it first."); path = (string)l["path"];
                if (!File.Exists(path)) throw new UserError("The downloaded file is gone. Download it again.");
                if (await Task.Run(() => Files.Sha256(path)) != (string)l["sha256"]) throw new UserError("The file on this PC has changed since it was downloaded, so it was not sent. Download it again.");
            }
            var p = P(a); var refused = await Loader.Send(Ip(), LoaderPort, path, (x, y) => p(label, x, y), t => Emit("output", new { label, text = t }), ct);
            if (refused != null) throw new UserError("The ELF loader refused the file. It said: " + Regex.Replace(refused, @"^\[elfldr\.elf\]\s*", ""));
            return true;
        }

        async Task<object> Get(JObject a, CancellationToken ct)
        {
            var id = S(a, "id"); var p = P(a); var name = S(a, "name");
            var file = Path.Combine(PayloadDir, Files.SafeName(id), Files.SafeName(S(a, "version") ?? "latest"), Files.SafeName(S(a, "file")));
            var sha = await _web.Download(S(a, "url"), file, S(a, "sha256"), (x, y) => p(name, x, y), ct);
            lock (_lock)
            {
                var old = (string)_lib[id]?["path"];
                _lib[id] = new JObject { ["name"] = name, ["version"] = S(a, "version"), ["path"] = file, ["sha256"] = sha, ["checked"] = !string.IsNullOrEmpty(S(a, "sha256")), ["date"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
                Files.WriteAtomic(LibFile, _lib.ToString());
                if (old != null && old != file && Path.GetFullPath(old).StartsWith(Path.GetFullPath(PayloadDir))) try { File.Delete(old); } catch (IOException) { }
            }
            return _lib;
        }

        async Task<object> Remove(JObject a, CancellationToken ct)
        {
            var path = W(a, "path"); var p = P(a);
            if (!B(a, "dir")) { await M().Delete(path, ct); return true; }
            var w = await M().Walk(path, ct); int n = 0;
            foreach (var x in w.Where(x => !x.e.dir)) { await M().Delete(path + "/" + x.rel, ct); p(x.rel, ++n, w.Count); }
            foreach (var x in w.Where(x => x.e.dir).OrderByDescending(x => x.rel.Count(c => c == '/'))) { await M().RemoveDir(path + "/" + x.rel, ct); p(x.rel, ++n, w.Count); }
            await M().RemoveDir(path, ct); return true;
        }

        async Task<object> Upload(JObject a, CancellationToken ct)
        {
            var to = S(a, "to"); var p = P(a); var plan = new List<(string from, string rel)>(); var dirs = new List<string>();
            foreach (var x in a["paths"].Select(x => Path.GetFullPath((string)x)))
            {
                if (File.Exists(x)) { plan.Add((x, Path.GetFileName(x))); continue; }
                if (!Directory.Exists(x)) throw new UserError(x + " is not there any more.");
                var root = Path.GetFileName(x.TrimEnd('\\')); dirs.Add(root);
                dirs.AddRange(Directory.GetDirectories(x, "*", SearchOption.AllDirectories).Select(d => root + d.Substring(x.TrimEnd('\\').Length).Replace('\\', '/')).OrderBy(d => d.Length));
                plan.AddRange(Directory.GetFiles(x, "*", SearchOption.AllDirectories).Select(f => (f, root + f.Substring(x.TrimEnd('\\').Length).Replace('\\', '/'))));
            }
            foreach (var r in plan.Select(x => x.rel).Concat(dirs)) PsPath.Writable(PsPath.Join(to, r), (bool?)_set["unlocked"] ?? false);
            long total = plan.Sum(x => new FileInfo(x.from).Length), done = 0;
            foreach (var d in dirs) await M().MakeDirs(PsPath.Join(to, d), ct);
            foreach (var f in plan)
                using (var s = new FileStream(f.from, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    await M().Put(PsPath.Join(to, f.rel), s, n => p(f.rel, done + n, total), ct); done += s.Length;
                }
            return plan.Count;
        }

        async Task<object> Download(JObject a, CancellationToken ct)
        {
            var into = S(a, "into"); if (string.IsNullOrEmpty(into)) { into = DownDir; }
            Directory.CreateDirectory(into); var p = P(a); var plan = new List<(string remote, string local, long size)>();
            foreach (var x in a["items"])
            {
                var path = PsPath.Clean((string)x["path"]); var name = Free(into, Files.SafeName(PsPath.Name(path)));
                if (!(bool)x["dir"]) { plan.Add((path, name, (long)x["size"])); continue; }
                Directory.CreateDirectory(name);
                foreach (var w in await M().Walk(path, ct))
                {
                    var l = Path.Combine(new[] { name }.Concat(w.rel.Split('/').Select(Files.SafeName)).ToArray());
                    if (w.e.dir) Directory.CreateDirectory(l); else plan.Add((path + "/" + w.rel, l, w.e.size));
                }
            }
            long total = plan.Sum(x => x.size), done = 0;
            foreach (var f in plan)
            {
                var tmp = f.local + ".part";
                try
                {
                    using (var o = File.Create(tmp)) done += await M().Get(f.remote, o, n => p(PsPath.Name(f.remote), done + n, total), ct);
                    File.Move(tmp, f.local);
                }
                finally { try { File.Delete(tmp); } catch (IOException) { } }
            }
            return new { count = plan.Count, into };
        }

        /// <summary>A name that is not taken yet, so a download never replaces something on the PC.</summary>
        static string Free(string dir, string name)
        {
            var p = Path.Combine(dir, name);
            for (int i = 2; File.Exists(p) || Directory.Exists(p); i++) p = Path.Combine(dir, $"{Path.GetFileNameWithoutExtension(name)} ({i}){Path.GetExtension(name)}");
            return p;
        }

        async Task<object> Stream(JObject a, string which, int port, string refused)
        {
            if (which == "klog") { _klog?.Dispose(); _klog = null; } else { _shell?.Dispose(); _shell = null; }
            if (!B(a, "on")) return false;
            // Lines are collected for a moment, so a busy log cannot flood the window.
            var sb = new StringBuilder(); var pending = 0;
            var l = new LineStream(t =>
            {
                lock (sb) sb.Append(t);
                if (Interlocked.Exchange(ref pending, 1) == 0)
                    Task.Delay(120).ContinueWith(_ => { Interlocked.Exchange(ref pending, 0); string o; lock (sb) { o = sb.ToString(); sb.Clear(); } Emit(which, o); }, TaskScheduler.Default);
            }, () => Emit(which + "Closed", null));
            await l.Open(Ip(), port, refused);
            if (which == "klog") _klog = l; else _shell = l;
            return true;
        }

        static readonly JsonSerializerSettings Js = new JsonSerializerSettings { DateParseHandling = DateParseHandling.None };
        public void Emit(string ev, object data) => _form.Post(JsonConvert.SerializeObject(new { ev, data }));

        public async void Handle(string json, List<string> files)
        {
            var q = JsonConvert.DeserializeObject<JObject>(json, Js); var id = (int)q["id"]; var cmd = (string)q["cmd"]; var a = q["args"] as JObject ?? new JObject();
            if (files != null && files.Count > 0) a["paths"] = new JArray(files);
            var job = cmd == "cancel" ? null : (string)a["job"]; var cts = new CancellationTokenSource(); if (job != null) { _jobs[job] = cts; Interlocked.Increment(ref _busy); }
            try
            {
                await Task.Yield(); // a dialog must not open inside the browser's own event
                if (!_do.TryGetValue(cmd, out var f)) throw new UserError("Unknown request: " + cmd);
                var r = await f(a, cts.Token);
                _form.Post(JsonConvert.SerializeObject(new { id, ok = true, data = r }));
            }
            catch (Exception e)
            {
                var stop = e is OperationCanceledException;
                var m = stop ? "Stopped." : e is UserError ? e.Message : "Something went wrong: " + e.Message;
                _form.Post(JsonConvert.SerializeObject(new { id, ok = false, error = m, stopped = stop }));
            }
            finally { if (job != null) { _jobs.TryRemove(job, out _); Interlocked.Decrement(ref _busy); } cts.Dispose(); }
        }

        public void Dispose() { _klog?.Dispose(); _shell?.Dispose(); _browse?.Dispose(); _move?.Dispose(); }
    }
}
