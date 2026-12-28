using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// What members shared on xyralscripts.dev and XyraL approved. Names and texts are other people's, so every field is
    /// checked and cut here, and a download has to be the very file that was approved.
    /// </summary>
    public class Community
    {
        public const string Site = "https://xyralscripts.dev";
        const long Most = 2_000_000_000; const int MostPicture = 1_200_000;
        static readonly string[] Kinds = { "menu", "homebrew", "payload", "cheats", "theme", "tool", "other" }; // FiveM scripts are for a game server, so they stay on the website
        static readonly Regex Picture = new Regex(@"^/api/community/image/([0-9a-f]{24})$"), Repo = new Regex(@"^[A-Za-z0-9-]{1,39}/[\w.-]{1,100}$"), Fw = new Regex(@"^\d{1,2}\.\d{2}$"), Print = new Regex("^[0-9a-f]{64}$");
        readonly Web _web; readonly string _pics; readonly ConcurrentDictionary<string, Task<bool>> _busy = new ConcurrentDictionary<string, Task<bool>>();
        public Community(Web web, string pics) { _web = web; _pics = pics; }

        static string Cut(string s, int max) => s.Length <= max ? s : s.Substring(0, char.IsHighSurrogate(s[max - 1]) ? max - 1 : max);
        // Like Files.OneLine, but the small pictures people put in names stay.
        static string Line(JToken t, int max) => Cut(Regex.Replace((t as JValue)?.Value?.ToString() ?? "", @"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+", " ").Trim(), max);
        static string Text(JToken t, int max) => Cut(Regex.Replace((t as JValue)?.Value?.ToString() ?? "", @"[\p{Cc}\p{Cf}-[\n]]", "").Trim(), max);
        static long Num(JToken t) => t is JValue v && (v.Type == JTokenType.Integer || v.Type == JTokenType.Float) ? (long)Math.Max(0, Math.Min(9e15, v.Value<double>())) : 0;
        static bool Yes(JToken t) => t is JValue v && v.Type == JTokenType.Boolean && (bool)v;
        static JArray List(JToken t) => t as JArray ?? new JArray();
        static string Pic(JToken t) { var m = Picture.Match(Line(t, 80)); return m.Success ? m.Groups[1].Value : null; }
        static string Firmware(JToken t) { var s = Line(t, 6); return Fw.IsMatch(s) ? s : null; }

        static JObject Card(JToken x)
        {
            if (!(x is JObject o)) return null; var id = Num(o["id"]); var name = Line(o["name"], 60); var kind = Line(o["kind"], 20);
            if (id < 1 || id > int.MaxValue || name == "" || !Kinds.Contains(kind)) return null;
            return new JObject
            {
                ["id"] = id, ["name"] = name, ["kind"] = kind, ["summary"] = Line(o["summary"], 160), ["game"] = Line(o["game"], 60), ["gameVersion"] = Line(o["gameVersion"], 30), ["fwFrom"] = Firmware(o["fwFrom"]), ["fwTo"] = Firmware(o["fwTo"]),
                ["tag"] = Line(o["tag"], 60), ["cover"] = Pic(o["cover"]), ["focus"] = Math.Min(100, o["focus"] == null ? 50 : Num(o["focus"])), ["by"] = Line((o["by"] as JObject)?["name"], 60),
                ["likes"] = Num(o["likes"]), ["works"] = Num(o["works"]), ["fails"] = Num(o["fails"]), ["downloads"] = Num(o["downloads"]), ["checked"] = Yes(o["checked"]), ["at"] = Num(o["updatedAt"]) * 1000
            };
        }

        /// <summary>Everything that can be used here, newest first, and the pick of the week.</summary>
        public async Task<JObject> All(bool force, CancellationToken ct)
        {
            var o = await _web.Json("community", Site + "/api/community", TimeSpan.FromMinutes(20), force, ct).ConfigureAwait(false) as JObject;
            if (o == null) throw new UserError("The community page did not answer. Try again later.");
            return new JObject { ["items"] = new JArray(List(o["items"]).Take(400).Select(Card).Where(x => x != null)), ["pick"] = Num(o["pick"]) };
        }

        /// <summary>One upload with its texts and its file.</summary>
        public async Task<JObject> One(long id, bool force, CancellationToken ct)
        {
            var o = await _web.Json("community-" + id, Site + "/api/community/item?id=" + id, TimeSpan.FromMinutes(3), force, ct).ConfigureAwait(false) as JObject;
            var x = o?["item"] as JObject; var c = Card(x); var f = x?["file"] as JObject; var file = Line(f?["name"], 120); var repo = Line(x?["repo"], 140);
            if (c == null || (long)c["id"] != id || file == "" || !Repo.IsMatch(repo)) throw new UserError("This upload is not on the community page any more.");
            var sha = Line(f["sha256"], 64);
            c["about"] = Text(x["about"], 4000); c["notes"] = Text(x["notes"], 1500); c["steps"] = new JArray(List(x["steps"]).Take(10).Select(s => Line(s, 200)).Where(s => s != ""));
            c["images"] = new JArray(List(x["images"]).Take(5).Select(Pic).Where(p => p != null)); c["credit"] = Yes(x["mine"]) ? "" : Line(x["credit"], 80); c["repo"] = repo; c["license"] = Line(x["license"], 40);
            c["file"] = file; c["type"] = Path.GetExtension(Files.SafeName(file)).TrimStart('.').ToLowerInvariant(); c["size"] = Num(f["size"]); c["sha256"] = Print.IsMatch(sha) ? sha : null;
            var flag = Line(x["flag"], 20); c["flag"] = flag == "" ? null : flag == "gone" ? "gone" : "changed";
            c["on"] = new JArray(List(o["worksOn"]).OfType<JObject>().Where(w => Firmware(w["firmware"]) != null).Take(12).Select(w => new JObject { ["fw"] = Firmware(w["firmware"]), ["yes"] = Num(w["yes"]), ["no"] = Num(w["no"]) }));
            return c;
        }

        /// <summary>Puts a picture in the cache. The window gets it from there, because it has no way to the internet itself.</summary>
        public Task<bool> Picked(string id, CancellationToken ct)
        {
            if (!Regex.IsMatch(id ?? "", "^[0-9a-f]{24}$")) throw new UserError("That is not a picture.");
            return File.Exists(Path.Combine(_pics, id + ".pic")) ? Task.FromResult(true) : _busy.GetOrAdd(id, _ => Load(id));
        }

        async Task<bool> Load(string id)
        {
            try
            {
                var b = await _web.Bytes(Site + "/api/community/image/" + id, MostPicture, CancellationToken.None).ConfigureAwait(false);
                if (b == null || TypeOf(b) == null) return false; Directory.CreateDirectory(_pics); var file = Path.Combine(_pics, id + ".pic"); File.WriteAllBytes(file + ".tmp", b); if (!File.Exists(file)) File.Move(file + ".tmp", file); return true;
            }
            catch (IOException) { return false; }
            finally { _busy.TryRemove(id, out _); }
        }

        /// <summary>What a picture really is, whatever it is called. Null when it is not one.</summary>
        public static string TypeOf(byte[] b)
        {
            bool At(int i, string s) => b.Length >= i + s.Length && s.Select((c, k) => b[i + k] == c).All(v => v);
            return At(1, "PNG\r\n") && b[0] == 0x89 ? "image/png" : b.Length > 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff ? "image/jpeg" : At(0, "RIFF") && At(8, "WEBP") ? "image/webp" : null;
        }

        /// <summary>Downloads the approved file. The website says first whether GitHub still has that same one, and then its size and fingerprint have to match too.</summary>
        public async Task<(JObject item, string sha)> Get(long id, Func<JObject, string> where, Action<string, long, long> progress, CancellationToken ct)
        {
            var c = await One(id, true, ct).ConfigureAwait(false); var name = (string)c["name"]; var size = (long)c["size"]; if (size > Most) throw new UserError($"{name} is too big for this app. Get it from its web page.");
            var to = await _web.Ask(Site + "/api/community/get?id=" + id, ct).ConfigureAwait(false); var why = Regex.Match(to ?? "", @"[?&]stopped=(\w+)");
            if (why.Success) throw new UserError(why.Groups[1].Value == "changed" ? $"The file of {name} is not the one that XyraL approved any more, so it was not downloaded." : why.Groups[1].Value == "gone" ? $"The maker took the file of {name} off GitHub." : "GitHub is busy right now. Try again in a few minutes.");
            if (to == null || !to.StartsWith($"https://github.com/{(string)c["repo"]}/releases/download/", StringComparison.OrdinalIgnoreCase) || to.Contains("..")) throw new UserError($"The website did not say where {name} is. Try again later.");
            var file = where(c); var sha = await _web.Download(to, file, (string)c["sha256"], (a, b) => progress(name, a, b), ct, Most).ConfigureAwait(false);
            if (new FileInfo(file).Length != size) { File.Delete(file); throw new UserError($"The file of {name} is not the one that XyraL approved, so it was thrown away."); }
            return (c, sha);
        }
    }
}
