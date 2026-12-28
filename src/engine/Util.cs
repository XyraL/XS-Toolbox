using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    /// <summary>A problem the person can do something about. The message is shown as it is.</summary>
    public class UserError : Exception { public UserError(string m) : base(m) { } }

    /// <summary>The PS5 could not be reached, or went away halfway. Trying again later can help.</summary>
    public class LinkError : UserError { public LinkError(string m) : base(m) { } }

    public static class Net
    {
        /// <summary>Connects within the time given, or throws a UserError.</summary>
        public static async Task<TcpClient> Connect(string host, int port, int ms, CancellationToken ct, string whenRefused = null)
        {
            var c = new TcpClient { NoDelay = true };
            try
            {
                var t = c.ConnectAsync(IPAddress.Parse(host), port);
                var done = await Task.WhenAny(t, Task.Delay(ms, ct)).ConfigureAwait(false);
                if (done != t)
                {
                    _ = t.ContinueWith(x => { var _ = x.Exception; }, TaskScheduler.Default);
                    ct.ThrowIfCancellationRequested();
                    throw new LinkError($"The PS5 at {host} did not answer. Check that it is on, and on the same network as this PC.");
                }
                await t.ConfigureAwait(false);
                return c;
            }
            catch (SocketException)
            {
                c.Dispose();
                throw new LinkError(whenRefused ?? $"Nothing is listening on port {port} of {host}.");
            }
            catch { c.Dispose(); throw; }
        }

        public static async Task<bool> IsOpen(string host, int port, int ms, CancellationToken ct = default)
        {
            try { using (await Connect(host, port, ms, ct).ConfigureAwait(false)) return true; }
            catch (UserError) { return false; }
        }

        /// <summary>Only plain IPv4 addresses are taken, so nothing typed or stored can become a host name lookup.</summary>
        public static string CheckIp(string ip)
        {
            ip = (ip ?? "").Trim();
            if (!Regex.IsMatch(ip, @"^\d{1,3}(\.\d{1,3}){3}$") || ip.Split('.').Any(x => int.Parse(x) > 255))
                throw new UserError("That is not an IP address. It looks like 192.168.1.50, and the PS5 shows it under Settings, Network, Connection Status.");
            var n = ip.Split('.').Select(int.Parse).ToArray();
            // Home networks, this PC, and private tunnels. A typing mistake must not send a payload to a stranger.
            if (!(n[0] == 10 || n[0] == 127 || n[0] == 192 && n[1] == 168 || n[0] == 172 && n[1] >= 16 && n[1] < 32 || n[0] == 169 && n[1] == 254 || n[0] == 100 && n[1] >= 64 && n[1] < 128))
                throw new UserError("That address is on the internet, not on your home network. The PS5 shows its own under Settings, Network, Connection Status.");
            return string.Join(".", n);
        }
    }

    public static class Files
    {
        public static string Sha256(string path)
        {
            using (var s = File.OpenRead(path)) using (var h = SHA256.Create())
                return string.Concat(h.ComputeHash(s).Select(b => b.ToString("x2")));
        }

        public static string Hash(string text) { using (var h = SHA256.Create()) return string.Concat(h.ComputeHash(System.Text.Encoding.UTF8.GetBytes(text)).Select(b => b.ToString("x2"))); }

        /// <summary>Text from somewhere else as one line to show: no line breaks, control signs or signs that turn text around. Null when nothing is left.</summary>
        public static string OneLine(string s, int max) { s = Regex.Replace(s ?? "", @"[\p{C}\p{Zl}\p{Zp}]+", " ").Trim(); if (s.Length > max) s = s.Substring(0, char.IsHighSurrogate(s[max - 1]) ? max - 1 : max).Trim(); return s == "" ? null : s; }

        static readonly HashSet<string> Reserved = new HashSet<string>(
            new[] { "CON", "PRN", "AUX", "NUL" }.Concat(Enumerable.Range(1, 9).SelectMany(i => new[] { "COM" + i, "LPT" + i })), StringComparer.OrdinalIgnoreCase);

        /// <summary>A name from the PS5 or the internet, made safe to use as one Windows file name.</summary>
        public static string SafeName(string name)
        {
            var s = new string((name ?? "").Select(c => c < 32 || "\\/:*?\"<>|".IndexOf(c) >= 0 ? '_' : c).ToArray()).TrimEnd('.', ' ');
            if (s.Length == 0 || s == "." || s == "..") s = "_";
            if (Reserved.Contains(s.Split('.')[0])) s = "_" + s;
            return s.Length > 150 ? s.Substring(0, 110) + s.Substring(s.Length - 40) : s;
        }

        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
        static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr t);

        /// <summary>Marks a file as one from the internet. A drive that cannot keep the mark, like most USB sticks, is left as it is.</summary>
        public static void FromTheWeb(string path, string repo)
        {
            using (var h = CreateFileW(path + ":Zone.Identifier", 0x40000000, 0, IntPtr.Zero, 2, 0x80, IntPtr.Zero))
                if (!h.IsInvalid) using (var s = new FileStream(h, FileAccess.Write)) { var b = Encoding.ASCII.GetBytes("[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://github.com/" + repo + "\r\n"); s.Write(b, 0, b.Length); }
        }

        public static void WriteAtomic(string path, string text)
        {
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, text, new UTF8Encoding(false));
            if (File.Exists(path)) File.Replace(tmp, path, null); else File.Move(tmp, path);
        }
    }

    /// <summary>Paths on the PS5, and which of them this app may change.</summary>
    public static class PsPath
    {
        public static string Clean(string p)
        {
            if (string.IsNullOrEmpty(p) || p[0] != '/') throw new UserError("That is not a full path on the PS5.");
            if (p.Any(c => c < 32)) throw new UserError("That name has characters a file name cannot have.");
            var parts = p.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Any(x => x == "." || x == "..")) throw new UserError("That is not a full path on the PS5.");
            return "/" + string.Join("/", parts);
        }

        public static string Join(string dir, string name) => Clean(dir.TrimEnd('/') + "/" + name);
        public static string Parent(string p) { p = Clean(p); var i = p.LastIndexOf('/'); return i <= 0 ? "/" : p.Substring(0, i); }
        public static string Name(string p) { p = Clean(p); return p.Substring(p.LastIndexOf('/') + 1); }

        static readonly Regex Open = new Regex(@"^/(data|mnt/(usb|ext)\d+)/.+", RegexOptions.CultureInvariant);

        /// <summary>
        /// Changes are kept to /data and to USB and extended storage. Everything else holds the
        /// system, the games and the saves, where one wrong delete can cost a reinstall.
        /// </summary>
        public static string Writable(string p, bool unlocked)
        {
            p = Clean(p);
            if (Open.IsMatch(p)) return p;
            if (unlocked && p.Count(c => c == '/') >= 2) return p;
            throw new UserError(p.Count(c => c == '/') < 2 || Regex.IsMatch(p, @"^/mnt/[^/]+$")
                ? "The top folders of the PS5 cannot be changed."
                : "This part of the PS5 is protected, because changing it can break the system or your games. You can turn the protection off in Settings.");
        }
    }

    /// <summary>What kind of file a payload is, read from its first bytes.</summary>
    public static class Payload
    {
        public static object Inspect(string path)
        {
            var f = new FileInfo(path);
            if (!f.Exists) throw new UserError("That file is not there any more.");
            var b = new byte[64]; int n;
            using (var s = f.Open(FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) n = s.Read(b, 0, 64);
            string kind = "unknown", note = null; bool ok = false;
            uint m = n >= 4 ? BitConverter.ToUInt32(b, 0) : 0;
            if (m == 0x464C457F)
            {
                kind = "ELF"; ok = n >= 20 && b[4] == 2 && BitConverter.ToUInt16(b, 18) == 0x3E;
                if (!ok) note = "This is a program for another kind of processor, so a PS5 cannot run it.";
            }
            else if (m == 0xEEF51454) { kind = "PS5 SELF"; ok = true; }
            else if (m == 0x1D3D154F) { kind = "PS4 SELF"; ok = true; }
            else if (n >= 2 && b[0] == 'P' && b[1] == 'K') { kind = "zip"; note = "This is a zip file. Unpack it first, then send the .elf inside."; }
            else if (m == 0x544E437F) { kind = "pkg"; note = "This is a .pkg, which gets installed and not sent. Use Install a .pkg in the Games tab."; }
            else note = "This does not look like a PS5 payload. The ELF loader will most likely refuse it.";
            return new { path, name = f.Name, size = f.Length, kind, ok, note, sha256 = f.Length < 400_000_000 ? Files.Sha256(path) : null };
        }
    }
}
