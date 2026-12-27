using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Which game runs. A PS5 does not have to name it when it is asked over the network, so this looks at the list of processes through the
    /// shell, or else at the folders of running games through the file server. It only reads.
    /// </summary>
    public sealed class Running : IDisposable
    {
        static readonly bool Test = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_SCAN") != null;
        static readonly TimeSpan Every = TimeSpan.FromSeconds(Test ? 0 : 12), Keep = TimeSpan.FromSeconds(Test ? 5 : 60);
        static readonly Regex Folder = new Regex(@"^(?!NPXS)([A-Z]{4}\d{5})(?:-app0|_\d{3})$", RegexOptions.CultureInvariant);
        readonly object _lock = new object(); readonly Dictionary<string, string> _names = new Dictionary<string, string>();
        string _at, _id; bool _sees; DateTime _asked, _good; Task _look; Ftp _ftp;

        /// <summary>The ID and name of the game, and whether anything could be seen at all.</summary>
        public async Task<(string id, string name, bool sees)> Now(string ip, int shell, int ftp, bool ftpOn, CancellationToken ct)
        {
            Task look;
            lock (_lock)
            {
                var at = $"{ip}:{shell}:{ftp}"; if (at != _at) { _at = at; _id = null; _sees = false; _asked = _good = DateTime.MinValue; _ftp?.Dispose(); _ftp = new Ftp(ip, ftp); _look = null; }
                if (_look == null || _look.IsCompleted && DateTime.UtcNow - _asked >= Every) { _asked = DateTime.UtcNow; _look = Look(at, ip, shell, _ftp, ftpOn); }
                look = _look;
            }
            await Task.WhenAny(look, Task.Delay(1500, ct)).ConfigureAwait(false); // a slow answer counts the next time
            lock (_lock) return (_id, _id != null && _names.TryGetValue(_id, out var n) ? n : null, _sees);
        }

        /// <summary>Looks right now and waits for the answer, for when something depends on it.</summary>
        public async Task<string> Fresh(string ip, int shell, int ftp, CancellationToken ct)
        {
            await Now(ip, shell, ftp, true, ct).ConfigureAwait(false); Task old; lock (_lock) old = _look; await old.ConfigureAwait(false);
            Task look; lock (_lock) { _asked = DateTime.UtcNow; look = _look = Look(_at, ip, shell, _ftp, true); } await look.ConfigureAwait(false); lock (_lock) return _id;
        }

        async Task Look(string at, string ip, int shell, Ftp ftp, bool ftpOn)
        {
            using (var end = new CancellationTokenSource(TimeSpan.FromSeconds(20)))
            {
                var ct = end.Token; string id = null; bool ok = false;
                try
                {
                    if (await Net.IsOpen(ip, shell, 900, ct).ConfigureAwait(false))
                    {
                        var l = await PsShell.Procs(ip, shell, ct).ConfigureAwait(false); ok = l.Count > 0;
                        id = l.Where(p => p.title != null).OrderByDescending(p => p.memory).FirstOrDefault()?.title;
                    }
                }
                catch (Exception e) when (Usual(e)) { }
                if (!ok && ftpOn)
                    foreach (var dir in new[] { "/mnt/sandbox/pfsmnt", "/mnt/sandbox" })
                        try
                        {
                            var l = (await ftp.List(dir, ct).ConfigureAwait(false)).Select(e => (m: Folder.Match(e.name), e.mtime)).Where(x => x.m.Success).Select(x => (id: x.m.Groups[1].Value, x.mtime)).ToList(); ok = true;
                            string was; lock (_lock) was = _id; if (l.Count == 0) continue; id = l.Any(x => x.id == was) ? was : l.OrderByDescending(x => x.mtime).First().id; break;
                        }
                        catch (Exception e) when (Usual(e)) { }
                string name = null; bool known; lock (_lock) known = id == null || _names.ContainsKey(id);
                if (!known && ftpOn) try { name = await Games.Title(ftp, id, ct).ConfigureAwait(false); } catch (Exception e) when (Usual(e)) { }
                lock (_lock)
                {
                    if (at != _at) return; if (name != null) _names[id] = name;
                    if (ok) { _id = id; _sees = true; _good = DateTime.UtcNow; }
                    else if (DateTime.UtcNow - _good > Keep) { _id = null; _sees = false; } // one bad answer does not close the game
                }
            }
        }

        static bool Usual(Exception e) => e is UserError || e is IOException || e is OperationCanceledException || e is ObjectDisposedException || e is InvalidOperationException || e is System.Net.Sockets.SocketException;
        public void Dispose() { lock (_lock) { _at = null; _ftp?.Dispose(); } }
    }
}
