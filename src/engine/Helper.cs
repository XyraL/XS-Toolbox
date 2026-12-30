using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>A helper runs, but it was started by another PC and only listens to that one.</summary>
    public class NotOurs : UserError { public NotOurs(string m) : base(m) { } }

    /// <summary>
    /// One connection to the XyraL Helper, our own payload (see the helper folder). It does on the console what
    /// a file server cannot. Every request gets one answer, in order, so many can be sent ahead.
    /// </summary>
    public class Helper : IDisposable
    {
        public const string Version = "0.5"; public const int DefaultPort = 9855;
        public const uint INFO = 1, PUT = 2, GET = 3, WALK = 4, COPY = 5, MOVE = 6, HASH = 7, UNZIP = 8, DEL = 9, MKDIR = 10, POWER = 11, FAN = 12, INSTALL = 13, QUIT = 14, FORGET = 15, REMOTE = 16, CALL = 17;
        const uint Magic = 0x31485958, OK = 100, ERR = 101, PROGRESS = 102, DATA = 103;
        readonly TcpClient _c; readonly NetworkStream _s; readonly byte[] _b = new byte[1 << 18]; int _at, _end; volatile bool _gone; CancellationTokenRegistration _reg; CancellationToken _ct;
        /// <summary>The address of this PC, as the PS5 sees it.</summary>
        public IPAddress Mine => ((IPEndPoint)_c.Client.LocalEndPoint).Address;
        Helper(TcpClient c, CancellationToken ct) { _c = c; _s = c.GetStream(); _ct = ct; _reg = ct.Register(Dispose); }
        public void Dispose() { if (_gone) return; _gone = true; _reg.Dispose(); _c.Dispose(); }

        // ── The program itself ──

        /// <summary>The secret of this PC. Without it the helper answers nothing.</summary>
        public static byte[] Key(string file)
        {
            if (File.Exists(file)) { var b = File.ReadAllBytes(file); if (b.Length == 32) return b; }
            var k = new byte[32]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(k); File.WriteAllBytes(file, k); return k;
        }

        /// <summary>The payload with the key of this PC written in.</summary>
        public static byte[] Elf(byte[] key)
        {
            byte[] b; using (var s = typeof(Helper).Assembly.GetManifestResourceStream("helper/xyral-helper.elf")) using (var m = new MemoryStream()) { s.CopyTo(m); b = m.ToArray(); }
            var mark = Encoding.ASCII.GetBytes("XYRAL-HELPER-KEY"); int at = -1, n = 0;
            for (int i = Array.IndexOf(b, mark[0]); i >= 0 && i + 48 <= b.Length; i = Array.IndexOf(b, mark[0], i + 1)) { int k = 1; while (k < 16 && b[i + k] == mark[k]) k++; if (k == 16) { at = i; n++; } }
            if (n != 1) throw new UserError("The helper inside this app is damaged. Download the app again."); Buffer.BlockCopy(key, 0, b, at + 16, 32); return b;
        }

        // ── Talking to it ──

        public static async Task<Helper> Open(string ip, int port, byte[] key, CancellationToken ct, int ms = 3000)
        {
            var c = await Net.Connect(ip, port, ms, ct, "The XyraL Helper is not running on the PS5.").ConfigureAwait(false); c.SendBufferSize = c.ReceiveBufferSize = 1 << 20; var h = new Helper(c, ct);
            try
            {
                var hi = await h.Read(24, 6000).ConfigureAwait(false); if (Encoding.ASCII.GetString(hi, 0, 8) != "XYRLHLP1") throw new LinkError($"Something else answers on port {port} of the PS5.");
                using (var m = new HMACSHA256(key)) await h.Write(m.ComputeHash(hi, 8, 16)).ConfigureAwait(false);
                try { await h.Answer(null, null, 6000).ConfigureAwait(false); } catch (LinkError) { throw; } catch (UserError e) { throw new NotOurs(e.Message); }
                return h;
            }
            catch { h.Dispose(); throw; }
        }

        Exception Lost(Exception e = null) { var stop = _ct.IsCancellationRequested; Dispose(); return stop ? (Exception)new OperationCanceledException(_ct) : new LinkError("The connection to the helper on the PS5 was lost."); }
        async Task<T> Timed<T>(Task<T> t, int ms)
        {
            using (var c = new CancellationTokenSource())
            {
                if (await Task.WhenAny(t, Task.Delay(ms, c.Token)).ConfigureAwait(false) != t) { _ = t.ContinueWith(x => { var _ = x.Exception; }, TaskScheduler.Default); throw Lost(); }
                c.Cancel(); return await t.ConfigureAwait(false);
            }
        }
        /// <summary>Fills the buffer. It speaks up at least every few seconds while it works, so a long silence means it is gone.</summary>
        async Task Fill(int ms)
        {
            try { _at = 0; _end = 0; if (_gone) throw Lost(); _end = await Timed(_s.ReadAsync(_b, 0, _b.Length), ms).ConfigureAwait(false); }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException) { throw Lost(e); }
            if (_end == 0) throw Lost();
        }
        async Task<byte[]> Read(int n, int ms = 180000)
        {
            var o = new byte[n]; for (int k = 0; k < n;) { if (_at == _end) await Fill(ms).ConfigureAwait(false); var m = Math.Min(n - k, _end - _at); Buffer.BlockCopy(_b, _at, o, k, m); _at += m; k += m; }
            return o;
        }
        async Task Into(Stream to, long n) { while (n > 0) { if (_at == _end) await Fill(180000).ConfigureAwait(false); var m = (int)Math.Min(n, _end - _at); to.Write(_b, _at, m); _at += m; n -= m; } }
        async Task Write(byte[] b)
        {
            try { if (_gone) throw Lost(); await Timed(Task.Run(async () => { await _s.WriteAsync(b, 0, b.Length).ConfigureAwait(false); return true; }), 120000).ConfigureAwait(false); }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException) { throw Lost(e); }
        }

        static byte[] Pack(params object[] l)
        {
            var m = new MemoryStream(); var w = new BinaryWriter(m);
            foreach (var x in l) switch (x) { case string s: var b = Encoding.UTF8.GetBytes(s); w.Write(b.Length); w.Write(b); break; case byte v: w.Write(v); break; case uint v: w.Write(v); break; case long v: w.Write(v); break; case byte[] v: w.Write(v); break; default: throw new ArgumentException(); }
            return m.ToArray();
        }
        /// <summary>Sends a request without waiting for its answer. Texts are paths.</summary>
        public Task Send(uint op, params object[] what) { var b = Pack(what); return Write(Pack(Magic, op, (long)b.Length, b)); }

        /// <summary>The next answer. A refusal comes out as a UserError, and the connection goes on working.</summary>
        public async Task<byte[]> Answer(Action<string, long, long> progress = null, Action<byte[]> data = null, int ms = 180000, Stream body = null)
        {
            while (true)
            {
                var h = await Read(16, ms).ConfigureAwait(false); var op = BitConverter.ToUInt32(h, 4); var n = BitConverter.ToInt64(h, 8);
                if (BitConverter.ToUInt32(h, 0) != Magic || n < 0 || (body == null || op != OK) && n > 1 << 24) throw Lost();
                if (op == OK && body != null && n >= 16) { var k = await Read(16).ConfigureAwait(false); await Into(body, n - 16).ConfigureAwait(false); return k; }
                var b = await Read((int)n).ConfigureAwait(false);
                if (op == OK) return b; if (op == ERR) throw new UserError(Encoding.UTF8.GetString(b)); if (op == DATA) data?.Invoke(b);
                if (op == PROGRESS && n >= 16) progress?.Invoke(Encoding.UTF8.GetString(b, 16, b.Length - 16), BitConverter.ToInt64(b, 0), BitConverter.ToInt64(b, 8));
            }
        }
        public async Task<byte[]> Ask(uint op, Action<string, long, long> progress, params object[] what) { await Send(op, what).ConfigureAwait(false); return await Answer(progress).ConfigureAwait(false); }
        public async Task<JObject> Info() => JObject.Parse(Encoding.UTF8.GetString(await Ask(INFO, null).ConfigureAwait(false)));

        /// <summary>Asks for the same things as our page on the PS5 does, such as the save slots.</summary>
        public async Task<JObject> Call(string what, Action<string, long, long> progress, params (string key, string value)[] with)
        {
            var b = await Ask(CALL, progress, "/api/" + what + (with.Length > 0 ? "?" + string.Join("&", with.Select(x => x.key + "=" + Uri.EscapeDataString(x.value))) : "")).ConfigureAwait(false);
            return b.Length == 0 ? new JObject() : JObject.Parse(Encoding.UTF8.GetString(b));
        }

        /// <summary>Everything under a folder, or null when there are links in it, which the file server knows better.</summary>
        public async Task<List<(string rel, FtpEntry e)>> Walk(string path)
        {
            var o = new List<(string, FtpEntry)>(); var links = false; await Send(WALK, path).ConfigureAwait(false);
            await Answer(null, b =>
            {
                for (int i = 0; i + 19 <= b.Length;)
                {
                    var n = BitConverter.ToUInt16(b, i + 17); var rel = Encoding.UTF8.GetString(b, i + 19, n); if (b[i] > 1) links = true;
                    // A name that is not proper UTF-8 would come out as another name.
                    if (Encoding.UTF8.GetByteCount(rel) != n || rel.IndexOf('\ufffd') >= 0) links = true;
                    o.Add((rel, new FtpEntry { name = rel.Substring(rel.LastIndexOf('/') + 1), dir = b[i] == 1, size = BitConverter.ToInt64(b, i + 1), mtime = BitConverter.ToInt64(b, i + 9) })); i += 19 + n;
                }
            }).ConfigureAwait(false);
            return links ? null : o;
        }

        /// <summary>
        /// Does many small things over a few connections at once, without waiting for one answer before the next request.
        /// send says if it sent something; receive takes the answer to it.
        /// </summary>
        public static async Task Many<T>(Func<CancellationToken, Task<Helper>> open, IReadOnlyList<T> items, int links, Func<Helper, T, Task<bool>> send, Func<Helper, T, Task> receive, Func<bool> stop, CancellationToken ct)
        {
            int next = -1;
            using (var all = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                async Task One()
                {
                    using (var h = await open(all.Token).ConfigureAwait(false)) using (var room = new SemaphoreSlim(40)) using (var some = new SemaphoreSlim(0))
                    {
                        var sent = new ConcurrentQueue<T>();
                        async Task Feed()
                        {
                            try
                            {
                                for (int i; !stop() && (i = Interlocked.Increment(ref next)) < items.Count;)
                                {
                                    await room.WaitAsync(all.Token).ConfigureAwait(false);
                                    if (await send(h, items[i]).ConfigureAwait(false)) { sent.Enqueue(items[i]); some.Release(); } else room.Release();
                                }
                            }
                            finally { some.Release(); }
                        }
                        var feed = Task.Run(Feed);
                        try { while (true) { await some.WaitAsync(all.Token).ConfigureAwait(false); if (!sent.TryDequeue(out var x)) break; await receive(h, x).ConfigureAwait(false); room.Release(); } }
                        catch { all.Cancel(); h.Dispose(); try { await feed.ConfigureAwait(false); } catch (Exception e) when (!(e is OperationCanceledException)) { if (!(e is LinkError)) throw; } catch (OperationCanceledException) { } throw; }
                        await feed.ConfigureAwait(false);
                    }
                }
                var l = Enumerable.Range(0, Math.Max(1, Math.Min(links, items.Count))).Select(_ => One()).ToArray();
                try { await Task.WhenAll(l).ConfigureAwait(false); }
                catch
                {
                    // The first that failed took the others with it, so its reason is the one that counts.
                    var why = l.Where(t => t.IsFaulted).SelectMany(t => t.Exception.InnerExceptions).ToList(); ct.ThrowIfCancellationRequested();
                    throw why.FirstOrDefault(e => !(e is LinkError)) ?? why.FirstOrDefault() ?? new LinkError("The connection to the helper on the PS5 was lost.");
                }
            }
        }
    }
}
