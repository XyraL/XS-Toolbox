using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// The only part that talks to the internet: the payload list, releases on GitHub, and downloads.
    /// Nothing about the person, the PC or the PS5 is sent.
    /// </summary>
    public class Web
    {
        const string Index = "https://raw.githubusercontent.com/lucaszhongsj/ps5-payloads-atlas/main/payloads.json";
        const string Menus = "https://raw.githubusercontent.com/XyraL/XS-Toolbox/main/ui/menus.json";
        readonly HttpClient _h, _still; readonly string _cache, _test;

        public Web(string cache)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;
            _cache = cache; Directory.CreateDirectory(cache);
            _test = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_WEB"); if (_test == "") _test = null; // tests answer for the internet from this address
            _h = new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate }) { Timeout = Timeout.InfiniteTimeSpan };
            _still = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = TimeSpan.FromSeconds(25) }; // says where an address leads, without going there
            foreach (var h in new[] { _h, _still }) h.DefaultRequestHeaders.UserAgent.ParseAdd("XyraL-Toolbox");
        }

        Uri Where(string url)
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != "https") throw new UserError("That download address is not a secure one, so it was not used.");
            return _test == null ? u : new Uri(_test + "/" + u.Host + u.PathAndQuery);
        }

        /// <summary>Reads JSON, asking only for changes. Offline, the last good answer is used.</summary>
        internal async Task<JToken> Json(string key, string url, TimeSpan fresh, bool force, CancellationToken ct)
        {
            var file = Path.Combine(_cache, Files.SafeName(key) + ".json"); JObject old = null;
            try { if (File.Exists(file)) old = JObject.Parse(File.ReadAllText(file)); } catch (Exception e) when (e is IOException || e is JsonException) { }
            if (old != null && !force && DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < fresh) return old["body"];
            try
            {
                using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    t.CancelAfter(20000);
                    var q = new HttpRequestMessage(HttpMethod.Get, Where(url));
                    if (old?["etag"] != null) q.Headers.TryAddWithoutValidation("If-None-Match", (string)old["etag"]);
                    using (var r = await _h.SendAsync(q, t.Token).ConfigureAwait(false))
                    {
                        if (r.StatusCode == HttpStatusCode.NotModified && old != null) { File.SetLastWriteTimeUtc(file, DateTime.UtcNow); return old["body"]; }
                        if (r.StatusCode == HttpStatusCode.NotFound) return null;
                        if ((int)r.StatusCode == 403 || (int)r.StatusCode == 429) { if (old != null) return old["body"]; throw new UserError(url.Contains("github") ? "GitHub is asking this PC to slow down. Try again in an hour." : $"{new Uri(url).Host} is busy right now. Try again in a few minutes."); }
                        if (!r.IsSuccessStatusCode) { if (old != null) return old["body"]; throw new UserError($"{new Uri(url).Host} answered with error {(int)r.StatusCode}. Try again later."); }
                        var body = JToken.Parse(await r.Content.ReadAsStringAsync().ConfigureAwait(false));
                        Files.WriteAtomic(file, new JObject { ["etag"] = r.Headers.ETag?.ToString(), ["body"] = body }.ToString(Formatting.None));
                        return body;
                    }
                }
            }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is JsonException || e is IOException)
            {
                ct.ThrowIfCancellationRequested();
                if (old != null) return old["body"];
                throw new UserError("The internet could not be reached, so updates were not checked.");
            }
        }

        public async Task<JArray> Payloads(bool force, CancellationToken ct) =>
            (await Json("payloads", Index, TimeSpan.FromHours(3), force, ct).ConfigureAwait(false))?["payloads"] as JArray ?? new JArray();

        /// <summary>The menus. Each version of the app keeps its own copy, so an older list never hides a menu that came with this one.</summary>
        public async Task<JArray> MenuList(bool force, CancellationToken ct) => await Json("menus-" + Program.Version, Menus, TimeSpan.FromHours(6), force, ct).ConfigureAwait(false) as JArray;

        /// <summary>An add-on from GitHub. A link to the page of the file is turned into one to the file itself.</summary>
        public async Task<JObject> Addon(string url, CancellationToken ct)
        {
            url = (url ?? "").Trim(); var m = Regex.Match(url, @"^https://github\.com/([^/]+/[^/]+)/(?:blob|raw)/(.+)$"); if (m.Success) url = "https://raw.githubusercontent.com/" + m.Groups[1].Value + "/" + m.Groups[2].Value; url = Regex.Replace(url, @"[?#].*$", "");
            if (!Regex.IsMatch(url, @"^https://(raw\.githubusercontent\.com|gist\.githubusercontent\.com)/")) throw new UserError("Use a link to an add-on file on GitHub. You can also download the file and drag it into this window.");
            try
            {
                using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    t.CancelAfter(20000);
                    using (var r = await _h.GetAsync(Where(url), HttpCompletionOption.ResponseHeadersRead, t.Token).ConfigureAwait(false))
                    {
                        if (!r.IsSuccessStatusCode) throw new UserError(r.StatusCode == HttpStatusCode.NotFound ? "There is no add-on at that link." : $"GitHub answered with error {(int)r.StatusCode}. Try again later.");
                        using (var s = await r.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        {
                            var o = new MemoryStream(); var b = new byte[65536]; int n; while ((n = await s.ReadAsync(b, 0, b.Length, t.Token).ConfigureAwait(false)) > 0) { o.Write(b, 0, n); if (o.Length > Addons.Most) throw new UserError("That file is too big for an add-on."); }
                            var a = Addons.Check(System.Text.Encoding.UTF8.GetString(o.ToArray()).TrimStart('\uFEFF')); a.Remove("mine"); a["from"] = url; return Addons.Check(a.ToString());
                        }
                    }
                }
            }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is IOException) { ct.ThrowIfCancellationRequested(); throw new UserError("GitHub could not be reached. Try again."); }
        }

        /// <summary>The newest release of a GitHub project, and the file in it that fits the pattern.</summary>
        public async Task<JObject> Release(string repo, string pattern, bool force, CancellationToken ct)
        {
            var m = Regex.Match(repo ?? "", @"^(?:https://github\.com/)?([\w.-]+/[\w.-]+?)(?:\.git)?(?:/.*)?$");
            if (!m.Success) throw new UserError("That is not a GitHub project. It looks like name/project, or a link to one.");
            repo = m.Groups[1].Value;
            var l = await Json("gh-" + repo.Replace('/', '~'), $"https://api.github.com/repos/{repo}/releases?per_page=10", TimeSpan.FromMinutes(30), force, ct).ConfigureAwait(false) as JArray;
            if (l == null) return null;
            foreach (var r in l.Where(x => !(bool)x["draft"]).OrderBy(x => (bool)x["prerelease"]))
            {
                var a = r["assets"].FirstOrDefault(x => Regex.IsMatch((string)x["name"], pattern ?? @"(?<!ps4)\.elf$", RegexOptions.IgnoreCase));
                if (a == null) continue;
                var dg = (string)a["digest"];
                return new JObject
                {
                    ["repo"] = repo, ["version"] = r["tag_name"], ["name"] = r["name"], ["notes"] = r["body"], ["date"] = r["published_at"], ["page"] = r["html_url"],
                    ["url"] = a["browser_download_url"], ["file"] = a["name"], ["size"] = a["size"], ["downloads"] = a["download_count"],
                    ["sha256"] = dg != null && dg.StartsWith("sha256:") ? dg.Substring(7) : null
                };
            }
            return null;
        }

        /// <summary>The version a file belongs to, found by its fingerprint among everything a project ever released. Null when it is not there.</summary>
        public async Task<string> VersionOf(string repo, string sha, CancellationToken ct)
        {
            if (!Regex.IsMatch(repo ?? "", @"^[\w.-]+/[\w.-]+$") || string.IsNullOrEmpty(sha)) return null;
            var l = await Json("all-" + repo.Replace('/', '~'), $"https://api.github.com/repos/{repo}/releases?per_page=60", TimeSpan.FromHours(12), false, ct).ConfigureAwait(false) as JArray;
            return (string)l?.FirstOrDefault(r => (r["assets"] as JArray ?? new JArray()).Any(x => (string)x["digest"] == "sha256:" + sha))?["tag_name"];
        }

        /// <summary>Where an address leads to, as it is written there. Null when it leads nowhere.</summary>
        internal async Task<string> Ask(string url, CancellationToken ct)
        {
            try { using (var r = await _still.GetAsync(Where(url), HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false)) return (int)r.StatusCode / 100 == 3 ? r.Headers.Location?.OriginalString : null; }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException) { ct.ThrowIfCancellationRequested(); throw new UserError(new Uri(url).Host + " could not be reached. Try again."); }
        }

        /// <summary>A small file, or null when it is not there or too big.</summary>
        internal async Task<byte[]> Bytes(string url, int most, CancellationToken ct)
        {
            try
            {
                using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    t.CancelAfter(25000);
                    using (var r = await _h.GetAsync(Where(url), HttpCompletionOption.ResponseHeadersRead, t.Token).ConfigureAwait(false))
                    {
                        if (!r.IsSuccessStatusCode || r.Content.Headers.ContentLength > most) return null;
                        using (var s = await r.Content.ReadAsStreamAsync().ConfigureAwait(false)) using (var o = new MemoryStream())
                        { var b = new byte[65536]; int n; while ((n = await s.ReadAsync(b, 0, b.Length, t.Token).ConfigureAwait(false)) > 0) { o.Write(b, 0, n); if (o.Length > most) return null; } return o.ToArray(); }
                    }
                }
            }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is IOException) { return null; }
        }

        /// <summary>Downloads to a file, and keeps it only when its fingerprint is the published one.</summary>
        public async Task<string> Download(string url, string file, string sha256, Action<long, long> progress, CancellationToken ct, long most = 400_000_000)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)); var tmp = file + ".part";
            try
            {
                using (var r = await _h.GetAsync(Where(url), HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false))
                {
                    if (!r.IsSuccessStatusCode) throw new UserError(r.StatusCode == HttpStatusCode.NotFound ? "That version is not online any more. Check for updates and try again." : $"The download failed with error {(int)r.StatusCode}.");
                    long total = r.Content.Headers.ContentLength ?? 0, at = 0;
                    if (total > most) throw new UserError("That file is far too big, so it was not downloaded.");
                    using (var s = await r.Content.ReadAsStreamAsync().ConfigureAwait(false)) using (var o = File.Create(tmp))
                    {
                        var b = new byte[131072];
                        while (true)
                        {
                            var rd = s.ReadAsync(b, 0, b.Length, ct);
                            if (await Task.WhenAny(rd, Task.Delay(30000, ct)).ConfigureAwait(false) != rd) { ct.ThrowIfCancellationRequested(); throw new UserError("The download stopped halfway. Try again."); }
                            int n = await rd.ConfigureAwait(false); if (n == 0) break;
                            o.Write(b, 0, n); progress(at += n, total);
                            if (at > most) throw new UserError("That file is far too big, so it was not kept.");
                        }
                    }
                    if (total > 0 && at != total) throw new UserError("The download was cut off. Try again.");
                }
                var got = Files.Sha256(tmp);
                if (!string.IsNullOrEmpty(sha256) && !got.Equals(sha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    throw new UserError("The file does not match its published fingerprint, so it was thrown away. Check for updates and try again.");
                if (File.Exists(file)) File.Delete(file);
                File.Move(tmp, file);
                return got;
            }
            catch (Exception e) when (e is HttpRequestException || e is IOException) { ct.ThrowIfCancellationRequested(); throw new UserError("The download failed: " + (e.InnerException ?? e).Message); }
            finally { try { File.Delete(tmp); } catch (IOException) { } }
        }
    }
}
