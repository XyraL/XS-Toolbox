using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Payload Manager on the PS5, reached through its own web page. It keeps notes and fingerprints next to every
    /// file, so this app never writes into its folder and always asks it instead.
    /// </summary>
    public class PayloadManager : IDisposable
    {
        public const int DefaultPort = 8084; const int Max = 8 << 20;
        readonly HttpClient _h; readonly string _at;
        public PayloadManager(string ip, int port)
        {
            _at = $"http://{ip}:{port}"; _h = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }) { Timeout = Timeout.InfiniteTimeSpan, MaxResponseContentBufferSize = Max };
            _h.DefaultRequestHeaders.Add("X-PLDMGR-Request", "1"); _h.DefaultRequestHeaders.ExpectContinue = false; _h.DefaultRequestHeaders.ConnectionClose = true;
        }
        public void Dispose() => _h.Dispose();

        async Task<(int code, string text)> Ask(HttpMethod how, string path, CancellationToken ct, HttpContent body = null, int ms = 12000)
        {
            using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct)) using (var q = new HttpRequestMessage(how, _at + path) { Content = body })
            {
                t.CancelAfter(ms);
                try { using (var r = await _h.SendAsync(q, t.Token).ConfigureAwait(false)) return ((int)r.StatusCode, await r.Content.ReadAsStringAsync().ConfigureAwait(false)); }
                catch (Exception e) when (e is HttpRequestException || e is OperationCanceledException || e is IOException) { ct.ThrowIfCancellationRequested(); throw new LinkError("Payload Manager on the PS5 does not answer. Check that it is running."); }
            }
        }
        static JObject Parse(string s) { try { return JsonConvert.DeserializeObject<JObject>(s, new JsonSerializerSettings { DateParseHandling = DateParseHandling.None }); } catch (JsonException) { return null; } }
        static string Q(string s) => Uri.EscapeDataString(s);
        static string T(JToken t, int max = 400) { var s = t?.Type == JTokenType.String ? (string)t : null; return s == null || s.Length > max ? null : s; }
        async Task<string> Do(string path, CancellationToken ct, string failed, HttpContent body = null, int ms = 30000)
        {
            var r = await Ask(HttpMethod.Post, path, ct, body, ms).ConfigureAwait(false); if (r.code == 200) return r.text;
            var why = Parse(r.text)?["message"]; throw new UserError(failed + (T(why) is string w ? " It said: " + w : ""));
        }

        /// <summary>What it has and what it starts, or null when it does not run.</summary>
        public async Task<JObject> Read(CancellationToken ct)
        {
            var i = await Ask(HttpMethod.Get, "/api/v1/info", ct).ConfigureAwait(false); var info = i.code == 200 ? Parse(i.text) : null; string v = T(info?["version"], 30);
            if (v == null) { var x = await Ask(HttpMethod.Get, "/version", ct).ConfigureAwait(false); v = Regex.Match(x.text, @"^\s*v?(\d[\w.\-]{0,24})\s*$").Groups[1].Value; if (x.code != 200 || v == "") throw new UserError("Something else answers where Payload Manager should."); }
            var o = new JObject { ["version"] = v, ["api"] = (bool?)info?["enabled"] ?? false };
            var l = Parse((await Ask(HttpMethod.Get, "/list_payloads", ct).ConfigureAwait(false)).text); var c = await Config(ct).ConfigureAwait(false);
            if (!(l?["items"] is JArray items) || c == null) { o["old"] = true; return o; }
            o["items"] = new JArray(items.OfType<JObject>().Where(x => T(x["slot"]) != null).Take(500).Select(x => new JObject
            {
                ["key"] = T(x["slot"]), ["path"] = T(x["path"], 900), ["repo"] = T(x["kind"]) == "repo", ["file"] = T(x["filename"]) ?? T(x["slot"]), ["id"] = T(x["id"]), ["name"] = T(x["name"]), ["version"] = T(x["version"], 60), ["sha"] = T(x["checksum"], 64)?.ToLowerInvariant(), ["from"] = T(x["source_name"])
            }));
            o["usb"] = new JArray((l["usb"] as JArray ?? new JArray()).Select(x => T(x, 900)).Where(x => x != null).Take(200));
            o["list"] = T(c["AUTOLOAD_LIST"], 5000) ?? ""; o["enabled"] = (bool?)c["AUTOLOAD_ENABLED"] ?? false; o["delay"] = (int?)c["AUTOLOAD_DELAY"] ?? 0; return o;
        }
        async Task<JObject> Config(CancellationToken ct) { var r = await Ask(HttpMethod.Get, "/get_config", ct).ConfigureAwait(false); return r.code == 200 ? Parse(r.text) : null; }

        /// <summary>Which of its own downloads it could renew. It may have to reach the internet for this, so it takes its time.</summary>
        public async Task<JArray> Newer(IEnumerable<string> ids, CancellationToken ct)
        {
            var o = new JArray();
            foreach (var id in ids.Where(x => Regex.IsMatch(x ?? "", @"^[\w.\-]{1,120}$")).Distinct().Take(100))
            {
                var r = await Ask(HttpMethod.Get, "/api/v1/status?id=" + Q(id), ct, null, 45000).ConfigureAwait(false); if (r.code != 200) continue;
                foreach (var s in (Parse(r.text)?["slots"] as JArray ?? new JArray()).OfType<JObject>()) o.Add(new JObject { ["key"] = T(s["slot"]), ["latest"] = T(s["latest_version"], 60), ["update"] = ((bool?)s["update_available"] ?? false) && ((bool?)s["updatable"] ?? false), ["unsure"] = (bool?)s["stale"] ?? false });
            }
            return o;
        }

        static string Key(string k) => Regex.IsMatch(k ?? "", @"^(repo|local)/[\w.@+\-]{1,120}$") && !k.Contains("..") ? k : throw new UserError("Payload Manager does not know that payload.");
        public async Task<string> Update(string key, CancellationToken ct)
        {
            var r = Parse(await Do("/api/v1/update?slot=" + Q(Key(key)), ct, "Payload Manager could not update it.", null, 180000).ConfigureAwait(false));
            if (!((bool?)r?["updated"] ?? false)) throw new UserError("Payload Manager found nothing newer in its own list yet. Try again later."); return T(r["version"], 60);
        }
        public Task Delete(string key, CancellationToken ct) => Do("/manage:delete?slot=" + Q(Key(key)), ct, "Payload Manager could not remove it.");
        public Task Start(string key, CancellationToken ct) => Do("/loadpayload:" + Q(Key(key)), ct, "Payload Manager could not start it.", null, 60000);

        /// <summary>Gives it a file. An old one is only replaced when it is the very one that was meant.</summary>
        public async Task Give(string name, byte[] data, string replace, CancellationToken ct)
        {
            Folders.GoodName(name); var c = Parse((await Ask(HttpMethod.Get, "/manage:check?filename=" + Q(name), ct).ConfigureAwait(false)).text); var there = T((c?["existing"] as JObject)?["slot"]);
            if (replace == null && there != null) throw new UserError($"Payload Manager already has a {name}. Update that one instead.");
            if (replace != null && there != Key(replace)) throw new UserError("Payload Manager keeps this one under another name. Update it on its own page.");
            await Do($"/manage:upload?filename={Q(name)}&mode={(replace == null ? "new" : "replace")}", ct, "Payload Manager did not take the file. There may be no room, or it has one with the same name.", new ByteArrayContent(data), 180000).ConfigureAwait(false);
        }

        /// <summary>Saves the start-up list, and reads it back.</summary>
        public async Task<string> Save(string before, string list, bool enabled, int delay, CancellationToken ct)
        {
            var l = list.Split(',').Select(x => x.Trim()).Where(x => x != "").ToList();
            if (l.Any(x => x.Length > 500 || x.Any(ch => ch < 32) || x[0] == '!' && !Regex.IsMatch(x, @"^!\d{1,7}$")) || Encoding.UTF8.GetByteCount(list) > 4000) throw new UserError("Payload Manager cannot keep a list like that. Take something out of it.");
            var now = await Config(ct).ConfigureAwait(false) ?? throw new UserError("Payload Manager did not show its list. Try again."); var was = T(now["AUTOLOAD_LIST"], 5000) ?? "";
            if (was != before) throw new UserError("The list on the PS5 changed in the meantime. Read it again before you save."); list = string.Join(",", l);
            await Do("/set_config", ct, "Payload Manager did not save the list.", new StringContent(new JObject { ["AUTOLOAD_LIST"] = list, ["AUTOLOAD_ENABLED"] = enabled, ["AUTOLOAD_DELAY"] = Math.Max(0, Math.Min(3600, delay)) }.ToString(Formatting.None), new UTF8Encoding(false), "application/json")).ConfigureAwait(false);
            now = await Config(ct).ConfigureAwait(false); if (T(now?["AUTOLOAD_LIST"], 5000) != list || (bool?)now["AUTOLOAD_ENABLED"] != enabled) throw new UserError("Payload Manager did not keep the list as it was sent. Open its page and check it."); return was;
        }

        public async Task<JArray> Running(CancellationToken ct) => new JArray((Parse((await Ask(HttpMethod.Get, "/processes_list", ct).ConfigureAwait(false)).text)?["processes"] as JArray ?? new JArray()).OfType<JObject>().Where(p => ((bool?)p["is_daemon"] ?? false) && T(p["name"], 60) != null).Select(p => new JObject { ["pid"] = (int?)p["pid"] ?? 0, ["name"] = T(p["name"], 60), ["memory"] = (double?)p["memory"] ?? 0 }));
        public async Task End(int pid, string name, CancellationToken ct)
        {
            // Numbers are used again, so it has to be the very same thing that was on the screen.
            if (!(await Running(ct).ConfigureAwait(false)).Any(p => (int)p["pid"] == pid && (string)p["name"] == name)) throw new UserError("That is not running any more.");
            await Do("/process_kill?pid=" + pid, ct, "The PS5 did not end it.").ConfigureAwait(false);
        }
    }

    /// <summary>
    /// The folders the autoloaders start payloads from: a folder with payloads, and an autoload.txt with their order.
    /// Files are swapped in one step, and whatever gets replaced is kept on the PC first.
    /// </summary>
    public class Folders
    {
        const long Big = 96L << 20; static readonly Regex Dir = new Regex(@"^/(data|mnt/usb[0-7])/ps5_autoloader(_\w{1,40})?$", RegexOptions.CultureInvariant), Program_ = new Regex(@"\.(elf|bin)$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        readonly string _kept, _sums; readonly object _lock = new object(); JObject _sum; JArray _old;
        public Folders(string home)
        {
            _kept = Path.Combine(home, "kept"); _sums = Path.Combine(home, "fingerprints.json"); Directory.CreateDirectory(_kept);
            _sum = Load(_sums, "{}") as JObject ?? new JObject(); _old = Load(Path.Combine(_kept, "kept.json"), "[]") as JArray ?? new JArray();
        }
        static JToken Load(string f, string none) { try { return JToken.Parse(File.Exists(f) ? File.ReadAllText(f) : none); } catch (Exception e) when (e is JsonException || e is IOException) { return JToken.Parse(none); } }

        public static string GoodDir(string d) => Dir.IsMatch(d ?? "") ? d : throw new UserError("That is not a folder the autoloaders look in.");
        /// <summary>A # starts a comment in the list, and !, @ and / at the start have a meaning of their own.</summary>
        public static string GoodName(string n) => n != null && n.Length <= 120 && Program_.IsMatch(n) && !Regex.IsMatch(n, @"[\x00-\x1f/\\#,]|^[!@\s.]") ? n : throw new UserError("That file name does not work in a start-up list. Give it a simple name that ends in .elf.");
        static string Good(string path) { GoodName(PsPath.Name(path)); GoodDir(PsPath.Parent(path)); return PsPath.Clean(path); }

        public async Task<JObject> Read(Ftp f, Helper h, string ip, CancellationToken ct)
        {
            var roots = new List<string>(); var usb = new JArray();
            foreach (var m in (await Ls(f, "/mnt", ct).ConfigureAwait(false)).Where(e => e.dir && Regex.IsMatch(e.name, "^usb[0-7]$")).OrderBy(e => e.name, StringComparer.Ordinal)) roots.Add("/mnt/" + m.name);
            var o = new JArray();
            foreach (var r in roots.Concat(new[] { "/data" }))
            {
                var l = await Ls(f, r, ct).ConfigureAwait(false); if (r != "/data" && l.Count > 0) usb.Add(r);
                foreach (var d in l.Where(e => e.dir && Dir.IsMatch(r + "/" + e.name)))
                {
                    var dir = r + "/" + d.name; var x = new JObject { ["dir"] = dir, ["text"] = null }; var items = new JArray(); o.Add(x); x["items"] = items;
                    foreach (var e in await Ls(f, dir, ct).ConfigureAwait(false))
                    {
                        if (e.dir) continue; if (e.name == "autoload.txt") { try { x["text"] = await Text(f, dir, ct).ConfigureAwait(false); } catch (LinkError) { throw; } catch (UserError q) { x["problem"] = q.Message; } continue; }
                        if (Program_.IsMatch(e.name)) items.Add(new JObject { ["file"] = e.name, ["path"] = dir + "/" + e.name, ["size"] = e.size, ["mtime"] = e.mtime, ["sha"] = e.size > Big ? null : await Sum(f, h, ip, dir + "/" + e.name, e.size, e.mtime, ct).ConfigureAwait(false) });
                    }
                }
            }
            lock (_lock) Files.WriteAtomic(_sums, _sum.ToString(Formatting.None)); return new JObject { ["folders"] = o, ["usb"] = usb };
        }
        static async Task<List<FtpEntry>> Ls(Ftp f, string d, CancellationToken ct) { try { return await f.List(d, ct).ConfigureAwait(false); } catch (FtpError) { return new List<FtpEntry>(); } }

        static async Task<string> Text(Ftp f, string dir, CancellationToken ct)
        {
            var m = new MemoryStream(); await f.Get(dir + "/autoload.txt", m, null, ct, 200_000).ConfigureAwait(false);
            try { return new UTF8Encoding(false, true).GetString(m.ToArray()).TrimStart('\ufeff'); } catch (DecoderFallbackException) { throw new UserError("Its autoload.txt has characters this app would damage. Change it in Files, or by hand."); }
        }

        /// <summary>The fingerprint of a file on the PS5. The helper works it out there, and without it the file comes over once.</summary>
        public async Task<string> Sum(Ftp f, Helper h, string ip, string path, long size, long mtime, CancellationToken ct)
        {
            var k = $"{ip}|{path}"; var stamp = $"{size}|{mtime}|"; lock (_lock) { var s = (string)_sum[k]; if (mtime > 0 && s != null && s.StartsWith(stamp)) return s.Substring(stamp.Length); }
            string sum = null; if (h != null) try { sum = Hex(await h.Ask(Helper.HASH, null, path).ConfigureAwait(false)); } catch (LinkError) { throw; } catch (UserError) { }
            if (sum == null) try { sum = Sha(await Fetch(f, path, ct).ConfigureAwait(false)); } catch (FtpError) { return null; }
            lock (_lock) { if (_sum.Count > 3000) _sum = new JObject(); _sum[k] = stamp + sum; } return sum;
        }
        static string Hex(byte[] b) => string.Concat(b.Select(x => x.ToString("x2")));
        public static string Sha(byte[] b) { using (var s = System.Security.Cryptography.SHA256.Create()) return Hex(s.ComputeHash(b)); }
        public static async Task<byte[]> Fetch(Ftp f, string path, CancellationToken ct, Action<long> at = null) { var m = new MemoryStream(); await f.Get(path, m, at, ct, Big).ConfigureAwait(false); return m.ToArray(); }

        /// <summary>Puts a file in place in one step: it arrives under another name, is compared, and only then takes the old one's place.</summary>
        async Task Swap(Ftp f, Helper h, string path, byte[] data, Action<long> at, CancellationToken ct)
        {
            // A new name every time, because the PS5 can still be busy with an upload that broke off before.
            var tmp = $"{path}.{Guid.NewGuid().ToString("N").Substring(0, 8)}.new";
            try
            {
                await f.Put(tmp, new MemoryStream(data), at, ct).ConfigureAwait(false); string got = null;
                if (h != null) try { got = Hex(await h.Ask(Helper.HASH, null, tmp).ConfigureAwait(false)); } catch (UserError) { }
                if ((got ?? Sha(await Fetch(f, tmp, ct).ConfigureAwait(false))) != Sha(data)) throw new UserError("The file did not arrive as it was sent, so nothing was changed. Try again.");
                await f.Rename(tmp, path, ct).ConfigureAwait(false);
            }
            catch { try { using (var t = new CancellationTokenSource(6000)) await f.Delete(tmp, t.Token).ConfigureAwait(false); } catch (Exception e) when (e is UserError || e is OperationCanceledException || e is IOException) { } throw; }
        }

        // ── What was there before ──

        /// <summary>Keeps a file from the PS5 on this PC. The last three of each place stay.</summary>
        async Task Keep(Ftp f, string ip, string path, string label, CancellationToken ct)
        {
            byte[] b; try { b = await Fetch(f, path, ct).ConfigureAwait(false); } catch (FtpError e) when (e.Code == 550) { return; }
            lock (_lock)
            {
                var sha = Sha(b); var file = Path.Combine(_kept, sha); if (!File.Exists(file)) { File.WriteAllBytes(file + ".tmp", b); File.Move(file + ".tmp", file); }
                foreach (var x in _old.Where(x => Same(x, ip, path) && (string)x["sha"] == sha).ToList()) x.Remove();
                _old.Add(new JObject { ["ip"] = ip, ["path"] = path, ["sha"] = sha, ["label"] = label, ["date"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
                foreach (var x in _old.Where(x => Same(x, ip, path)).Reverse().Skip(3).ToList()) x.Remove();
                Files.WriteAtomic(Path.Combine(_kept, "kept.json"), _old.ToString()); var used = new HashSet<string>(_old.Select(x => (string)x["sha"]));
                foreach (var g in Directory.GetFiles(_kept).Where(g => Regex.IsMatch(Path.GetFileName(g), "^[0-9a-f]{64}$") && !used.Contains(Path.GetFileName(g)))) try { File.Delete(g); } catch (IOException) { }
            }
        }
        static bool Same(JToken x, string ip, string path) => (string)x["ip"] == ip && (string)x["path"] == path;
        public JArray Kept(string ip) { lock (_lock) return new JArray(_old.Where(x => (string)x["ip"] == ip).Select(x => new JObject { ["path"] = x["path"], ["sha"] = x["sha"], ["label"] = x["label"], ["date"] = x["date"] })); }

        public async Task Put(Ftp f, Helper h, string ip, string path, byte[] data, string label, Action<long> at, CancellationToken ct)
        {
            Good(path); await f.MakeDirs(PsPath.Parent(path), ct).ConfigureAwait(false); await Keep(f, ip, path, label, ct).ConfigureAwait(false);
            await Swap(f, h, path, data, at, ct).ConfigureAwait(false); lock (_lock) _sum.Remove($"{ip}|{path}");
        }
        public async Task Remove(Ftp f, string ip, string path, string label, CancellationToken ct) { Good(path); await Keep(f, ip, path, label, ct).ConfigureAwait(false); await f.Delete(path, ct).ConfigureAwait(false); }
        public async Task Back(Ftp f, Helper h, string ip, string path, string sha, string label, CancellationToken ct)
        {
            byte[] b; lock (_lock) { if (!_old.Any(x => Same(x, ip, path) && (string)x["sha"] == sha)) throw new UserError("That version is not on this PC any more."); b = File.ReadAllBytes(Path.Combine(_kept, sha)); }
            if (Sha(b) != sha) throw new UserError("The copy on this PC has changed, so it was not used."); await Put(f, h, ip, path, b, label, null, ct).ConfigureAwait(false);
        }

        /// <summary>Saves an autoload.txt, but only over the one that was on the screen.</summary>
        public async Task<string> Save(Ftp f, Helper h, string dir, string before, string text, CancellationToken ct)
        {
            GoodDir(dir); text = Regex.Replace(text ?? "", "\r\n?", "\n"); if (text != "" && !text.EndsWith("\n")) text += "\n";
            // The autoloader reads lines into 512 bytes.
            if (text.Split('\n').Any(l => Encoding.UTF8.GetByteCount(l) > 500)) throw new UserError("A line in the list is too long for the autoloader.");
            string now = null; if ((await Ls(f, dir, ct).ConfigureAwait(false)).Any(e => !e.dir && e.name == "autoload.txt")) now = await Text(f, dir, ct).ConfigureAwait(false);
            if (now != before) throw new UserError("The list on the PS5 changed in the meantime. Read it again before you save.");
            await f.MakeDirs(dir, ct).ConfigureAwait(false); await Swap(f, h, dir + "/autoload.txt", new UTF8Encoding(false).GetBytes(text), null, ct).ConfigureAwait(false); return now;
        }
    }

    /// <summary>Start-up lists that were replaced, as text files in the documents folder.</summary>
    public static class OldLists
    {
        public static void Keep(string dir, string place, string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return; Directory.CreateDirectory(dir); var all = Directory.GetFiles(dir, "*.txt").OrderBy(File.GetLastWriteTimeUtc).ToList();
            if (all.Count > 0 && File.ReadAllText(all.Last()) == text && Path.GetFileName(all.Last()).Contains(Files.SafeName(place))) return;
            var n = Path.Combine(dir, $"{DateTime.Now:yyyy-MM-dd HH-mm-ss} {Files.SafeName(place)}"); var f = n + ".txt"; for (int k = 2; File.Exists(f); k++) f = $"{n} ({k}).txt"; File.WriteAllText(f, text, new UTF8Encoding(false));
        }
        public static object All(string dir) => !Directory.Exists(dir) ? new object[0] : Directory.GetFiles(dir, "*.txt").Where(f => new FileInfo(f).Length < 200_000).OrderByDescending(f => Path.GetFileName(f), StringComparer.Ordinal).Take(60)
            .Select(f => { var m = Regex.Match(Path.GetFileNameWithoutExtension(f), @"^(\d{4}-\d\d-\d\d) (\d\d)-(\d\d)-\d\d (.+?)( \(\d+\))?$"); return m.Success ? new { date = $"{m.Groups[1].Value} {m.Groups[2].Value}:{m.Groups[3].Value}", place = m.Groups[4].Value, text = File.ReadAllText(f) } : null; }).Where(x => x != null).ToArray<object>();
    }
}
