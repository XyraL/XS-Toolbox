using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    /// <summary>One thing that takes room. "title" is set for games. "size" is -1 when it has too many files to count.</summary>
    public class Used { public string kind, title, name, path, where; public long size; public int files; public bool dir; }

    /// <summary>Adds up what takes the room on the PS5 and its drives. It only looks.</summary>
    public static class Usage
    {
        // Folders that hold many separate things. What is in them is listed one by one.
        static readonly Regex Open = new Regex(@"^(/data|/mnt/(usb|ext)\d+)(/(homebrew|etaHEN|etaHEN/games))?$");

        public static async Task<List<Used>> Read(Ftp f, Func<string, Task<List<(string rel, FtpEntry e)>>> walk, Action<string, long, long> progress, CancellationToken ct)
        {
            var o = new List<Used>(); var todo = new List<Used>();
            async Task<List<FtpEntry>> Ls(string p) { try { return await f.List(p, ct).ConfigureAwait(false); } catch (FtpError) { return new List<FtpEntry>(); } }
            var drives = (await Ls("/mnt").ConfigureAwait(false)).Where(e => e.dir && Regex.IsMatch(e.name, @"^(usb|ext)\d+$")).Select(e => e.name).OrderBy(x => x).ToList();
            string Where(string p) => p.StartsWith("/mnt/ext") ? "Extended storage" : p.StartsWith("/mnt/usb") ? "USB drive" : "Internal storage";

            foreach (var r in new[] { "" }.Concat(drives.Where(d => d.StartsWith("ext")).Select(d => "/mnt/" + d)))
                foreach (var (k, what) in new[] { ("app", "Game"), ("patch", "Update"), ("addcont", "Add-ons") })
                    foreach (var e in (await Ls($"{r}/user/{k}").ConfigureAwait(false)).Where(e => e.dir && Games.Id.IsMatch(e.name)))
                        todo.Add(new Used { kind = what, title = e.name, name = e.name, path = $"{r}/user/{k}/{e.name}", dir = true });
            todo.Add(new Used { kind = "Captures", name = "Screenshots and clips", path = Media.Root.TrimEnd('/'), dir = true });
            foreach (var u in (await Ls("/user/home").ConfigureAwait(false)).Where(e => e.dir && Regex.IsMatch(e.name, "^[0-9a-fA-F]{8}$")))
                foreach (var k in new[] { "savedata_prospero", "savedata" }) todo.Add(new Used { kind = "Saves", name = "Saves", path = $"/user/home/{u.name}/{k}", dir = true });
            async Task Split(string p)
            {
                foreach (var e in await Ls(p).ConfigureAwait(false))
                {
                    var q = p + "/" + e.name; if (e.dir && q.StartsWith("/mnt/ext") && e.name == "user") continue; // its games are counted above
                    if (e.dir && Open.IsMatch(q)) { await Split(q).ConfigureAwait(false); continue; }
                    var id = Regex.Match(e.name, @"(?<![A-Z0-9])[A-Z]{4}\d{5}(?!\d)"); var x = new Used { kind = e.dir ? "Folder" : "File", title = id.Success ? id.Value : null, name = e.name, path = q, dir = e.dir, size = e.dir ? 0 : e.size, files = e.dir ? 0 : 1 };
                    if (e.dir) todo.Add(x); else { x.where = Where(q); o.Add(x); }
                }
            }
            await Split("/data").ConfigureAwait(false); foreach (var d in drives) await Split("/mnt/" + d).ConfigureAwait(false);

            for (int i = 0; i < todo.Count; i++)
            {
                var x = todo[i]; progress(x.path, i, todo.Count); x.where = Where(x.path);
                try { var w = (await walk(x.path).ConfigureAwait(false)).Where(y => !y.e.dir).ToList(); x.size = w.Sum(y => y.e.size); x.files = w.Count; }
                catch (FtpError) { continue; }
                catch (UserError e) when (!(e is LinkError)) { x.size = -1; }
                if (x.size != 0) o.Add(x);
            }
            progress("", todo.Count, todo.Count); return o.Where(x => x.size != 0).OrderByDescending(x => x.size < 0 ? long.MaxValue : x.size).ToList();
        }
    }
}
