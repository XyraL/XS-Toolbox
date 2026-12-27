using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    public class ConsoleInfo
    {
        public string id, ip, name, firmware, titleId, titleName, via;
        public bool standby;
    }

    /// <summary>
    /// Finds a PS5 the way Remote Play does: one small question on UDP port 9302. The console answers
    /// with its name, its system version and the game that is running. It reads, and changes nothing.
    /// </summary>
    public static class Discovery
    {
        public static int Port = int.TryParse(Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_DDP"), out var p) ? p : 9302;
        static readonly byte[] Ask = Encoding.ASCII.GetBytes("SRCH * HTTP/1.1\ndevice-discovery-protocol-version:00030010\n");

        public static ConsoleInfo Parse(string ip, string text)
        {
            var lines = text.Split('\n').Select(l => l.Trim('\r', ' ', '\0')).ToArray();
            if (!lines[0].StartsWith("HTTP/1.1 ")) return null;
            var h = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var l in lines.Skip(1)) { var i = l.IndexOf(':'); if (i > 0) h[l.Substring(0, i).Trim()] = l.Substring(i + 1).Trim(); }
            string G(string k) => h.TryGetValue(k, out var v) && v.Length > 0 ? v : null;
            if (G("host-type") != null && G("host-type") != "PS5") return null;
            var sv = G("system-version"); string fw = null;
            if (sv != null && sv.Length == 8 && sv.All(char.IsDigit)) fw = int.Parse(sv.Substring(0, 2)) + "." + sv.Substring(2, 2);
            return new ConsoleInfo { id = G("host-id"), ip = ip, name = G("host-name"), firmware = fw, titleId = G("running-app-titleid"), titleName = G("running-app-name"), standby = lines[0].Contains(" 620"), via = "ddp" };
        }

        /// <summary>Asks the addresses given and collects the answers until the time is up.</summary>
        public static async Task<List<ConsoleInfo>> Query(IEnumerable<IPAddress> to, int ms, bool firstOnly, CancellationToken ct)
        {
            var found = new Dictionary<string, ConsoleInfo>();
            using (var u = new UdpClient(new IPEndPoint(IPAddress.Any, 0)) { EnableBroadcast = true })
            {
                const int SIO_UDP_CONNRESET = -1744830452; // a closed port must not end the wait for the others
                u.Client.IOControl((IOControlCode)SIO_UDP_CONNRESET, new byte[] { 0 }, null);
                foreach (var a in to) try { await u.SendAsync(Ask, Ask.Length, new IPEndPoint(a, Port)).ConfigureAwait(false); } catch (SocketException) { }
                var end = Task.Delay(ms, ct);
                while (true)
                {
                    var r = u.ReceiveAsync();
                    if (await Task.WhenAny(r, end).ConfigureAwait(false) != r) { _ = r.ContinueWith(x => { var _ = x.Exception; }, TaskScheduler.Default); break; }
                    UdpReceiveResult p; try { p = await r.ConfigureAwait(false); } catch (SocketException) { continue; }
                    var c = Parse(p.RemoteEndPoint.Address.ToString(), Encoding.UTF8.GetString(p.Buffer));
                    if (c != null) { found[c.ip] = c; if (firstOnly) break; }
                }
            }
            return found.Values.ToList();
        }

        static IEnumerable<(IPAddress ip, IPAddress mask)> Adapters() =>
            NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.GetIPProperties().GatewayAddresses.Count > 0)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork).Select(a => (a.Address, a.IPv4Mask));

        /// <summary>Asks the whole network. When nobody answers, looks for the ports a jailbroken PS5 opens.</summary>
        public static async Task<List<ConsoleInfo>> Find(int[] ports, Action<string> say, CancellationToken ct)
        {
            var test = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_SCAN"); // tests look at this address and nowhere else
            var ads = test != null ? new List<(IPAddress ip, IPAddress mask)>() : Adapters().ToList();
            var ask = test != null ? new List<IPAddress> { IPAddress.Parse(test) } : ads.Select(a => Broadcast(a.ip, a.mask)).Concat(new[] { IPAddress.Broadcast }).Distinct().ToList();
            say("Calling out to PS5s on your network");
            var r = await Query(ask, 2200, false, ct).ConfigureAwait(false);
            if (r.Count > 0) return r;
            say("No answer yet. Checking each device, which takes a few seconds");
            var hosts = test != null ? new List<string> { test } : ads.SelectMany(a =>
            {
                var b = a.ip.GetAddressBytes(); return Enumerable.Range(1, 254).Where(i => i != b[3]).Select(i => $"{b[0]}.{b[1]}.{b[2]}.{i}");
            }).Distinct().ToList();
            var bag = new ConcurrentBag<ConsoleInfo>();
            using (var gate = new SemaphoreSlim(64))
                await Task.WhenAll(hosts.Select(async h =>
                {
                    await gate.WaitAsync(ct).ConfigureAwait(false);
                    try { foreach (var p in ports) if (await Net.IsOpen(h, p, 450, ct).ConfigureAwait(false)) { bag.Add(new ConsoleInfo { ip = h, via = "port " + p }); return; } }
                    finally { gate.Release(); }
                })).ConfigureAwait(false);
            return bag.ToList();
        }

        static IPAddress Broadcast(IPAddress ip, IPAddress mask)
        {
            var a = ip.GetAddressBytes(); var m = mask.GetAddressBytes();
            return new IPAddress(a.Select((x, i) => (byte)(x | ~m[i])).ToArray());
        }

        public static async Task<bool> Ping(string ip)
        {
            try { using (var p = new Ping()) return (await p.SendPingAsync(ip, 900).ConfigureAwait(false)).Status == IPStatus.Success; }
            catch { return false; }
        }
    }
}
