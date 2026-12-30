using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    public class Game { public string id, title, version, icon; public bool ps5; }

    /// <summary>The installed games, read from the folder the home screen keeps their pictures and details in.</summary>
    public static class Games
    {
        public static readonly Regex Id = new Regex(@"^[A-Z]{4}\d{5}$");

        public static async Task Read(Ftp ftp, string cache, Action<Game> on, CancellationToken ct)
        {
            Directory.CreateDirectory(cache);
            var dirs = (await ftp.List("/user/appmeta", ct).ConfigureAwait(false)).Where(e => e.dir && Id.IsMatch(e.name) && !e.name.StartsWith("NPXS")).ToList();
            foreach (var d in dirs)
            {
                var g = new Game { id = d.name, title = d.name, ps5 = d.name.StartsWith("PP") };
                try
                {
                    var files = await ftp.List("/user/appmeta/" + d.name, ct).ConfigureAwait(false);
                    var ms = new MemoryStream();
                    if (files.Any(f => f.name == "param.json"))
                    {
                        await ftp.Get("/user/appmeta/" + d.name + "/param.json", ms, null, ct, 2_000_000).ConfigureAwait(false);
                        Param(g, Encoding.UTF8.GetString(ms.ToArray())); g.ps5 = true;
                    }
                    else if (files.Any(f => f.name == "param.sfo"))
                    {
                        await ftp.Get("/user/appmeta/" + d.name + "/param.sfo", ms, null, ct, 2_000_000).ConfigureAwait(false);
                        var s = Sfo(ms.ToArray()); g.ps5 = false;
                        if (s.TryGetValue("TITLE", out var t)) g.title = t;
                        if (s.TryGetValue("APP_VER", out var v)) g.version = v;
                    }
                    var ic = files.FirstOrDefault(f => f.name == "icon0.png");
                    if (ic != null && ic.size > 0 && ic.size < 8_000_000)
                    {
                        var name = $"{d.name}-{ic.size}-{ic.mtime}.png"; var file = Path.Combine(cache, name);
                        if (!File.Exists(file))
                        {
                            using (var o = File.Create(file + ".tmp")) await ftp.Get("/user/appmeta/" + d.name + "/icon0.png", o, null, ct).ConfigureAwait(false);
                            File.Move(file + ".tmp", file);
                        }
                        g.icon = name;
                    }
                }
                catch (FtpError) { }
                on(g);
            }
        }

        /// <summary>The name of one installed game, or null.</summary>
        public static async Task<string> Title(Ftp ftp, string id, CancellationToken ct)
        {
            var g = new Game { id = id }; var dir = "/user/appmeta/" + id; var files = await ftp.List(dir, ct).ConfigureAwait(false); var ms = new MemoryStream();
            var f = files.Select(x => x.name).FirstOrDefault(n => n == "param.json") ?? files.Select(x => x.name).FirstOrDefault(n => n == "param.sfo"); if (f == null) return null;
            await ftp.Get(dir + "/" + f, ms, null, ct, 2_000_000).ConfigureAwait(false);
            if (f == "param.json") Param(g, Encoding.UTF8.GetString(ms.ToArray())); else if (Sfo(ms.ToArray()).TryGetValue("TITLE", out var t)) g.title = t;
            return Files.OneLine(g.title, 120);
        }

        public static void Param(Game g, string json)
        {
            try
            {
                var j = JObject.Parse(json.TrimStart('\uFEFF'));
                g.version = (string)j["contentVersion"] ?? (string)j["masterVersion"];
                if (j["localizedParameters"] is JObject l)
                {
                    var lang = (string)l["defaultLanguage"];
                    g.title = (string)(l["en-US"]?["titleName"] ?? l["en-GB"]?["titleName"] ?? (lang != null ? l[lang]?["titleName"] : null)) ?? g.title;
                }
            }
            catch (JsonException) { }
        }

        public static Dictionary<string, string> Sfo(byte[] b)
        {
            var o = new Dictionary<string, string>();
            if (b.Length < 20 || BitConverter.ToUInt32(b, 0) != 0x46535000) return o;
            int keys = BitConverter.ToInt32(b, 8), data = BitConverter.ToInt32(b, 12), n = BitConverter.ToInt32(b, 16);
            for (int i = 0; i < n && 36 + i * 16 <= b.Length; i++)
            {
                int e = 20 + i * 16, k = keys + BitConverter.ToUInt16(b, e), len = BitConverter.ToInt32(b, e + 4), d = data + BitConverter.ToInt32(b, e + 12);
                if (BitConverter.ToUInt16(b, e + 2) != 0x0204 || k < 0 || k >= b.Length || len < 0 || d < 0 || d > b.Length - len) continue;
                int z = k; while (z < b.Length && b[z] != 0) z++;
                o[Encoding.ASCII.GetString(b, k, z - k)] = Encoding.UTF8.GetString(b, d, len).TrimEnd('\0');
            }
            return o;
        }
    }

    /// <summary>
    /// Copies of game saves on the PC. The PS5 keeps a save in two folders (the sealed images and their
    /// details), and a copy holds both. It stays sealed, so it only fits the same console and user.
    /// </summary>
    public static class Saves
    {
        static readonly string[] Kinds = { "savedata_prospero", "savedata_prospero_meta/user", "savedata", "savedata_meta/user" };
        static readonly Regex User = new Regex("^[0-9a-fA-F]{8}$");

        public static async Task<JArray> List(Ftp ftp, CancellationToken ct)
        {
            var o = new JArray();
            foreach (var u in (await ftp.List("/user/home", ct).ConfigureAwait(false)).Where(e => e.dir && User.IsMatch(e.name)))
            {
                string name = null;
                try { var ms = new MemoryStream(); await ftp.Get($"/user/home/{u.name}/username.dat", ms, null, ct, 4096).ConfigureAwait(false); name = Encoding.UTF8.GetString(ms.ToArray()).Split('\0')[0].Trim(); } catch (FtpError) { }
                foreach (var k in new[] { "savedata_prospero", "savedata" })
                {
                    List<FtpEntry> t; try { t = await ftp.List($"/user/home/{u.name}/{k}", ct).ConfigureAwait(false); } catch (FtpError) { continue; }
                    foreach (var e in t.Where(e => e.dir && Games.Id.IsMatch(e.name)))
                        o.Add(new JObject { ["user"] = u.name, ["userName"] = string.IsNullOrEmpty(name) ? u.name : name, ["title"] = e.name, ["mtime"] = e.mtime });
                }
            }
            return o;
        }

        public static async Task<string> Backup(Ftp ftp, string root, string user, string title, string gameName, bool auto, Action<string, long, long> progress, CancellationToken ct, bool own = false)
        {
            Check(user, title);
            var plan = new List<(string remote, string rel, long size)>();
            foreach (var k in Kinds)
            {
                var from = $"/user/home/{user}/{k}/{title}";
                List<(string rel, FtpEntry e)> w; try { w = await ftp.Walk(from, ct).ConfigureAwait(false); } catch (FtpError) { continue; }
                plan.AddRange(w.Where(x => !x.e.dir).Select(x => (from + "/" + x.rel, k + "/" + x.rel, x.e.size)));
            }
            if (plan.Count == 0) throw new UserError("There is no save for that game and user yet.");
            var dir = Path.Combine(root, title, DateTime.Now.ToString("yyyy-MM-dd HH-mm-ss") + (auto ? " (before restore)" : own ? " (automatic)" : "")); var plain = dir; for (int k = 2; Directory.Exists(dir) || Directory.Exists(dir + ".part"); k++) dir = plain + " " + k; var tmp = dir + ".part";
            Directory.CreateDirectory(tmp);
            try
            {
                long total = plan.Sum(p => p.size), done = 0; var files = new JArray();
                foreach (var p in plan)
                {
                    var file = Path.Combine(new[] { tmp }.Concat(p.rel.Split('/').Select(Files.SafeName)).ToArray());
                    Directory.CreateDirectory(Path.GetDirectoryName(file)); long got;
                    using (var o = File.Create(file)) got = await ftp.Get(p.remote, o, n => progress(p.rel, done + n, total), ct).ConfigureAwait(false);
                    // A save that changes size while it is copied is being written by the game.
                    if (got != p.size) throw new UserError("The save changed while it was being copied. Close the game, then back up again.");
                    done += got; files.Add(new JObject { ["path"] = p.rel, ["size"] = got, ["sha256"] = Files.Sha256(file) });
                }
                File.WriteAllText(Path.Combine(tmp, "backup.json"), new JObject { ["app"] = "XyraL Toolbox", ["format"] = 1, ["title"] = title, ["name"] = gameName, ["user"] = user, ["made"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["auto"] = auto, ["own"] = own, ["files"] = files }.ToString());
                Directory.Move(tmp, dir);
                return dir;
            }
            catch { try { Directory.Delete(tmp, true); } catch (IOException) { } throw; }
        }

        /// <summary>
        /// The copy that is made when a game closes. One that is the same as the last is not kept, and of
        /// these automatic ones only the newest ten per game stay. Copies made by hand, and ones that got a name, are never removed.
        /// </summary>
        public static async Task<string> Automatic(Ftp ftp, string root, string user, string title, string name, Action<string, long, long> progress, CancellationToken ct)
        {
            JObject Info(string d) => JObject.Parse(File.ReadAllText(Path.Combine(d, "backup.json")));
            string Print(string d) => string.Join("\n", Info(d)["files"].Select(f => (string)f["path"] + (string)f["sha256"]).OrderBy(x => x, StringComparer.Ordinal));
            List<string> Old() => Backups(root).Where(b => (string)b["title"] == title && (string)b["user"] == user).Select(b => (string)b["dir"]).ToList();
            var before = Old().FirstOrDefault(); var dir = await Backup(ftp, root, user, title, name, false, progress, ct, true).ConfigureAwait(false);
            if (before != null && Print(before) == Print(dir)) { Directory.Delete(dir, true); return null; }
            foreach (var d in Old().Where(d => { var i = Info(d); return (bool?)i["own"] == true && (string)i["label"] == null; }).Skip(10)) try { Directory.Delete(d, true); } catch (IOException) { }
            return dir;
        }

        public static JArray Backups(string root)
        {
            var o = new JArray();
            if (!Directory.Exists(root)) return o;
            foreach (var t in Directory.GetDirectories(root)) foreach (var d in Directory.GetDirectories(t))
                try
                {
                    var j = JObject.Parse(File.ReadAllText(Path.Combine(d, "backup.json")));
                    o.Add(new JObject { ["dir"] = d, ["title"] = j["title"], ["name"] = j["name"], ["user"] = j["user"], ["made"] = j["made"], ["auto"] = j["auto"], ["own"] = j["own"], ["label"] = j["label"], ["size"] = j["files"].Sum(f => (long)f["size"]) });
                }
                catch (Exception e) when (e is IOException || e is JsonException || e is NullReferenceException || e is ArgumentNullException) { }
            return new JArray(o.OrderByDescending(x => (long)x["made"]));
        }

        static string Mine(string root, string dir)
        {
            dir = Path.GetFullPath(dir);
            return dir.StartsWith(Path.GetFullPath(root).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase) ? dir : throw new UserError("That copy is not in the backup folder.");
        }

        /// <summary>Gives a copy a name, or takes it away again when it is empty.</summary>
        public static void Name(string root, string dir, string name)
        {
            var f = Path.Combine(Mine(root, dir), "backup.json"); var j = JObject.Parse(File.ReadAllText(f)); name = Files.OneLine(name, 80);
            if (name == null) j.Remove("label"); else j["label"] = name; Files.WriteAtomic(f, j.ToString());
        }

        /// <summary>A save file that the PS5's own list has a line for. The PS5's backups of them are not on it.</summary>
        static bool Listed(string rel) => Regex.IsMatch(rel, "^savedata(_prospero)?/sdimg_(?!sce_bu_)");

        /// <summary>
        /// Puts a copy back. The save on the PS5 is copied first, and only then replaced. The PS5 has a list of its
        /// save files that this does not touch, so no file is deleted, and none that the list does not know is added.
        /// </summary>
        /// <returns>How many save files stayed that are not in the copy.</returns>
        public static async Task<int> Restore(Ftp ftp, string root, string dir, Action<string, long, long> progress, CancellationToken ct)
        {
            dir = Mine(root, dir);
            var j = JObject.Parse(File.ReadAllText(Path.Combine(dir, "backup.json")));
            string user = (string)j["user"], title = (string)j["title"]; Check(user, title);
            var files = j["files"].Select(f => (rel: (string)f["path"], size: (long)f["size"], sha: (string)f["sha256"])).ToList();
            // Everything is checked before the PS5 is touched.
            foreach (var f in files)
            {
                PsPath.Clean("/" + f.rel);
                if (!Kinds.Any(k => f.rel.StartsWith(k + "/"))) throw new UserError("That copy holds files that do not belong to a save, so it was not used.");
                var p = Local(dir, f.rel);
                if (!File.Exists(p) || new FileInfo(p).Length != f.size || Files.Sha256(p) != f.sha) throw new UserError("That copy is damaged, so nothing was changed on the PS5.");
            }
            foreach (var k in Kinds.Where(k => files.Any(f => f.rel.StartsWith(k + "/"))))
                if (!await ftp.DirExists($"/user/home/{user}/{k}/{title}", ct).ConfigureAwait(false))
                    throw new UserError("The PS5 has no save for this game and user right now. Start the game, let it save once, close it, then try again.");
            var now = new HashSet<string>();
            foreach (var k in Kinds.Where(k => !k.Contains("_meta") && files.Any(f => f.rel.StartsWith(k + "/"))))
                foreach (var x in await ftp.Walk($"/user/home/{user}/{k}/{title}", ct).ConfigureAwait(false)) if (!x.e.dir && Listed(k + "/" + x.rel)) now.Add(k + "/" + x.rel);
            var lack = files.Select(f => f.rel).Where(r => Listed(r) && !now.Contains(r)).ToList();
            if (lack.Count > 0) throw new UserError($"This copy has {lack.Count} save file{(lack.Count == 1 ? "" : "s")} that the PS5 does not have now ({string.Join(", ", lack.Take(3).Select(r => r.Substring(r.IndexOf("/sdimg_") + 7)))}{(lack.Count > 3 ? ", …" : "")}). Save in the same places in the game first, then try again. Nothing was changed.");
            now.ExceptWith(files.Select(f => f.rel));
            await Backup(ftp, root, user, title, (string)j["name"], true, (a, b, c) => progress("Copying the save that is there now", b, c), ct).ConfigureAwait(false);
            long total = files.Sum(f => f.size), done = 0;
            string Remote(string rel) { var k = Kinds.First(x => rel.StartsWith(x + "/")); return $"/user/home/{user}/{k}/{title}/{rel.Substring(k.Length + 1)}"; }
            try
            {
                foreach (var f in files)
                {
                    if (f.rel.Count(c => c == '/') > 1) await ftp.MakeDirs(PsPath.Parent(Remote(f.rel)), CancellationToken.None).ConfigureAwait(false);
                    using (var s = File.OpenRead(Local(dir, f.rel))) await ftp.Put(Remote(f.rel), s, n => progress(f.rel, done + n, total), CancellationToken.None).ConfigureAwait(false);
                    done += f.size;
                }
            }
            catch (UserError e) { throw new UserError(e.Message + " The save on the PS5 may be half replaced. The one from before is in your copies, marked \"before restore\": put that one back."); }
            return now.Count;
        }

        static string Local(string dir, string rel) => Path.Combine(new[] { dir }.Concat(rel.Split('/').Select(Files.SafeName)).ToArray());
        static void Check(string user, string title) { if (!User.IsMatch(user ?? "") || !Games.Id.IsMatch(title ?? "")) throw new UserError("That is not a save this app knows."); }
    }
}
