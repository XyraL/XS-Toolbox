using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Shows a status on the person's own Discord profile. It talks to the Discord app on this PC through its pipe, never to the internet,
    /// and only after the person turned it on. When the app closes, Discord takes the status away by itself.
    /// </summary>
    public sealed class Discord : IDisposable
    {
        static readonly string Pipe = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_DISCORD") ?? "discord-ipc-"; // tests bring their own
        static readonly TimeSpan Again = TimeSpan.FromSeconds(Pipe == "discord-ipc-" ? 15 : 1), Gap = TimeSpan.FromSeconds(Pipe == "discord-ipc-" ? 4 : .3);
        readonly Action<string, string> _say; readonly object _lock = new object(); TaskCompletionSource<bool> _news = New();
        string _app, _state = "off", _who; JObject _show; int _turn; bool _over, _running; NamedPipeClientStream _pipe;

        static TaskCompletionSource<bool> New() => new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

        /// <param name="say">Hears "off", "looking" (Discord is not open), "on" with the person's name there, "refused" when it takes the app but not the status, or "bad" with a reason.</param>
        public Discord(Action<string, string> say) { _say = say; }
        public object State { get { lock (_lock) return new { state = _state, who = _who }; } }

        /// <summary>What to show from now on. No app means off, and no activity means connected but showing nothing.</summary>
        public void Show(string app, JObject activity)
        {
            lock (_lock)
            {
                if (_over) return; _show = activity; _turn++; _news.SetResult(true); _news = New();
                if (app != _app) { _app = app; _pipe?.Dispose(); }
                if (_app != null && !_running) { _running = true; Task.Run(Run); }
            }
            if (app == null) Say("off", null);
        }

        void Say(string state, string who) { lock (_lock) { if (state != "off" && _app == null || state == _state && who == _who) return; _state = state; _who = who; } _say(state, who); }

        async Task Run()
        {
            while (true)
            {
                string app; lock (_lock) { app = _app; if (_over || app == null) { _running = false; return; } }
                string bad = null;
                try { bad = await Talk(app).ConfigureAwait(false); }
                catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException || e is TimeoutException || e is UnauthorizedAccessException || e is JsonException || e is OperationCanceledException) { }
                lock (_lock) { _pipe?.Dispose(); _pipe = null; if (app != _app) continue; }
                Say(bad == null ? "looking" : "bad", bad);
                // A wrong app ID stays wrong, so then only a change is worth another try.
                for (var until = DateTime.UtcNow + Again; ;) { lock (_lock) if (_over || app != _app) break; if (bad == null && DateTime.UtcNow > until) break; await Task.Delay(300).ConfigureAwait(false); }
            }
        }

        /// <summary>One connection. Returns why Discord will not have this app, or throws when the connection ends.</summary>
        async Task<string> Talk(string app)
        {
            NamedPipeClientStream p = null;
            for (int i = 0; i < 10 && p == null; i++)
            {
                var x = new NamedPipeClientStream(".", Pipe + i, PipeDirection.InOut, PipeOptions.Asynchronous);
                try { x.Connect(20); p = x; } catch (Exception e) when (e is TimeoutException || e is IOException || e is UnauthorizedAccessException) { x.Dispose(); }
            }
            if (p == null) return null;
            lock (_lock) { if (_over || app != _app) { p.Dispose(); return null; } _pipe = p; }
            await Write(p, 0, new JObject { ["v"] = 1, ["client_id"] = app }).ConfigureAwait(false);
            var (op, hi) = await Read(p).ConfigureAwait(false);
            if (op == 2) return Files.OneLine((string)hi["message"], 120) ?? "Discord did not say why.";
            if ((string)hi["evt"] != "READY") return null;
            var u = hi["data"]?["user"]; var me = Files.OneLine((string)u?["global_name"] ?? (string)u?["username"], 60) ?? "Discord"; Say("on", me);

            int sent = -1; var at = DateTime.MinValue; var read = Read(p);
            while (true)
            {
                JObject show; int turn; Task news; lock (_lock) { if (_over || app != _app) return null; show = _show; turn = _turn; news = _news.Task; }
                // Discord takes five changes in twenty seconds, so quick changes are gathered and only the last one is sent.
                if (turn != sent && DateTime.UtcNow - at >= Gap)
                {
                    await Write(p, 1, new JObject { ["cmd"] = "SET_ACTIVITY", ["nonce"] = Guid.NewGuid().ToString(), ["args"] = new JObject { ["pid"] = Process.GetCurrentProcess().Id, ["activity"] = show } }).ConfigureAwait(false);
                    sent = turn; at = DateTime.UtcNow;
                }
                var first = turn == sent ? await Task.WhenAny(read, news).ConfigureAwait(false) : await Task.WhenAny(read, Task.Delay(200)).ConfigureAwait(false);
                if (first != read) continue;
                var (o, m) = await read.ConfigureAwait(false);
                if (o == 1 && (string)m["cmd"] == "SET_ACTIVITY") { if ((string)m["evt"] == "ERROR") Say("refused", Files.OneLine((string)m["data"]?["message"], 200) ?? "It did not say why."); else Say("on", me); }
                if (o == 2) return null; if (o == 3) await Write(p, 4, m).ConfigureAwait(false);
                read = Read(p);
            }
        }

        static async Task Write(Stream s, int op, JObject o)
        {
            var b = Encoding.UTF8.GetBytes(o.ToString(Formatting.None)); var f = new byte[8 + b.Length];
            BitConverter.GetBytes(op).CopyTo(f, 0); BitConverter.GetBytes(b.Length).CopyTo(f, 4); b.CopyTo(f, 8);
            await s.WriteAsync(f, 0, f.Length).ConfigureAwait(false); await s.FlushAsync().ConfigureAwait(false);
        }
        static async Task<(int, JObject)> Read(Stream s)
        {
            var h = await Full(s, 8).ConfigureAwait(false); var n = BitConverter.ToInt32(h, 4); if (n < 0 || n > 1 << 20) throw new IOException("Not Discord.");
            return (BitConverter.ToInt32(h, 0), JObject.Parse(Encoding.UTF8.GetString(await Full(s, n).ConfigureAwait(false))));
        }
        static async Task<byte[]> Full(Stream s, int n) { var b = new byte[n]; for (int i = 0; i < n;) { var k = await s.ReadAsync(b, i, n - i).ConfigureAwait(false); if (k == 0) throw new IOException("Discord closed."); i += k; } return b; }

        public void Dispose() { lock (_lock) { _over = true; _app = null; _pipe?.Dispose(); } }
    }
}
