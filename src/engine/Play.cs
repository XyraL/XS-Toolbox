using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Remote play. The part that talks to the PS5 is a small program of its own (see play/), carried inside this app.
    /// It is started when it is needed and spoken to through its input and output: no port is open on this PC,
    /// and the keys of a linked PS5 are never on a command line.
    /// </summary>
    public sealed class Play : IDisposable
    {
        readonly string _dir, _file, _logFile; readonly object _lock = new object(); readonly Dictionary<string, DateTime> _free = new Dictionary<string, DateTime>(); Player _now;
        public Play(string home) { _dir = Path.Combine(home, "runtime"); _file = Path.Combine(home, "remote-play.json"); _logFile = Path.Combine(home, "remote-play.log"); }
        public bool Playing { get { lock (_lock) return _now != null; } }
        /// <summary>What the last session noted. It holds no key, code or account.</summary>
        public string Log { get { try { using (var f = new FileStream(_logFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) using (var r = new StreamReader(f)) return r.ReadToEnd(); } catch (IOException) { return ""; } } }

        // ── The consoles this PC is linked with ──

        class Link { public string id, ip, name, user, secret; }
        static readonly byte[] Salt = Encoding.ASCII.GetBytes("XyraL Toolbox remote play");
        List<Link> Links() { try { return File.Exists(_file) ? JsonConvert.DeserializeObject<List<Link>>(File.ReadAllText(_file)) ?? new List<Link>() : new List<Link>(); } catch (JsonException) { return new List<Link>(); } }
        void Save(List<Link> l) => Files.WriteAtomic(_file, JsonConvert.SerializeObject(l, Formatting.Indented));
        static string Id(string s) => Regex.Replace(s ?? "", "[^0-9A-Fa-f]", "").ToUpperInvariant();
        /// <summary>By the console's own number when it answered with one, because its address can change.</summary>
        Link Of(string ip, string id) { var l = Links(); id = Id(id); return (id.Length > 0 ? l.FirstOrDefault(x => x.id == id) : null) ?? l.FirstOrDefault(x => x.ip == ip); }
        public object Linked(string ip, string id) { var l = Of(ip, id); return l == null ? null : new { l.name, l.user }; }
        public void Forget(string ip, string id) { lock (_lock) { var x = Of(ip, id); if (x != null) Save(Links().Where(l => l.id != x.id).ToList()); } }

        /// <summary>Links this PC with the PS5. The code is 8 digits, from the helper or typed by the person. Says "pending" when the PS5 wants a fresh one.</summary>
        public async Task<string> Pair(string host, string ip, byte[] account, string user, string pin, CancellationToken ct)
        {
            JObject said = null; using (var p = new Player(Exe(), _logFile, true))
            {
                p.Say = o => { if ((string)o["ev"] == "paired" || (string)o["ev"] == "failed") said = o; };
                using (ct.Register(p.Dispose)) { p.Start(new { @do = "pair", host, account = Convert.ToBase64String(account), pin }); await p.Over.ConfigureAwait(false); }
            }
            ct.ThrowIfCancellationRequested(); if (said == null) throw new UserError("Linking stopped without an answer. Try again.");
            if ((string)said["ev"] == "failed") { if ((string)said["kind"] == "pending") return "pending"; throw new UserError(PairWhy((string)said["why"])); }
            var secret = Encoding.UTF8.GetBytes((string)said["regist"] + ":" + (string)said["key"]); var n = new Link { id = Id((string)said["mac"]), ip = ip, name = (string)said["name"], user = user, secret = Convert.ToBase64String(ProtectedData.Protect(secret, Salt, DataProtectionScope.CurrentUser)) };
            lock (_lock) Save(Links().Where(l => l.id != n.id && l.ip != ip).Append(n).ToList()); return "linked";
        }
        static string PairWhy(string w) => w.Contains("80108b02") ? "The PS5 says this account does not fit. The user on the PS5 has to be the one you link with."
            : w.Contains("80108b10") ? "Someone is using Remote Play on the PS5 right now. End that first." : w.Contains("80108b") ? "The PS5 refused the code. A code works once and for a few minutes, so get a new one."
            : w.Contains("not answering pairing") ? "The PS5 does not answer the request to link. Remote Play has to be on, and the code has to be fresh." : "Linking did not work: " + w;

        // ── Playing ──

        /// <summary>How long the PS5 still holds the place of the last session. It has only one.</summary>
        public int Wait(string ip) { lock (_lock) return _free.TryGetValue(ip, out var t) ? Math.Max(0, (int)Math.Ceiling((t - DateTime.UtcNow).TotalSeconds)) : 0; }
        public void Start(string host, string ip, string id, JObject how, Action<JObject> say, Action<string> media, Action over)
        {
            lock (_lock)
            {
                if (_now != null) throw new UserError("Remote play is running already.");
                var k = Keys(ip, id);
                var p = new Player(Exe(), _logFile, false);
                p.Say = o => { var w = (int?)o["wait"] ?? 0; if (w > 0) lock (_lock) _free[ip] = DateTime.UtcNow.AddSeconds(w); say(o); }; p.Media = media;
                p.Start(new { @do = "play", host, regist = k[0], key = k[1], width = (int?)how["width"] ?? 1280, height = (int?)how["height"] ?? 720, fps = (int?)how["fps"] ?? 60, kbps = (int?)how["kbps"] ?? 10000, codec = (string)how["codec"] ?? "h264", wake = (bool?)how["wake"] ?? false });
                _now = p; p.Over.ContinueWith(_ => { lock (_lock) if (_now == p) _now = null; p.Dispose(); over(); }, TaskScheduler.Default);
            }
        }
        /// <summary>Wakes a PS5 in rest mode. It never answers to that, so the next look shows if it worked.</summary>
        public async Task Wake(string host, string ip, string id, CancellationToken ct)
        {
            JObject said = null; var k = Keys(ip, id); using (var p = new Player(Exe(), _logFile, true)) { p.Say = o => said = o; using (ct.Register(p.Dispose)) { p.Start(new { @do = "wake", host, regist = k[0], key = k[1] }); await p.Over.ConfigureAwait(false); } }
            ct.ThrowIfCancellationRequested(); if ((string)said?["ev"] != "sent") throw new UserError("The PS5 could not be called. " + (string)said?["why"]);
        }
        string[] Keys(string ip, string id)
        {
            var l = Of(ip, id) ?? throw new UserError("This PC is not linked with this PS5 yet.");
            try { return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(l.secret), Salt, DataProtectionScope.CurrentUser)).Split(':'); }
            catch (Exception e) when (e is CryptographicException || e is FormatException) { throw new UserError("The link with this PS5 belongs to another Windows user. Link it again."); }
        }
        /// <summary>Hands on what the page says: the controller, the passcode, or a request for a whole picture.</summary>
        public void Tell(JObject o) { Player p; lock (_lock) p = _now; p?.Tell(o); }
        public void Stop() { Player p; lock (_lock) p = _now; p?.Stop(); }
        public void Dispose() => Stop();

        string Exe()
        {
            var want = Program.Resource("play/xyral-play.exe") ?? throw new UserError("Remote play is missing from this copy of the app. Download the app again."); Directory.CreateDirectory(_dir); var f = Path.Combine(_dir, "xyral-play.exe");
            try { if (!File.Exists(f) || !File.ReadAllBytes(f).SequenceEqual(want)) File.WriteAllBytes(f, want); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { throw new UserError("The part for remote play could not be written to " + f + ". " + e.Message); }
            return f;
        }

        /// <summary>One run of the program. When this app closes, its input ends, and it says goodbye to the PS5 and goes.</summary>
        sealed class Player : IDisposable
        {
            readonly Process _p; readonly StreamWriter _log; readonly TaskCompletionSource<bool> _over = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously); readonly object _in = new object(); Stream _to; bool _gone;
            public Action<JObject> Say = o => { }; public Action<string> Media = s => { }; public Task Over => _over.Task;
            public Player(string exe, string log, bool more)
            {
                _p = new Process { StartInfo = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardErrorEncoding = Encoding.UTF8, WorkingDirectory = Path.GetDirectoryName(exe) } };
                try { _log = new StreamWriter(new FileStream(log, more ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete)) { AutoFlush = true }; } catch (IOException) { _log = StreamWriter.Null; }
            }
            public void Start(object first)
            {
                try { _p.Start(); } catch (System.ComponentModel.Win32Exception e) { _over.TrySetResult(true); throw new UserError("Windows did not start the part for remote play. A virus scanner may be holding it back. " + e.Message); }
                _to = _p.StandardInput.BaseStream; Tell(JObject.FromObject(first));
                var err = Task.Run(async () => { string l; int n = 0; while ((l = await _p.StandardError.ReadLineAsync().ConfigureAwait(false)) != null) if (n++ < 20000) _log.WriteLine(l); });
                Task.Run(() => { try { Read(_p.StandardOutput.BaseStream); } catch (Exception e) when (e is IOException || e is JsonException || e is ObjectDisposedException || e is InvalidOperationException) { } err.Wait(2000); _over.TrySetResult(true); });
            }
            void Read(Stream s)
            {
                var h = new byte[4]; bool Fill(byte[] b, int n) { int at = 0; while (at < n) { var r = s.Read(b, at, n - at); if (r <= 0) return false; at += r; } return true; }
                while (Fill(h, 4))
                {
                    var n = BitConverter.ToInt32(h, 0); if (n < 1 || n > 32 << 20) return; var b = new byte[n]; if (!Fill(b, n)) return;
                    if (b[0] == 'J') Say(JObject.Parse(Encoding.UTF8.GetString(b, 1, n - 1))); else Media((char)b[0] + Convert.ToBase64String(b, 1, n - 1));
                }
            }
            public void Tell(JObject o)
            {
                var b = Encoding.UTF8.GetBytes(o.ToString(Formatting.None) + "\n");
                lock (_in) { if (_gone || _to == null) return; try { _to.Write(b, 0, b.Length); _to.Flush(); } catch (Exception e) when (e is IOException || e is ObjectDisposedException) { } }
            }
            /// <summary>Lets it say goodbye, so the PS5 frees its place soon. One that does not go by itself is ended.</summary>
            public void Stop() { lock (_in) { if (_gone) return; _gone = true; try { _to?.Dispose(); } catch (IOException) { } } Task.WhenAny(Over, Task.Delay(8000)).ContinueWith(_ => { if (!Over.IsCompleted) Kill(); }, TaskScheduler.Default); }
            void Kill() { try { if (!_p.HasExited) _p.Kill(); } catch (Exception e) when (e is InvalidOperationException || e is System.ComponentModel.Win32Exception) { } }
            public void Dispose() { Stop(); if (!Over.IsCompleted) Kill(); try { _log.Dispose(); } catch (ObjectDisposedException) { } }
        }
    }
}
