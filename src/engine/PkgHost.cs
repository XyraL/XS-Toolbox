using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    public class PkgInfo { public string path, name, contentId, titleId, kind; public long size; }

    /// <summary>
    /// Installs a .pkg from this PC. The PS5 downloads it like any other install, from a small server that
    /// only runs meanwhile, only knows this one file, and only answers that one PS5.
    /// </summary>
    public class PkgHost : IDisposable
    {
        const int Block = 65536;
        readonly TcpListener _l; readonly string _file, _path; readonly IPAddress _only; readonly long _size; readonly bool[] _have; long _served; long _seen = -1; int _open;
        readonly CancellationTokenSource _stop = new CancellationTokenSource();
        public string Url { get; }
        /// <summary>How much of the file the PS5 has fetched at least once.</summary>
        public long Served => Math.Min(_size, Interlocked.Read(ref _served) * Block);
        public bool Whole => Interlocked.Read(ref _served) >= _have.Length;
        public bool Asked => Interlocked.Read(ref _seen) >= 0;
        /// <summary>Seconds since the PS5 last fetched something.</summary>
        public double Quiet => unchecked(Environment.TickCount - (int)Interlocked.Read(ref _seen)) / 1000.0;

        public static PkgInfo Inspect(string path)
        {
            var f = new FileInfo(path); if (!f.Exists) throw new UserError("That file is not there any more.");
            var r = new PkgInfo { path = f.FullName, name = f.Name, size = f.Length };
            using (var s = f.Open(FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                byte[] At(long o, int n) { var b = new byte[n]; if (o < 0 || o + n > f.Length) return b; s.Position = o; int d = 0, k; while (d < n && (k = s.Read(b, d, n - d)) > 0) d += k; return b; }
                var h = At(0, 0x60); var m = Encoding.ASCII.GetString(h, 1, 3); long at = 0;
                if (h[0] != 0x7F || (m != "CNT" && m != "FIH")) throw new UserError($"{f.Name} is not a .pkg that a PlayStation knows. It may be damaged or still packed in a zip or rar.");
                r.kind = m == "CNT" ? "PS4" : "PS5"; if (m == "FIH") at = BitConverter.ToInt64(h, 0x58);
                var id = Encoding.ASCII.GetString(At(at + 0x40, 36)); if (Regex.IsMatch(id, @"^[A-Z]{2}\d{4}-[A-Z]{4}\d{5}_\d\d-[A-Z0-9]{16}$")) { r.contentId = id; r.titleId = id.Substring(7, 9); }
            }
            return r;
        }

        public PkgHost(string file, IPAddress mine, IPAddress only)
        {
            _file = file; _only = only; _size = new FileInfo(file).Length; _have = new bool[(_size + Block - 1) / Block];
            // The shell on the PS5 splits at spaces and signs, so the name in the address is kept plain.
            var n = Regex.Replace(Path.GetFileNameWithoutExtension(file), "[^A-Za-z0-9._-]+", "_").Trim('_', '.'); if (n == "") n = "package"; if (n.Length > 60) n = n.Substring(0, 60);
            _path = "/" + Guid.NewGuid().ToString("N").Substring(0, 12) + "/" + n + ".pkg";
            _l = new TcpListener(mine, 0); _l.Start(); Url = $"http://{mine}:{((IPEndPoint)_l.LocalEndpoint).Port}{_path}"; _ = Accept();
        }

        async Task Accept()
        {
            while (!_stop.IsCancellationRequested)
            {
                TcpClient c; try { c = await _l.AcceptTcpClientAsync().ConfigureAwait(false); } catch (Exception e) when (e is ObjectDisposedException || e is SocketException || e is InvalidOperationException) { return; }
                if (!((IPEndPoint)c.Client.RemoteEndPoint).Address.Equals(_only) || Volatile.Read(ref _open) > 32) { c.Close(); continue; }
                _ = Task.Run(() => Talk(c));
            }
        }

        async Task Talk(TcpClient c)
        {
            Interlocked.Increment(ref _open);
            try
            {
                using (c) using (_stop.Token.Register(() => { try { c.Close(); } catch { } })) using (var f = new FileStream(_file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 18))
                {
                    c.NoDelay = true; c.ReceiveTimeout = c.SendTimeout = 60000; var s = c.GetStream(); var b = new byte[1 << 18];
                    while (true)
                    {
                        var head = Head(s); if (head == null) return; Interlocked.Exchange(ref _seen, Environment.TickCount & 0xFFFFFFFFL);
                        var m = Regex.Match(head, @"^(GET|HEAD) (?:http://[^/ ]+)?(\S+) HTTP/1\.[01]\r\n"); var keep = !Regex.IsMatch(head, @"\r\nConnection:\s*close", RegexOptions.IgnoreCase) && head.Contains(" HTTP/1.1\r\n");
                        if (!m.Success || m.Groups[2].Value.Split('?')[0] != _path) { await Say(s, "404 Not Found", "Content-Length: 0\r\nConnection: close\r\n").ConfigureAwait(false); return; }
                        long from = 0, to = _size - 1; var r = Regex.Match(head, @"\r\nRange:\s*bytes=(\d*)-(\d*)\s*\r\n", RegexOptions.IgnoreCase); var part = r.Success && (r.Groups[1].Value + r.Groups[2].Value) != "";
                        if (part)
                        {
                            if (r.Groups[1].Value == "") from = Math.Max(0, _size - Num(r.Groups[2].Value)); else { from = Num(r.Groups[1].Value); if (r.Groups[2].Value != "") to = Math.Min(to, Num(r.Groups[2].Value)); }
                            if (from > to) { await Say(s, "416 Range Not Satisfiable", $"Content-Range: bytes */{_size}\r\nContent-Length: 0\r\n").ConfigureAwait(false); if (!keep) return; continue; }
                        }
                        await Say(s, part ? "206 Partial Content" : "200 OK", $"Content-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nContent-Length: {to - from + 1}\r\n" + (part ? $"Content-Range: bytes {from}-{to}/{_size}\r\n" : "") + (keep ? "Connection: keep-alive\r\n" : "Connection: close\r\n")).ConfigureAwait(false);
                        if (m.Groups[1].Value == "GET")
                            for (f.Position = from; from <= to;)
                            {
                                int n = f.Read(b, 0, (int)Math.Min(b.Length, to - from + 1)); if (n == 0) return;
                                await s.WriteAsync(b, 0, n, _stop.Token).ConfigureAwait(false); Mark(from, n); from += n; Interlocked.Exchange(ref _seen, Environment.TickCount & 0xFFFFFFFFL);
                            }
                        if (!keep) return;
                    }
                }
            }
            catch (Exception e) when (e is IOException || e is SocketException || e is ObjectDisposedException || e is OperationCanceledException || e is InvalidOperationException) { }
            finally { Interlocked.Decrement(ref _open); }
        }

        static long Num(string s) => long.TryParse(s, out var n) ? n : 0;
        /// <summary>A block counts once its last byte went out, or the last byte of the file.</summary>
        void Mark(long at, int n) { lock (_have) for (long k = at / Block; k <= (at + n - 1) / Block; k++) { var end = Math.Min(_size, (k + 1) * Block); if (at + n >= end && !_have[k]) { _have[k] = true; Interlocked.Increment(ref _served); } } }
        static string Head(NetworkStream s)
        {
            var o = new StringBuilder(); int b;
            while ((b = s.ReadByte()) >= 0) { o.Append((char)b); if (o.Length > 8192) return null; if (b == '\n' && o.Length > 3 && o[o.Length - 2] == '\r' && o[o.Length - 3] == '\n') return o.ToString(); }
            return null;
        }
        static Task Say(NetworkStream s, string code, string h) { var b = Encoding.ASCII.GetBytes($"HTTP/1.1 {code}\r\n{h}\r\n"); return s.WriteAsync(b, 0, b.Length); }

        /// <summary>The shell only passes the wish on. The helper also says what the PS5 answered.</summary>
        static async Task Ask(Helper h, string url)
        {
            uint r; try { r = BitConverter.ToUInt32(await h.Ask(Helper.INSTALL, null, url).ConfigureAwait(false), 0); } catch (LinkError) { return; } // the fetching goes on without it
            if (r != 0) throw new UserError($"The PS5 refused this package. Its error code is 0x{r:X8}.");
        }

        /// <summary>Asks the PS5 to install it and stays until everything was fetched.</summary>
        public static async Task<bool> Install(string ip, int shell, Helper help, string file, Action<string, long, long> progress, Action<string> hint, CancellationToken ct)
        {
            var p = Inspect(file); var mine = help?.Mine ?? await PsShell.MyAddress(ip, shell, ct).ConfigureAwait(false);
            using (var h = new PkgHost(p.path, mine, IPAddress.Parse(ip)))
            {
                var ask = help == null ? PsShell.Install(ip, shell, h.Url, ct) : Ask(help, h.Url); var t0 = DateTime.UtcNow; var told = false;
                while (true)
                {
                    await Task.Delay(300, ct).ConfigureAwait(false); progress(p.name, h.Served, p.size);
                    if (ask.IsFaulted && (!h.Asked || help != null)) await ask.ConfigureAwait(false);
                    if (h.Whole) { await Task.Delay(1500, ct).ConfigureAwait(false); return true; }
                    if (!h.Asked)
                    {
                        var s = (DateTime.UtcNow - t0).TotalSeconds;
                        if (s > 20 && !told) { told = true; hint("The PS5 has not fetched the file yet. If Windows asks, allow XyraL Toolbox in the firewall for private networks."); }
                        if (s > 120) throw new UserError("The PS5 did not fetch the file. Allow XyraL Toolbox in the Windows firewall, and check that your jailbreak can install .pkg files, then try again.");
                    }
                    else if (h.Quiet > 120 && h.Served > p.size * .98) return true;
                    else if (h.Quiet > 900) throw new UserError($"The PS5 stopped fetching at {h.Served * 100 / p.size} percent. Look at its downloads and notifications.");
                }
            }
        }

        public void Dispose() { _stop.Cancel(); try { _l.Stop(); } catch (SocketException) { } }
    }
}
