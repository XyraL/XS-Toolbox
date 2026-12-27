using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Add-ons: themes, payload lists and menus that other people made. An add-on is one JSON file and holds words, colours, pictures and the
    /// names of GitHub projects. It never holds code. Everything in it is copied over one known field at a time, so what is not known here is left out.
    /// </summary>
    public sealed class Addons
    {
        public const int Most = 6_000_000; const int Pic = 2_000_000;
        readonly string _dir;
        public Addons(string home) { _dir = Path.Combine(home, "addons"); }

        public JArray All()
        {
            var o = new JArray(); if (!Directory.Exists(_dir)) return o;
            foreach (var f in Directory.GetFiles(_dir, "*.json").OrderBy(x => x)) try { var a = Load(f); if (a["id"] + ".json" == Path.GetFileName(f)) o.Add(a); } catch (Exception e) when (e is UserError || e is IOException) { }
            return o;
        }
        public JObject Load(string file) { if (new FileInfo(file).Length > Most) throw new UserError("That file is too big for an add-on."); return Check(File.ReadAllText(file)); }
        public JObject Save(JObject a) { var c = Check(a.ToString(Formatting.None)); Directory.CreateDirectory(_dir); Files.WriteAtomic(At((string)c["id"]), c.ToString(Formatting.None)); return c; }
        public void Drop(string id) => File.Delete(At(id));
        /// <summary>Writes it for other people: without where it came from and whose it is here.</summary>
        public void Out(string id, string to) { var a = Load(At(id)); a.Remove("from"); a.Remove("mine"); foreach (var x in (a["payloads"] ?? new JArray()).Concat(a["menus"] ?? new JArray()).Cast<JObject>()) foreach (var k in new[] { "key", "pattern", "slug", "accentHex" }) x.Remove(k); File.WriteAllText(to, a.ToString(Formatting.Indented), new UTF8Encoding(false)); }
        string At(string id) { if (!Regex.IsMatch(id ?? "", Id)) throw new UserError("That add-on is not here."); return Path.Combine(_dir, id + ".json"); }

        const string Id = @"\A[a-z0-9][a-z0-9-]{1,47}\z", Repo = @"\A[A-Za-z0-9][\w-]{0,38}/[\w.-]{1,100}\z", Hex = @"\A#[0-9a-fA-F]{6}\z";
        static UserError No(string t) => new UserError("This add-on cannot be used. " + t);

        static string Str(JToken o, string k, int max, bool need = false, string where = "It")
        {
            var v = o[k]; if (v != null && v.Type != JTokenType.String && v.Type != JTokenType.Null) throw No($"{where} has a “{k}” that is not text.");
            var s = Files.OneLine((string)v, max); if (s == null && need) throw No($"{where} has no “{k}”."); return s;
        }
        static string Like(JToken o, string k, string pattern, string where, bool need = false) { var s = Str(o, k, 200, need, where); if (s != null && !Regex.IsMatch(s, pattern)) throw No($"{where} has a “{k}” that does not look right: {s}"); return s; }
        static string Image(JToken o, string k, string where)
        {
            var v = o[k]; if (v == null || v.Type == JTokenType.Null) return null; var s = v.Type == JTokenType.String ? (string)v : ""; if (s.Length > Pic * 4 / 3 + 40) throw No($"{where} has a picture over 2 MB.");
            if (!Regex.IsMatch(s, @"\Adata:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}\z")) throw No($"{where} has a “{k}” that is not a PNG, JPG or WebP picture inside the file."); return s;
        }
        static List<JToken> Items(JToken o, string k, int max, string where) { var v = o[k]; if (v == null || v.Type == JTokenType.Null) return new List<JToken>(); if (!(v is JArray l)) throw No($"{where} has “{k}” that is not a list."); if (l.Count > max) throw No($"{where} has more than {max} in “{k}”."); return l.ToList(); }
        static string Text(JToken v, int max, string where) => v.Type == JTokenType.String && Files.OneLine((string)v, max) is string s ? s : throw No($"{where} has an empty line or one that is not text.");
        static JArray Lines(JToken o, string k, string where) => new JArray(Items(o, k, 20, where).Select(x => Text(x, 400, where)));
        static JArray Pairs(JToken o, string k, string where) => new JArray(Items(o, k, 40, where).Select(x => x is JArray p && p.Count == 2 ? new JArray(Text(p[0], 120, where), Text(p[1], 400, where)) : throw No($"{where} has “{k}” that are not pairs of two texts.")));
        static int? Port(JToken o, string k, string where) { var v = o[k]; if (v == null || v.Type == JTokenType.Null) return null; if (v.Type != JTokenType.Integer || (long)v < 1 || (long)v > 65535) throw No($"{where} has a “{k}” that is not a port number."); return (int)v; }

        /// <summary>"name*.elf" as a pattern. Only stars are special, so an add-on can never bring a pattern that takes forever.</summary>
        static string Glob(string s, string where)
        {
            if (s == null) return null; if (!Regex.IsMatch(s, @"\A[\w.+*() -]{1,80}\z") || !Regex.IsMatch(s, @"\.(elf|bin)\z", RegexOptions.IgnoreCase) || s.Count(c => c == '*') > 3) throw No($"{where} has a “match” that does not look right. It is a file name such as tool-*.elf.");
            return "^" + string.Join(".*", s.Split('*').Select(Regex.Escape)) + "$";
        }
        static void Put(JObject o, string k, JToken v) { if (v != null && !(v is JValue x && x.Value == null) && !(v is JArray l && l.Count == 0)) o[k] = v; }

        public static JObject Check(string text)
        {
            JObject a; if (text.Length > Most) throw new UserError("That file is too big for an add-on.");
            try { using (var r = new JsonTextReader(new StringReader(text)) { MaxDepth = 12, DateParseHandling = DateParseHandling.None }) a = JObject.Load(r); } catch (JsonException) { throw new UserError("That is not an add-on. An add-on is a .xyral file."); }
            var kind = a["xyral"]; if (kind?.Type != JTokenType.Integer) throw new UserError("That is not an add-on. An add-on is a .xyral file."); if ((long)kind != 1) throw No("It was made for a newer version of the Toolbox. Update the app first.");
            var o = new JObject { ["xyral"] = 1, ["name"] = Str(a, "name", 60, true), ["by"] = Str(a, "by", 40, true) };
            var id = Str(a, "id", 48) ?? Regex.Replace(((string)o["by"] + "-" + (string)o["name"]).ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-'); if (id.Length > 48) id = id.Substring(0, 48).Trim('-'); if (!Regex.IsMatch(id, Id)) throw No("Its “id” may only have small letters, digits and lines, like my-list."); o["id"] = id;
            Put(o, "version", Str(a, "version", 20)); Put(o, "about", Str(a, "about", 400)); Put(o, "link", Like(a, "link", @"\Ahttps://[\w.-]+(/[\w./?=&%#~+-]*)?\z", "It"));
            Put(o, "from", Like(a, "from", @"\Ahttps://(raw\.githubusercontent\.com|gist\.githubusercontent\.com)/[\w./%~+-]+\z", "It")); if (a["mine"]?.Type == JTokenType.Boolean && (bool)a["mine"]) o["mine"] = true;

            if (a["theme"] is JObject t)
            {
                var n = new JObject { ["a"] = Like(t, "a", Hex, "Its theme", true), ["b"] = Like(t, "b", Hex, "Its theme", true), ["ink"] = Like(t, "ink", Hex, "Its theme") ?? "#0b0c10" };
                Put(n, "pic", Image(t, "pic", "Its theme")); Put(n, "pos", Like(t, "pos", @"\A\d{1,3}% \d{1,3}%\z", "Its theme")); o["theme"] = n;
            }
            var ids = new HashSet<string>(); string Own(JToken x, string w) { var i = Like(x, "id", Id, w, true); if (!ids.Add(i)) throw No($"“{i}” is in it twice."); return "add-" + id + "-" + i; }
            Put(o, "payloads", new JArray(Items(a, "payloads", 100, "It").Select(x =>
            {
                if (!(x is JObject)) throw No("One of its payloads is not filled in."); var w = "The payload " + (Str(x, "name", 60, true, "One of its payloads"));
                // "key" is what this app goes by. "id" and "match" stay as they were written, for when the add-on is shared again.
                var p = new JObject { ["key"] = Own(x, w), ["id"] = (string)x["id"], ["name"] = Str(x, "name", 60, true, w), ["desc"] = Str(x, "desc", 300) ?? "", ["repo"] = Like(x, "repo", Repo, w, true) };
                var m = Str(x, "match", 80, false, w); Put(p, "match", m); Put(p, "pattern", Glob(m, w)); Put(p, "port", Port(x, "port", w)); Put(p, "panel", Port(x, "panel", w)); Put(p, "fw", Like(x, "fw", @"\A\d{1,2}\z", w)); return (JToken)p;
            })));
            Put(o, "menus", new JArray(Items(a, "menus", 30, "It").Select(x =>
            {
                if (!(x is JObject)) throw No("One of its menus is not filled in."); var w = "The menu " + (Str(x, "name", 60, true, "One of its menus"));
                var m = new JObject { ["slug"] = Own(x, w), ["id"] = (string)x["id"] };
                foreach (var (k, max, need) in new[] { ("name", 60, true), ("short", 24, true), ("mode", 30, true), ("tagline", 400, true), ("warning", 500, false), ("after", 400, false), ("legal", 500, false) }) Put(m, k, Str(x, k, max, need, w));
                m["repo"] = "https://github.com/" + Regex.Match(Like(x, "repo", @"\A(https://github\.com/)?[A-Za-z0-9][\w-]{0,38}/[\w.-]{1,100}\z", w, true), @"[^/]+/[^/]+\z").Value;
                m["titleId"] = Like(x, "titleId", @"\A[A-Z]{4}\d{5}\z", w, true); m["firmware"] = Like(x, "firmware", @"\A\d{1,2}\.\d\d\z", w, true); m["gameVersion"] = Like(x, "gameVersion", @"\A\d\d\.\d\d(\d\.\d{3})?\z", w, true); m["when"] = Like(x, "when", @"\A(open|closed|menu)\z", w, true);
                m["page"] = Like(x, "page", @"\Ahttps://[\w.-]+(/[\w./?=&%#~+-]*)?\z", w) ?? m["repo"]; Put(m, "log", Like(x, "log", @"\A/data/(?!.*\.\.)[\w./-]+\.(log|txt)\z", w)); m["steps"] = Lines(x, "steps", w); if (!m["steps"].Any()) throw No(w + " has no “steps”.");
                foreach (var k in new[] { "contents", "problems", "credits" }) Put(m, k, Pairs(x, k, w)); Put(m, "open", Lines(x, "open", w));
                Put(m, "controls", new JArray(Items(x, "controls", 40, w).Select(c => c is JArray p && p.Count == 2 && p[0] is JArray b && b.Count > 0 && b.Count < 6 ? new JArray(new JArray(b.Select(q => Text(q, 40, w))), Text(p[1], 200, w)) : throw No(w + " has “controls” that are not a list of buttons and what they do."))));
                Put(m, "art", Image(x, "art", w)); Put(m, "logo", Image(x, "logo", w)); Put(m, "pos", Like(x, "pos", @"\A\d{1,3}% \d{1,3}%\z", w)); var ac = Like(x, "accent", Hex, w); if (ac != null) { m["accent"] = ac; m["accentHex"] = new JObject { ["a"] = ac }; }
                return (JToken)m;
            })));
            if (o["theme"] == null && o["payloads"] == null && o["menus"] == null) throw No("There is no theme, payload or menu in it."); return o;
        }
    }
}
