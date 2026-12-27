using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    public class FtpEntry { public string name; public bool dir; public long size; public long mtime; }
    public class FtpError : UserError { public int Code; public FtpError(int c, string m) : base(m) { Code = c; } }

    /// <summary>
    /// A small FTP client for the servers a jailbroken PS5 runs (ftpsrv and its relatives).
    /// One command at a time, passive transfers, and every wait has an end.
    /// </summary>
    public class Ftp : IDisposable
    {
        readonly string _host; readonly int _port; TcpClient _c; Stream _s; readonly byte[] _buf = new byte[4096]; int _pos, _len; bool _noMlsd;
        readonly SemaphoreSlim _one = new SemaphoreSlim(1);
        public Ftp(string host, int port) { _host = host; _port = port; }
        /// <summary>
        /// Exact copies. ftpsrv unpacks signed programs while it sends them and reports that size, which
        /// makes comparing and continuing impossible, so the copy queue asks it not to.
        /// </summary>
        public bool WantExact; public bool Exact { get; private set; }
        public bool Alive => _c != null && _c.Connected;

        async Task<T> Timed<T>(Task<T> t, int ms, CancellationToken ct)
        {
            if (t.IsCompleted) { ct.ThrowIfCancellationRequested(); return await t.ConfigureAwait(false); }
            using (var w = CancellationTokenSource.CreateLinkedTokenSource(ct)) // stops the clock too, or a fast copy leaves thousands of them
            {
                var first = await Task.WhenAny(t, Task.Delay(ms, w.Token)).ConfigureAwait(false); w.Cancel();
                if (first == t) { ct.ThrowIfCancellationRequested(); return await t.ConfigureAwait(false); }
            }
            _ = t.ContinueWith(x => { var _ = x.Exception; }, TaskScheduler.Default);
            Drop(); ct.ThrowIfCancellationRequested();
            throw new LinkError("The PS5 stopped answering. Check the network, then try again.");
        }

        void Drop() { try { _c?.Dispose(); } catch { } _c = null; _s = null; _pos = _len = 0; }

        public async Task Open(CancellationToken ct)
        {
            if (Alive) return;
            Drop();
            _c = await Net.Connect(_host, _port, 4000, ct, $"The file server is not running on port {_port}. Start it from Home, then try again.").ConfigureAwait(false);
            _s = _c.GetStream();
            await Reply(ct).ConfigureAwait(false);
            var r = await Cmd("USER anonymous", ct).ConfigureAwait(false);
            if (r.code == 331) r = await Cmd("PASS toolbox", ct).ConfigureAwait(false);
            if (r.code >= 400) throw new FtpError(r.code, "The file server on the PS5 asked for a login this app does not have.");
            await Cmd("TYPE I", ct).ConfigureAwait(false);
            Exact = false;
            if (WantExact)
            {
                r = await Cmd("SELF", ct).ConfigureAwait(false); // a switch: the answer says which way it went
                if (r.code < 400 && r.text.Contains("enabled")) r = await Cmd("SELF", ct).ConfigureAwait(false);
                Exact = r.code > 0 && r.code < 400 && r.text.Contains("disabled");
            }
        }

        async Task<string> Line(CancellationToken ct)
        {
            var o = new MemoryStream();
            while (true)
            {
                if (_pos == _len)
                {
                    _len = await Timed(_s.ReadAsync(_buf, 0, _buf.Length), 20000, ct).ConfigureAwait(false); _pos = 0;
                    if (_len == 0) { Drop(); throw new IOException("closed"); }
                }
                var b = _buf[_pos++];
                if (b == '\n') return Encoding.UTF8.GetString(o.ToArray()).TrimEnd('\r');
                if (o.Length > 65536) { Drop(); throw new IOException("line too long"); }
                o.WriteByte(b);
            }
        }

        async Task<(int code, string text)> Reply(CancellationToken ct)
        {
            var l = await Line(ct).ConfigureAwait(false); var all = l;
            if (l.Length > 3 && l[3] == '-') { var end = l.Substring(0, 3) + " "; do { l = await Line(ct).ConfigureAwait(false); all += "\n" + l; } while (!l.StartsWith(end)); }
            return (l.Length >= 3 && int.TryParse(l.Substring(0, 3), out var c) ? c : 0, all);
        }

        async Task<(int code, string text)> Cmd(string line, CancellationToken ct)
        {
            if (line.IndexOfAny(new[] { '\r', '\n' }) >= 0) throw new UserError("That name has characters a file name cannot have.");
            var b = Encoding.UTF8.GetBytes(line + "\r\n");
            await _s.WriteAsync(b, 0, b.Length, ct).ConfigureAwait(false);
            return await Reply(ct).ConfigureAwait(false);
        }

        static UserError Say(int code, string text, string path)
        {
            var t = text.Length > 4 ? text.Substring(4).Trim() : text; var low = t.ToLowerInvariant();
            if (low.Contains("no such file")) return new FtpError(code, path + " is not on the PS5.");
            if (low.Contains("not empty")) return new FtpError(code, path + " is not empty.");
            if (low.Contains("denied") || low.Contains("not permitted") || low.Contains("read-only")) return new FtpError(code, "The PS5 does not allow that for " + path + ".");
            if (low.Contains("no space")) return new FtpError(code, "The PS5 is out of space there.");
            if (low.Contains("cross-device")) return new FtpError(code, "That is on another drive. Copy it to this PC first, and from here to the new place.");
            if (low.Contains("exists")) return new FtpError(code, path + " is already there.");
            return new FtpError(code, $"The PS5 answered \"{t}\" for {path}.");
        }

        async Task<T> Run<T>(Func<Task<T>> f, CancellationToken ct)
        {
            await _one.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                for (int turn = 0; ; turn++)
                {
                    var old = Alive;
                    try { await Open(ct).ConfigureAwait(false); return await f().ConfigureAwait(false); }
                    // A connection that sat unused may have been closed by the PS5. That one gets a second go.
                    catch (Exception e) when (e is IOException || e is SocketException || e is ObjectDisposedException)
                    {
                        Drop(); ct.ThrowIfCancellationRequested();
                        if (turn == 0 && old) continue;
                        throw new LinkError("The connection to the PS5 was lost. Try again.");
                    }
                    // A command that was cut short leaves answers behind, so the next one starts on a fresh connection.
                    catch (Exception e) when (!(e is FtpError)) { Drop(); throw; }
                }
            }
            finally { _one.Release(); }
        }

        async Task<TcpClient> Passive(CancellationToken ct)
        {
            var r = await Cmd("PASV", ct).ConfigureAwait(false);
            var m = Regex.Match(r.text, @"(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)");
            if (r.code != 227 || !m.Success) throw new UserError("The file server on the PS5 did not open a transfer.");
            // Always the console itself, whatever address the reply names.
            return await Net.Connect(_host, int.Parse(m.Groups[5].Value) * 256 + int.Parse(m.Groups[6].Value), 6000, ct).ConfigureAwait(false);
        }

        public Task<List<FtpEntry>> List(string path, CancellationToken ct) => Run(async () =>
        {
            path = PsPath.Clean(path);
            for (; ; )
            {
                using (var d = await Passive(ct).ConfigureAwait(false))
                {
                    var r = await Cmd((_noMlsd ? "LIST " : "MLSD ") + path, ct).ConfigureAwait(false);
                    if (!_noMlsd && (r.code == 500 || r.code == 502)) { _noMlsd = true; continue; }
                    if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
                    var ms = new MemoryStream(); var b = new byte[65536]; int n; var s = d.GetStream();
                    while ((n = await Timed(s.ReadAsync(b, 0, b.Length), 30000, ct).ConfigureAwait(false)) > 0) ms.Write(b, 0, n);
                    if (r.code < 200) await Reply(ct).ConfigureAwait(false);
                    var lines = Encoding.UTF8.GetString(ms.ToArray()).Split('\n').Select(x => x.TrimEnd('\r')).Where(x => x.Length > 0);
                    return lines.Select(_noMlsd ? ParseList : (Func<string, FtpEntry>)ParseMlsd)
                        .Where(e => e != null && e.name != "." && e.name != ".." && e.name.IndexOf('/') < 0)
                        .OrderByDescending(e => e.dir).ThenBy(e => e.name, StringComparer.OrdinalIgnoreCase).ToList();
                }
            }
        }, ct);

        public static FtpEntry ParseMlsd(string l)
        {
            var i = l.IndexOf(' '); if (i < 0) return null;
            var f = l.Substring(0, i).Split(';').Select(x => x.Split(new[] { '=' }, 2)).Where(x => x.Length == 2).ToDictionary(x => x[0].ToLowerInvariant(), x => x[1]);
            f.TryGetValue("type", out var t); f.TryGetValue("size", out var z); f.TryGetValue("modify", out var m);
            if (t == "cdir" || t == "pdir") return null;
            return new FtpEntry { name = l.Substring(i + 1), dir = t == "dir", size = long.TryParse(z, out var n) ? n : 0, mtime = Unix(m, "yyyyMMddHHmmss") };
        }

        public static FtpEntry ParseList(string l)
        {
            var m = Regex.Match(l, @"^([\-dlbcps])\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\S+\s+\d+\s+\S+)\s(.+)$");
            return m.Success ? new FtpEntry { name = m.Groups[4].Value, dir = m.Groups[1].Value == "d", size = long.Parse(m.Groups[2].Value) } : null;
        }

        static long Unix(string s, string f) => DateTime.TryParseExact(s, f, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d) ? new DateTimeOffset(d).ToUnixTimeMilliseconds() : 0;

        public Task<long> Get(string path, Stream to, Action<long> progress, CancellationToken ct, long max = long.MaxValue) => Run(async () =>
        {
            path = PsPath.Clean(path); long at = 0;
            if (to.CanSeek) { to.Position = 0; to.SetLength(0); }
            using (var d = await Passive(ct).ConfigureAwait(false))
            {
                var r = await Cmd("RETR " + path, ct).ConfigureAwait(false);
                if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
                var b = new byte[131072]; int n; var s = d.GetStream();
                while ((n = await Timed(s.ReadAsync(b, 0, b.Length), 30000, ct).ConfigureAwait(false)) > 0)
                {
                    at += n; if (at > max) { Drop(); throw new UserError(PsPath.Name(path) + " is too big to open here. Download it instead."); }
                    to.Write(b, 0, n); progress?.Invoke(at);
                }
                if (r.code < 200) { var e = await Reply(ct).ConfigureAwait(false); if (e.code >= 400) throw Say(e.code, e.text, path); }
            }
            return at;
        }, ct);

        public Task<bool> Put(string path, Stream from, Action<long> progress, CancellationToken ct) => Run(async () =>
        {
            path = PsPath.Clean(path); from.Position = 0;
            using (var d = await Passive(ct).ConfigureAwait(false))
            {
                var r = await Cmd("STOR " + path, ct).ConfigureAwait(false);
                if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
                var b = new byte[131072]; int n; long at = 0; var s = d.GetStream();
                while ((n = from.Read(b, 0, b.Length)) > 0)
                {
                    var w = s.WriteAsync(b, 0, n, ct);
                    await Timed(w.ContinueWith(x => { x.GetAwaiter().GetResult(); return 0; }, TaskScheduler.Default), 30000, ct).ConfigureAwait(false);
                    at += n; progress?.Invoke(at);
                }
                d.Client.Shutdown(SocketShutdown.Send); d.Close();
                if (r.code < 200) { var e = await Reply(ct).ConfigureAwait(false); if (e.code >= 400) throw Say(e.code, e.text, path); }
                // The server shows signed programs at their unpacked size, so only other files can be compared.
                if (!Regex.IsMatch(path, @"\.(bin|elf|self|sprx|prx|sdat)$", RegexOptions.IgnoreCase))
                {
                    var z = await Cmd("SIZE " + path, ct).ConfigureAwait(false);
                    if (z.code == 213 && long.TryParse(z.text.Substring(4).Trim(), out var got) && got != at)
                        throw new UserError($"{PsPath.Name(path)} arrived incomplete ({got} of {at} bytes). Try again.");
                }
            }
            return true;
        }, ct);

        /// <summary>True when sizes can be trusted for this file.</summary>
        public bool Sure(string path) => Exact || !Regex.IsMatch(path, @"\.(bin|elf|self|sprx|prx|sdat)$", RegexOptions.IgnoreCase);

        public Task<long?> Size(string path, CancellationToken ct) => Run(async () =>
        {
            var z = await Cmd("SIZE " + PsPath.Clean(path), ct).ConfigureAwait(false);
            return z.code == 213 && long.TryParse(z.text.Substring(4).Trim(), out var n) ? n : (long?)null;
        }, ct);

        /// <summary>A transfer that broke off. The socket is reset, so no late goodbye reaches the PS5 and cuts the file short after it was continued.</summary>
        static void Reset(TcpClient d) { try { d.LingerState = new LingerOption(true, 0); d.Close(); } catch (Exception e) when (e is SocketException || e is ObjectDisposedException) { } }

        async Task<bool> From(long at, CancellationToken ct) => at == 0 || (await Cmd("REST " + at, ct).ConfigureAwait(false)).code == 350;

        /// <summary>What went wrong in the middle. When the PS5 closed the transfer, it says why on the other connection.</summary>
        async Task<Exception> Why(Exception e, TcpClient d, string path, bool moved)
        {
            Reset(d);
            if (!(e is IOException || e is SocketException || e is ObjectDisposedException)) return e;
            if (Alive) try { using (var t = new CancellationTokenSource(3000)) { var r = await Reply(t.Token).ConfigureAwait(false); if (r.code >= 400) e = Broke(r.code, r.text, path); } } catch (Exception x) when (x is IOException || x is SocketException || x is ObjectDisposedException || x is OperationCanceledException || x is UserError) { }
            // Once something moved, starting over blindly could put bytes in the wrong place. The queue looks where it was instead.
            if (moved && !(e is UserError)) { Drop(); return new LinkError("The connection to the PS5 was lost."); }
            return e;
        }
        static UserError Broke(int code, string text, string path) => Regex.IsMatch(text, "timed out|reset by|broken pipe|abort|not connected", RegexOptions.IgnoreCase) ? new LinkError("The connection to the PS5 was lost.") : Say(code, text, path);

        /// <summary>
        /// Sends a file from a given place on, and stops cleanly when asked. Returns how far it got.
        /// </summary>
        public Task<long> Send(string path, Stream from, long start, Action<long> progress, Func<bool> stop, CancellationToken ct) => Run(async () =>
        {
            path = PsPath.Clean(path); var at = start; var moved = false; var d = await Passive(ct).ConfigureAwait(false);
            try
            {
                if (!await From(at, ct).ConfigureAwait(false)) at = 0;
                from.Position = at; var r = await Cmd("STOR " + path, ct).ConfigureAwait(false);
                if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
                var b = new byte[262144]; int n; var s = d.GetStream();
                while (!stop() && (n = Local(() => from.Read(b, 0, b.Length))) > 0)
                {
                    moved = true;
                    await Timed(s.WriteAsync(b, 0, n, ct).ContinueWith(x => { x.GetAwaiter().GetResult(); return 0; }, TaskScheduler.Default), 30000, ct).ConfigureAwait(false);
                    at += n; progress(at);
                }
                d.Client.Shutdown(SocketShutdown.Send);
                if (r.code < 200) { var e = await Reply(ct).ConfigureAwait(false); if (e.code >= 400) throw Broke(e.code, e.text, path); }
                d.Close(); return at;
            }
            catch (Exception e) { var w = await Why(e, d, path, moved).ConfigureAwait(false); if (w == e) throw; throw w; }
        }, ct);

        /// <summary>Fetches a file from a given place on, and stops when asked. Returns how far it got.</summary>
        public Task<long> Fetch(string path, Stream to, long start, Action<long> progress, Func<bool> stop, CancellationToken ct) => Run(async () =>
        {
            path = PsPath.Clean(path); var at = start; var moved = false; var d = await Passive(ct).ConfigureAwait(false);
            try
            {
                if (!await From(at, ct).ConfigureAwait(false)) at = 0;
                if (to.CanSeek) Local(() => { to.SetLength(at); to.Position = at; return 0; });
                var r = await Cmd("RETR " + path, ct).ConfigureAwait(false);
                if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
                var b = new byte[262144]; int n; var s = d.GetStream();
                while ((n = await Timed(s.ReadAsync(b, 0, b.Length), 30000, ct).ConfigureAwait(false)) > 0)
                {
                    moved = true; Local(() => { to.Write(b, 0, n); return 0; }); at += n; progress(at);
                    if (stop()) { Reset(d); Drop(); return at; }
                }
                if (r.code < 200) { var e = await Reply(ct).ConfigureAwait(false); if (e.code >= 400) throw Broke(e.code, e.text, path); }
                d.Close(); return at;
            }
            catch (Exception e) { var w = await Why(e, d, path, moved).ConfigureAwait(false); if (w == e) throw; throw w; }
        }, ct);

        /// <summary>A problem with a file on this PC must not be taken for a lost connection.</summary>
        static T Local<T>(Func<T> f)
        {
            try { return f(); }
            catch (IOException e) { throw new UserError((e.HResult & 0xFFFF) == 112 || (e.HResult & 0xFFFF) == 39 ? "This PC is out of space there." : "A file on this PC could not be used: " + e.Message); }
        }

        Task<bool> Simple(string cmd, string path, CancellationToken ct) => Run(async () =>
        {
            var r = await Cmd(cmd + " " + PsPath.Clean(path), ct).ConfigureAwait(false);
            if (r.code >= 400 || r.code == 0) throw Say(r.code, r.text, path);
            return true;
        }, ct);

        public Task Delete(string path, CancellationToken ct) => Simple("DELE", path, ct);
        public Task RemoveDir(string path, CancellationToken ct) => Simple("RMD", path, ct);
        public Task MakeDir(string path, CancellationToken ct) => Simple("MKD", path, ct);

        public Task Rename(string from, string to, CancellationToken ct) => Run(async () =>
        {
            var r = await Cmd("RNFR " + PsPath.Clean(from), ct).ConfigureAwait(false);
            if (r.code >= 400) throw Say(r.code, r.text, from);
            r = await Cmd("RNTO " + PsPath.Clean(to), ct).ConfigureAwait(false);
            if (r.code >= 400) throw Say(r.code, r.text, to);
            return true;
        }, ct);

        public async Task<bool> DirExists(string path, CancellationToken ct)
        {
            try { await List(path, ct).ConfigureAwait(false); return true; } catch (FtpError) { return false; }
        }

        /// <summary>Makes a folder and the ones above it, where they are missing.</summary>
        public async Task MakeDirs(string path, CancellationToken ct)
        {
            path = PsPath.Clean(path);
            if (path == "/" || await DirExists(path, ct).ConfigureAwait(false)) return;
            await MakeDirs(PsPath.Parent(path), ct).ConfigureAwait(false);
            await MakeDir(path, ct).ConfigureAwait(false);
        }

        /// <summary>Every file under a folder, with its path relative to that folder.</summary>
        public async Task<List<(string rel, FtpEntry e)>> Walk(string root, CancellationToken ct, int limit = 200000)
        {
            var o = new List<(string, FtpEntry)>(); var todo = new Queue<string>(); todo.Enqueue("");
            while (todo.Count > 0)
            {
                var r = todo.Dequeue();
                foreach (var e in await List(r == "" ? root : root + "/" + r, ct).ConfigureAwait(false))
                {
                    var rel = r == "" ? e.name : r + "/" + e.name; o.Add((rel, e));
                    if (o.Count > limit) throw new UserError("That folder has too many files.");
                    if (e.dir) { if (rel.Count(c => c == '/') > 40) throw new UserError("That folder goes too deep."); todo.Enqueue(rel); }
                }
            }
            return o;
        }

        public void Dispose() => Drop();
    }
}
