using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace XyraL.Toolbox.Engine
{
    /// <summary>
    /// Themes for the PS5 itself, in the format of ZhiThemes by Zhi: a ZIP with theme.json and the pictures, videos and fonts it uses.
    /// XyraL Themes, a modified ZhiThemes, runs on the PS5 and draws them. This talks to it over the network, or leaves a theme in its folder.
    /// Each theme has a folder of its own here. Theme files come from strangers, so only known kinds of files are taken out of them.
    /// </summary>
    public class Themes
    {
        public const string Dir = "/data/ZhiThemes", LogFile = Dir + "/Logs/zhithemes.log";
        public const int DefaultPort = 4444;
        const long MaxAll = 700L << 20; const int MaxFiles = 600, LogTail = 1 << 20;
        static readonly string[] Own = { "iced-out", "vice-nights", "liquid-chrome" };
        static readonly Regex Key = new Regex(@"\A[A-Za-z]\w{0,60}\z"), Id = new Regex(@"\A[a-z0-9-]{1,60}\z");
        static readonly Regex Kept = new Regex(@"\.(png|jpe?g|webp|apng|gif|mp4|ttf|otf|ttc)\z", RegexOptions.IgnoreCase);
        static readonly HttpClient Http = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }) { Timeout = Timeout.InfiniteTimeSpan };
        readonly string _dir; readonly object _lock = new object();

        public Themes(string home) { _dir = Path.Combine(home, "themes"); Http.DefaultRequestHeaders.ExpectContinue = false; }

        static UserError No(string why) => new UserError("That theme cannot be used. " + why);
        string Folder(string id) => Id.IsMatch(id ?? "") ? Path.Combine(_dir, id) : throw new UserError("Unknown theme.");
        static bool IsOwn(string id) => id.StartsWith("xyral-");

        /// <summary>A file of a theme, for its picture in the app. Null when there is none.</summary>
        public string Find(string id, string rel)
        {
            if (!Id.IsMatch(id) || Safe(rel) == null) return null; var f = Path.Combine(_dir, id, Safe(rel)); return File.Exists(f) ? f : null;
        }

        /// <summary>The path inside a theme when every part of it is a plain name and the file is of a known kind, else null.</summary>
        static string Safe(string rel)
        {
            var l = (rel ?? "").Replace('\\', '/').Split('/'); if (l.Length < 2 || l.Length > 4 || !Kept.IsMatch(rel)) return null;
            return l.All(x => x.Length > 0 && x.Length < 121 && x.Trim('.', ' ') == x && Files.SafeName(x) == x) ? Path.Combine(l) : null;
        }

        /// <summary>A name that is also a folder name on the PS5.</summary>
        public static string Named(string s)
        {
            s = Regex.Replace(Files.OneLine(s, 80), @"[^\p{L}\p{N} _().'-]+", " "); s = Regex.Replace(s, @"\s+", " ").Trim(' ', '.'); if (s.Length > 40) s = s.Substring(0, 40).Trim(' ', '.');
            return s == "" ? "My theme" : s;
        }

        static JObject Checked(JObject o)
        {
            if (!(o?["settings"] is JObject s)) throw No("Its settings are missing."); if (s.Count > 1500) throw No("It has too many settings.");
            foreach (var p in s.Properties())
                if (!Key.IsMatch(p.Name) || !(p.Value is JValue v) || v.Type != JTokenType.String && v.Type != JTokenType.Integer && v.Type != JTokenType.Float && v.Type != JTokenType.Boolean || v.Type == JTokenType.String && ((string)v).Length > 200_000)
                    throw No("One of its settings is not right: " + Files.OneLine(p.Name, 40));
            var name = Named((string)o["name"]); s["themeName"] = name;
            return new JObject { ["format"] = 2, ["name"] = name, ["author"] = Files.OneLine((string)o["author"], 80), ["description"] = Files.OneLine((string)o["description"], 1000), ["settings"] = s };
        }

        JObject Read(string id)
        {
            var d = Folder(id); var f = Path.Combine(d, "theme.json"); if (!File.Exists(f)) throw new UserError("That theme is gone.");
            var o = JObject.Parse(File.ReadAllText(f)); o["id"] = id; o["own"] = IsOwn(id);
            o["files"] = new JArray(Media(d)); o["at"] = new DateTimeOffset(File.GetLastWriteTimeUtc(f)).ToUnixTimeMilliseconds(); return o;
        }
        static IEnumerable<string> Media(string d) => Directory.GetFiles(d, "*", SearchOption.AllDirectories).Select(f => f.Substring(d.Length + 1).Replace('\\', '/')).Where(r => Safe(r) != null).OrderBy(r => r, StringComparer.Ordinal);

        void Write(string id, JObject o)
        {
            Directory.CreateDirectory(Folder(id)); Files.WriteAtomic(Path.Combine(Folder(id), "theme.json"), Checked(o).ToString());
        }

        /// <summary>The themes that come with the app, then the person's own, newest first.</summary>
        public JArray All()
        {
            lock (_lock)
            {
                Directory.CreateDirectory(_dir); string stamp;
                foreach (var n in Own)
                {
                    var d = Folder("xyral-" + n); var mark = Path.Combine(d, "from.txt"); var b = Program.Resource("themes/" + n + ".ztheme"); if (b == null) continue;
                    using (var sha = SHA256.Create()) stamp = BitConverter.ToString(sha.ComputeHash(b)); if (File.Exists(mark) && File.ReadAllText(mark) == stamp) continue;
                    if (Directory.Exists(d)) Directory.Delete(d, true); Unpack(new MemoryStream(b), "xyral-" + n); File.WriteAllText(mark, stamp);
                }
                var l = new List<JObject>();
                foreach (var d in Directory.GetDirectories(_dir)) try { var id = Path.GetFileName(d); if (!IsOwn(id)) Clean(id); l.Add(Read(id)); } catch (Exception e) when (e is UserError || e is JsonException || e is IOException) { }
                return new JArray(l.OrderBy(o => (bool)o["own"] ? Array.IndexOf(Own, ((string)o["id"]).Substring(6)) : 99).ThenByDescending(o => (long)o["at"]));
            }
        }

        void Unpack(Stream from, string id)
        {
            var d = Folder(id);
            try
            {
                using (var z = new ZipArchive(from, ZipArchiveMode.Read))
                {
                    if (z.Entries.Count > MaxFiles) throw No("It holds too many files.");
                    var e = z.GetEntry("theme.json") ?? throw No("It has no theme.json. Themes for ZhiThemes end in .ztheme."); if (e.Length > 4 << 20) throw No("Its settings are too big.");
                    JObject o; using (var r = new StreamReader(e.Open(), Encoding.UTF8)) try { o = JObject.Parse(r.ReadToEnd()); } catch (JsonException) { throw No("Its settings cannot be read."); }
                    Write(id, o); long all = 0;
                    foreach (var x in z.Entries)
                    {
                        var rel = Safe(x.FullName); if (rel == null || x.FullName == "theme.json") continue;
                        var f = Path.Combine(d, rel); Directory.CreateDirectory(Path.GetDirectoryName(f));
                        using (var i = x.Open()) using (var w = File.Create(f)) // what a ZIP says about its sizes can be wrong, so this counts itself
                        { var b = new byte[81920]; int n; while ((n = i.Read(b, 0, b.Length)) > 0) { if ((all += n) > MaxAll) throw No("It is over 700 MB."); w.Write(b, 0, n); } }
                    }
                }
            }
            catch (InvalidDataException) { Gone(d); throw No("The file is damaged, or it is not a theme."); }
            catch { Gone(d); throw; }
        }
        static void Gone(string d) { try { if (Directory.Exists(d)) Directory.Delete(d, true); } catch (IOException) { } }

        static string New() => "my-" + Guid.NewGuid().ToString("N").Substring(0, 10);
        public JObject Open(string path) { lock (_lock) { var id = New(); using (var s = File.OpenRead(path)) Unpack(s, id); return Read(id); } }

        /// <summary>A theme to change: a copy of another one, or an empty one.</summary>
        public JObject Copy(string from, string name)
        {
            lock (_lock)
            {
                var id = New(); var o = from == null ? new JObject { ["settings"] = new JObject() } : Read(from); o["name"] = name; if (from == null || IsOwn(from)) o["author"] = ""; o["description"] = "";
                Write(id, o); if (from != null) foreach (var r in Media(Folder(from))) { var t = Path.Combine(Folder(id), r); Directory.CreateDirectory(Path.GetDirectoryName(t)); File.Copy(Path.Combine(Folder(from), r), t, true); }
                return Read(id);
            }
        }

        public JObject Save(string id, string name, string by, JObject settings)
        {
            lock (_lock)
            {
                if (IsOwn(id)) throw new UserError("That theme comes with the app. Make a copy to change it."); var o = Read(id);
                o["name"] = name; o["author"] = by ?? ""; o["settings"] = settings; Write(id, o); return Read(id);
            }
        }

        /// <summary>Wallpapers and fonts that no setting names. They stay until the app starts again, so a change can be undone.</summary>
        static bool Unused(string rel, JObject settings) => Regex.IsMatch(rel, @"\A(wallpapers|fonts)/[^/]+\z") && rel.Substring(rel.IndexOf('/') + 1) is var n && !settings.Properties().Any(p => p.Value.Type == JTokenType.String && ((string)p.Value).IndexOf(n, StringComparison.OrdinalIgnoreCase) >= 0);
        void Clean(string id) { var s = (JObject)Read(id)["settings"]; foreach (var r in Media(Folder(id)).ToList()) if (Unused(r, s)) File.Delete(Path.Combine(Folder(id), r)); }

        /// <summary>Puts a picture, a video or a font into a theme and sets the setting that uses it.</summary>
        public JObject Add(string id, string key, string name, string path, byte[] data)
        {
            var font = key == "systemFont"; if (!font && key != "wallpaper" && key != "sysBg") throw new UserError("Unknown setting."); if (IsOwn(id)) throw new UserError("Make a copy to change that theme.");
            var head = new byte[12]; long size; if (data != null) { size = data.Length; Array.Copy(data, head, Math.Min(12, data.Length)); } else using (var s = File.OpenRead(path)) { size = s.Length; s.Read(head, 0, 12); }
            string T(int a, int n) => Encoding.ASCII.GetString(head, a, n);
            var ext = head[0] == 0xff && head[1] == 0xd8 ? ".jpg" : T(1, 3) == "PNG" ? ".png" : T(4, 4) == "ftyp" ? ".mp4" : T(0, 4) == "OTTO" ? ".otf" : T(0, 4) == "\0\u0001\0\0" || T(0, 4) == "true" || head[0] == 0 && head[1] == 1 && head[2] == 0 && head[3] == 0 ? ".ttf" : null;
            if (font ? ext != ".otf" && ext != ".ttf" : ext != ".jpg" && ext != ".png" && ext != ".mp4") throw new UserError(font ? "That is not a font the PS5 can use. Take a .ttf or .otf file." : "That does not work as a background. Take a PNG, a JPG or an MP4 video.");
            if (size > (font ? 30L << 20 : 400L << 20)) throw new UserError(font ? "That font is over 30 MB." : "That video is over 400 MB. A short loop looks the same and starts faster.");
            lock (_lock)
            {
                var o = Read(id); var stem = Regex.Replace(Path.GetFileNameWithoutExtension(name ?? "file"), @"[^A-Za-z0-9 _-]+", "").Trim(); if (stem == "") stem = font ? "font" : "background"; if (stem.Length > 60) stem = stem.Substring(0, 60).Trim();
                var f = stem + ext; var d = Path.Combine(Folder(id), font ? "fonts" : "wallpapers"); Directory.CreateDirectory(d); if (data != null) File.WriteAllBytes(Path.Combine(d, f), data); else File.Copy(path, Path.Combine(d, f), true);
                var s = (JObject)o["settings"]; s[key] = f; if (key == "wallpaper") s["wallpaperOn"] = true; Write(id, o); return Read(id);
            }
        }

        public void Drop(string id) { if (IsOwn(id)) throw new UserError("That theme comes with the app."); lock (_lock) Gone(Folder(id)); }

        /// <summary>Writes the theme as one .ztheme file, only with what it uses.</summary>
        public void Pack(string id, string to)
        {
            lock (_lock)
            {
                var o = Read(id); var d = Folder(id); if (File.Exists(to)) File.Delete(to);
                using (var z = ZipFile(to))
                {
                    using (var w = new StreamWriter(z.CreateEntry("theme.json", CompressionLevel.Optimal).Open(), new UTF8Encoding(false))) w.Write(Checked(o).ToString());
                    var s = (JObject)o["settings"]; foreach (var r in Media(d).Where(x => !Unused(x, s))) using (var w = z.CreateEntry(r, CompressionLevel.NoCompression).Open()) using (var f = File.OpenRead(Path.Combine(d, r))) f.CopyTo(w);
                }
            }
        }
        static ZipArchive ZipFile(string to) => new ZipArchive(File.Create(to), ZipArchiveMode.Create);

        // ── The PS5 ──
        static string Q(string s) => Uri.EscapeDataString(s);
        static async Task<string> Ask(string ip, int port, string path, HttpContent post, int ms, CancellationToken ct)
        {
            using (var c = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                if (ms > 0) c.CancelAfter(ms);
                try
                {
                    using (var m = new HttpRequestMessage(post == null ? HttpMethod.Get : HttpMethod.Post, $"http://{ip}:{port}{path}") { Content = post, Version = new Version(1, 0) })
                    using (var r = await Http.SendAsync(m, HttpCompletionOption.ResponseContentRead, c.Token))
                    {
                        var t = await r.Content.ReadAsStringAsync(); if (!r.IsSuccessStatusCode) throw new UserError("The theme tool on the PS5 said no: " + Files.OneLine(t, 200)); return t;
                    }
                }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested) { throw new LinkError("The theme tool on the PS5 did not answer in time."); }
                catch (HttpRequestException) { throw new LinkError("The theme tool on the PS5 stopped answering. If the home screen restarted, look at what went wrong below."); }
            }
        }

        /// <summary>What runs on the PS5. Null when no theme tool answers.</summary>
        public static async Task<JObject> State(string ip, int port, CancellationToken ct)
        {
            if (!await Net.IsOpen(ip, port, 900, ct)) return null;
            string v; try { v = await Ask(ip, port, "/version", null, 4000, ct); } catch (UserError) { return null; }
            var m = Regex.Match(v, @"\A(zhithemes|onionhen) (\S{1,30})"); if (!m.Success) return null;
            JObject l = null; try { l = JObject.Parse(await Ask(ip, port, "/themes", null, 4000, ct)); } catch (Exception e) when (e is UserError || e is JsonException) { }
            return new JObject { ["version"] = m.Groups[2].Value, ["other"] = m.Groups[1].Value != "zhithemes", ["active"] = Files.OneLine((string)l?["active"], 60), ["themes"] = new JArray((l?["themes"] as JArray ?? new JArray()).Select(x => Files.OneLine((string)x["name"], 60))) };
        }

        /// <summary>Shows a theme right away when the tool runs. Else it waits in the tool's folder for the next start. A theme that is there already can only be replaced by the running tool, a second one would get a "-2" behind its name: then the answer is "start" and nothing was sent.</summary>
        public async Task<string> Send(string id, string ip, int port, Ftp ftp, Action<string, long, long> p, CancellationToken ct)
        {
            string name; lock (_lock) name = (string)Read(id)["name"]; var tmp = Path.Combine(Path.GetTempPath(), "xyral-" + Guid.NewGuid().ToString("N") + ".ztheme");
            try
            {
                await Task.Run(() => Pack(id, tmp), ct); var size = new FileInfo(tmp).Length;
                if (await State(ip, port, ct) != null)
                    using (var f = File.OpenRead(tmp)) using (var s = new Counted(f, n => p(name, n, size)))
                    {
                        var c = new StreamContent(s, 1 << 17); c.Headers.ContentLength = size;
                        await Ask(ip, port, $"/install?name={Q(name + ".ztheme")}&replace={Q(name)}", c, 0, ct); return "now";
                    }
                if (await ftp.Size(Dir + "/Themes/" + name + "/theme.json", ct) != null) return "start";
                var to = Dir + "/Install/" + name + ".ztheme"; await ftp.MakeDirs(Dir + "/Install", ct);
                using (var f = File.OpenRead(tmp)) await ftp.Put(to + ".part", f, n => p(name, n, size), ct);
                if (await ftp.Size(to, ct) != null) await ftp.Delete(to, ct); await ftp.Rename(to + ".part", to, ct); return "next";
            }
            finally { try { File.Delete(tmp); } catch (IOException) { } }
        }

        public static Task Use(string ip, int port, string name, CancellationToken ct) => Ask(ip, port, "/themes/use?name=" + Q(name), new StringContent(""), 15000, ct);

        /// <summary>Back to how the PS5 looks by itself. The file is the tool's own switch for that, so it also holds after a restart.</summary>
        public static async Task Off(string ip, int port, Ftp ftp, CancellationToken ct)
        {
            await ftp.MakeDirs(Dir, ct); await ftp.Put(Dir + "/no_theme", new MemoryStream(new byte[0]), null, ct);
            if (await State(ip, port, ct) != null) await Ask(ip, port, "/reload", new StringContent(""), 15000, ct);
        }
        public static async Task On(Ftp ftp, CancellationToken ct) { if (await ftp.Size(Dir + "/no_theme", ct) != null) await ftp.Delete(Dir + "/no_theme", ct); }

        /// <summary>XyraL Themes itself, a program of its own under the GPL. See NOTICE.md.</summary>
        public static byte[] Tool()
        {
            using (var z = new GZipStream(new MemoryStream(Program.Resource("themes/XyraL-Themes.elf.gz") ?? throw new UserError("This build comes without the theme tool.")), CompressionMode.Decompress))
            { var m = new MemoryStream(); z.CopyTo(m); return m.ToArray(); }
        }

        /// <summary>The end of the tool's log, also kept on this PC, because the PS5 throws old lines away.</summary>
        public static async Task<object> Log(string to, Ftp ftp, CancellationToken ct)
        {
            var size = await ftp.Size(LogFile, ct); if (size == null) return null;
            var m = new MemoryStream(); await ftp.Fetch(LogFile, m, Math.Max(0, size.Value - LogTail), n => { }, () => false, ct); var text = Encoding.UTF8.GetString(m.ToArray());
            Directory.CreateDirectory(to); var f = Path.Combine(to, "Themes " + DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss") + ".log"); File.WriteAllText(f, text); return new { text, path = f };
        }

        /// <summary>Tells how far the upload is.</summary>
        class Counted : Stream
        {
            readonly Stream _s; readonly Action<long> _p; long _n; public Counted(Stream s, Action<long> p) { _s = s; _p = p; }
            public override int Read(byte[] b, int o, int c) { var n = _s.Read(b, o, c); _p(_n += n); return n; }
            public override bool CanRead => true; public override bool CanSeek => false; public override bool CanWrite => false; public override long Length => _s.Length;
            public override long Position { get => _s.Position; set => throw new NotSupportedException(); }
            public override void Flush() { } public override long Seek(long o, SeekOrigin w) => throw new NotSupportedException(); public override void SetLength(long v) => throw new NotSupportedException(); public override void Write(byte[] b, int o, int c) => throw new NotSupportedException();
        }
    }
}
