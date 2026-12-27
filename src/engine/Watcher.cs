using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Watches files and folders on this PC, and says which files are new once they are completely written.
    /// It only looks. What happens with them is decided elsewhere.
    /// </summary>
    public sealed class Watcher : IDisposable
    {
        /// <summary>Half-written, hidden and build files that programs leave next to the real ones.</summary>
        static readonly Regex Skip = new Regex(@"(^|[\\/])(\.[^\\/]*|node_modules|~\$[^\\/]*)([\\/]|$)|(\.(tmp|part|crdownload|swp|crswap|lock)|~)$", RegexOptions.IgnoreCase);
        readonly Action<string, List<string>, string> _say; readonly Dictionary<string, One> _on = new Dictionary<string, One>();
        public Watcher(Action<string, List<string>, string> say) { _say = say; }

        /// <summary>Watches exactly these from now on. Returns the ones that can't be watched, with the reason.</summary>
        public Dictionary<string, string> Set(IEnumerable<(string id, string path)> want)
        {
            var bad = new Dictionary<string, string>(); var l = want.ToList();
            lock (_on)
            {
                foreach (var gone in _on.Where(o => !l.Any(w => w.id == o.Key && w.path == o.Value.Path) || !o.Value.Fine).Select(o => o.Key).ToList()) { _on[gone].Dispose(); _on.Remove(gone); }
                foreach (var (id, path) in l.Where(w => !_on.ContainsKey(w.id)))
                    try { _on[id] = new One(path, (files, why) => _say(id, files, why)); }
                    catch (Exception e) when (e is ArgumentException || e is IOException || e is UnauthorizedAccessException) { bad[id] = Directory.Exists(path) || File.Exists(path) ? e.Message : "It is not on this PC any more."; }
            }
            return bad;
        }
        public void Dispose() { lock (_on) { foreach (var o in _on.Values) o.Dispose(); _on.Clear(); } }

        sealed class One : IDisposable
        {
            readonly FileSystemWatcher _w; readonly Timer _t; readonly ConcurrentDictionary<string, bool> _new = new ConcurrentDictionary<string, bool>(StringComparer.OrdinalIgnoreCase); readonly Dictionary<string, (long, long)> _had = new Dictionary<string, (long, long)>(StringComparer.OrdinalIgnoreCase); readonly string _root; readonly Action<List<string>, string> _say; int _tries; volatile bool _gone;
            public readonly string Path; public bool Fine = true;
            public One(string path, Action<List<string>, string> say)
            {
                Path = path; _say = say; var file = File.Exists(path); if (!file && !Directory.Exists(path)) throw new ArgumentException("missing");
                _root = file ? System.IO.Path.GetDirectoryName(path) : path.TrimEnd('\\'); if (_root.EndsWith(":")) throw new ArgumentException("Pick a folder, not a whole drive.");
                // What is there already is known, so that only real changes count.
                foreach (var f in file ? new[] { path } : Directory.GetFiles(_root, "*", SearchOption.AllDirectories)) if (!Skip.IsMatch(Rel(f))) _had[f] = Mark(f);
                _t = new Timer(_ => Look(), null, Timeout.Infinite, Timeout.Infinite);
                _w = new FileSystemWatcher(_root) { IncludeSubdirectories = !file, InternalBufferSize = 65536, NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.DirectoryName }; if (file) _w.Filter = System.IO.Path.GetFileName(path);
                FileSystemEventHandler h = (s, e) => Add(e.FullPath, file); _w.Changed += h; _w.Created += h; _w.Renamed += (s, e) => Add(e.FullPath, file);
                _w.Error += (s, e) => { if (_gone) return; if (e.GetException() is InternalBufferOverflowException) { foreach (var f in All(_root)) Add(f, false); } else { Fine = false; _say(null, "The folder can’t be watched any more: " + e.GetException().Message); } };
                _w.EnableRaisingEvents = true;
            }
            static (long, long) Mark(string f) { var i = new FileInfo(f); return i.Exists ? (i.Length, i.LastWriteTimeUtc.Ticks) : (-1, 0); }
            static string[] All(string d) { try { return Directory.GetFiles(d, "*", SearchOption.AllDirectories); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { return new string[0]; } }
            string Rel(string f) => f.Substring(_root.Length).TrimStart('\\');
            void Add(string f, bool single)
            {
                if (_gone || single && !f.Equals(Path, StringComparison.OrdinalIgnoreCase) || Skip.IsMatch(Rel(f))) return;
                if (Directory.Exists(f)) { foreach (var x in All(f)) if (!Skip.IsMatch(Rel(x))) _new[x] = true; } else _new[f] = true; _tries = 0; _t.Change(700, Timeout.Infinite);
            }
            /// <summary>Runs once it has been quiet for a moment. A file that is still being written waits for the next look.</summary>
            void Look()
            {
                if (_gone) return; var l = new List<string>(); var wait = false;
                foreach (var f in _new.Keys.ToList())
                {
                    var m = Mark(f); if (m.Item1 < 0) { _new.TryRemove(f, out _); lock (_had) _had.Remove(f); continue; }
                    try { using (new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) { } } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { if (_tries < 60) { wait = true; continue; } }
                    _new.TryRemove(f, out _); lock (_had) { if (_had.TryGetValue(f, out var was) && was.Equals(m)) continue; _had[f] = m; } l.Add(Rel(f));
                }
                if (l.Count > 0) { l.Sort(StringComparer.OrdinalIgnoreCase); _say(l, null); } if (wait && !_gone) { _tries++; try { _t.Change(700, Timeout.Infinite); } catch (ObjectDisposedException) { } }
            }
            public void Dispose() { _gone = true; _w?.Dispose(); _t?.Dispose(); }
        }
    }
}
