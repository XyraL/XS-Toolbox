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
    public class Mount { public string path, from; public long size, used, free; }
    public class PsInfo { public int? cpu, chip; public List<Mount> mounts = new List<Mount>(); }

    /// <summary>
    /// Games, storage and rest mode, through the shell payload (shsrv). Every request is a connection of
    /// its own: it waits for the prompt, sends its commands one by one, and reads what comes back.
    /// </summary>
    public static class PsShell
    {
        static readonly Regex Prompt = new Regex(@"(?:^|\n)/[^\n]*\$ $", RegexOptions.CultureInvariant);
        static readonly Regex Title = new Regex(@"^(?!NPXS)[A-Z]{4}\d{5}$", RegexOptions.CultureInvariant);

        /// <summary>The greeting first, then the answer to each command.</summary>
        static async Task<List<string>> Run(string ip, int port, CancellationToken ct, bool lastMayHang, params string[] cmds) => await Run(ip, port, ct, lastMayHang ? 5000 : 0, cmds).ConfigureAwait(false);

        /// <summary>With a time in lastMs, the last command may take that long and is allowed to stay silent.</summary>
        static async Task<List<string>> Run(string ip, int port, CancellationToken ct, int lastMs, params string[] cmds)
        {
            var o = new List<string>();
            using (var c = await Net.Connect(ip, port, 4000, ct, "The shell is not running on the PS5. Start it, then try again.").ConfigureAwait(false))
            {
                var s = c.GetStream(); var b = new byte[16384];
                async Task<string> Answer(int ms)
                {
                    var t = new MemoryStream(); var end = DateTime.UtcNow.AddMilliseconds(ms);
                    while (true)
                    {
                        var r = s.ReadAsync(b, 0, b.Length); var left = (int)(end - DateTime.UtcNow).TotalMilliseconds;
                        if (left <= 0 || await Task.WhenAny(r, Task.Delay(Math.Max(1, left), ct)).ConfigureAwait(false) != r)
                        {
                            _ = r.ContinueWith(x => { var _ = x.Exception; }, TaskScheduler.Default);
                            ct.ThrowIfCancellationRequested(); throw new LinkError("The shell on the PS5 did not answer. Try again.");
                        }
                        int n; try { n = await r.ConfigureAwait(false); } catch (IOException) { n = 0; }
                        if (n == 0) throw new LinkError("The shell on the PS5 closed the connection. Try again.");
                        t.Write(b, 0, n); if (t.Length > 4_000_000) throw new LinkError("The shell on the PS5 sent too much.");
                        var text = Regex.Replace(Encoding.UTF8.GetString(t.ToArray()).Replace("\r", "").Replace("\0", ""), @"\x1b\[[0-9;?]*[A-Za-z]", "");
                        var m = Prompt.Match(text); if (m.Success) return text.Substring(0, m.Index);
                    }
                }
                o.Add(await Answer(8000).ConfigureAwait(false));
                for (int i = 0; i < cmds.Length; i++)
                {
                    var w = Encoding.UTF8.GetBytes(cmds[i] + "\n"); await s.WriteAsync(w, 0, w.Length, ct).ConfigureAwait(false);
                    // Going to rest mode takes the network with it, so no answer is a good answer there.
                    try { o.Add(await Answer(lastMs > 0 && i == cmds.Length - 1 ? lastMs : 15000).ConfigureAwait(false)); }
                    catch (LinkError) when (lastMs > 0 && i == cmds.Length - 1) { o.Add(""); }
                }
            }
            foreach (var x in o.Skip(1)) if (x.Contains("command not found")) throw new UserError("The shell on your PS5 is too old for this. Update it in Payloads, send it again, then try once more.");
            return o;
        }

        static string Id(string t) => Title.IsMatch(t ?? "") ? t : throw new UserError("That is not a game this app can start or close.");

        public static async Task<PsInfo> Info(string ip, int port, CancellationToken ct)
        {
            var r = await Run(ip, port, ct, false, "df").ConfigureAwait(false); return new PsInfo { cpu = Temp(r[0], "CPU"), chip = Temp(r[0], "SoC"), mounts = Mounts(r[1]) };
        }

        static int? Temp(string hello, string what) { var m = Regex.Match(hello, what + @" temp:\s+(\d+)"); return m.Success && int.Parse(m.Groups[1].Value) is var t && t > 0 && t < 130 ? t : (int?)null; }

        static readonly Regex Row = new Regex(@"^(.*?)\s+([\d.]+)([BKMGT])\s+([\d.]+)([BKMGT])\s+(-?[\d.]+)([BKMGT])\s+-?\d+%\s+(/.*)$", RegexOptions.CultureInvariant);
        public static List<Mount> Mounts(string df)
        {
            long N(Group n, Group u) => (long)(double.Parse(n.Value, CultureInfo.InvariantCulture) * Math.Pow(1024, "BKMGT".IndexOf(u.Value[0])));
            var o = new List<Mount>();
            foreach (var l in df.Split('\n'))
            {
                var m = Row.Match(l.TrimEnd()); if (!m.Success) continue; var g = m.Groups;
                var x = new Mount { from = g[1].Value.Trim(), size = N(g[2], g[3]), used = N(g[4], g[5]), free = N(g[6], g[7]), path = g[8].Value };
                if (x.free > x.size) x.free = Math.Max(0, x.size - x.used); // a full disk counts below zero, and that wraps around
                o.Add(x);
            }
            return o;
        }

        /// <summary>The storage a path is on, or null when the list does not say.</summary>
        public static Mount Holds(IEnumerable<Mount> l, string path) =>
            l.Where(m => m.path != "/" && (path + "/").StartsWith(m.path.TrimEnd('/') + "/")).OrderByDescending(m => m.path.Length).FirstOrDefault()
            ?? (path.StartsWith("/data/") || path == "/data" ? l.FirstOrDefault(m => m.path == "/user") : null);

        public static async Task Launch(string ip, int port, string title, CancellationToken ct)
        {
            var r = await Run(ip, port, ct, false, "launch " + Id(title)).ConfigureAwait(false);
            if (Regex.IsMatch(r[1], "sce[A-Z]")) throw new UserError("The PS5 did not start the game. Check that it is installed, that a user is signed in, and that its disc or drive is there.");
        }

        static List<int> Pids(string ps, string title) => ps.Split('\n').Where(l => Regex.IsMatch(l, @"\s" + title + @"\s")).Select(l => Regex.Match(l, @"^\s*(\d+)\s")).Where(m => m.Success).Select(m => int.Parse(m.Groups[1].Value)).Where(p => p > 1).ToList();

        /// <summary>Ends a game the hard way. Only processes that carry the game's own ID are touched.</summary>
        public static async Task Close(string ip, int port, string title, CancellationToken ct)
        {
            Id(title); var p = Pids((await Run(ip, port, ct, false, "ps").ConfigureAwait(false))[1], title);
            if (p.Count == 0) throw new UserError("The game is not running any more, or the PS5 hides it. Close it with the controller.");
            await Run(ip, port, ct, false, p.Select(x => "kill -s KILL " + x).ToArray()).ConfigureAwait(false);
            for (int i = 0; i < 6; i++) { await Task.Delay(700, ct).ConfigureAwait(false); if (Pids((await Run(ip, port, ct, false, "ps").ConfigureAwait(false))[1], title).Count == 0) return; }
            throw new UserError("The game did not close. Close it with the controller.");
        }

        public class Proc { public int pid; public string title, name; public double memory; public bool can; }
        static readonly Regex Line = new Regex(@"^\s*(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+\S+\s+[0-9a-fA-F]{4}\s+(\S*)\s+([\d.]+)\s*/\s*[\d.]+\s+(.*)$", RegexOptions.CultureInvariant);

        /// <summary>What runs on the PS5. Only games and payloads may be ended from here, never a part of the system.</summary>
        public static async Task<List<Proc>> Procs(string ip, int port, CancellationToken ct)
        {
            var o = new List<Proc>();
            foreach (var l in (await Run(ip, port, ct, false, "ps").ConfigureAwait(false))[1].Split('\n'))
            {
                var m = Line.Match(l.TrimEnd()); if (!m.Success) continue; var n = m.Groups[4].Value.Trim(); var t = m.Groups[2].Value; var pid = int.Parse(m.Groups[1].Value);
                o.Add(new Proc { pid = pid, title = Title.IsMatch(t) ? t : null, name = n, memory = double.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture), can = pid > 1 && (Title.IsMatch(t) || Regex.IsMatch(n.Split(' ')[0], @"\.elf$", RegexOptions.IgnoreCase)) });
            }
            return o;
        }

        public static async Task End(string ip, int port, int pid, string name, CancellationToken ct)
        {
            // Numbers are used again, so it has to be the very same thing that was on the screen.
            var p = (await Procs(ip, port, ct).ConfigureAwait(false)).FirstOrDefault(x => x.pid == pid && x.name == name); if (p == null) throw new UserError("That is not running any more.");
            if (!p.can) throw new UserError("That belongs to the system, so it is left alone."); await Run(ip, port, ct, false, "kill -s KILL " + pid).ConfigureAwait(false);
        }

        /// <summary>A message on the screen of the PS5. The shell splits at spaces, so they travel as the kind that does not break.</summary>
        public static Task Notify(string ip, int port, string text, CancellationToken ct)
        {
            var t = Regex.Replace(text ?? "", @"[;|&<>\x00-\x1f]+", " ").Trim(); if (t == "") throw new UserError("Type a message first."); if (t.Length > 300) t = t.Substring(0, 300);
            return Run(ip, port, ct, false, "notify " + Regex.Replace(t, @"\s+", "\u00A0"));
        }

        public static async Task Browse(string ip, int port, string url, CancellationToken ct)
        {
            url = (url ?? "").Trim(); if (!url.Contains("://")) url = "https://" + url;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https")) throw new UserError("That is not a web address.");
            if (Regex.IsMatch(u.AbsoluteUri, @"[;|&<>\s]")) throw new UserError("The PS5's shell cannot take an address with & or ; in it. Try a shorter one.");
            var r = await Run(ip, port, ct, false, "browse " + u.AbsoluteUri).ConfigureAwait(false); if (r[1].Contains("sceSystemService")) throw new UserError("The PS5 did not open its browser.");
        }

        public static Task Install(string ip, int port, string url, CancellationToken ct) => Run(ip, port, ct, 90000, "pkg_install " + url);

        /// <summary>The address of this PC as the PS5 sees it.</summary>
        public static async Task<System.Net.IPAddress> MyAddress(string ip, int port, CancellationToken ct)
        {
            using (var c = await Net.Connect(ip, port, 4000, ct, "The shell is not running on the PS5. Start it, then try again.").ConfigureAwait(false)) return ((System.Net.IPEndPoint)c.Client.LocalEndPoint).Address;
        }

        public static Task Rest(string ip, int port, CancellationToken ct) => Run(ip, port, ct, true, "suspend");
    }
}
