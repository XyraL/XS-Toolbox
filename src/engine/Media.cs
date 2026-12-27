using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace XyraL.Toolbox.Engine
{
    public class Capture { public string path, name, title; public long size, mtime; public bool video; }

    /// <summary>Screenshots, clips and game art: found on the PS5, and turned into pictures this window can show.</summary>
    public static class Media
    {
        static readonly Regex Photo = new Regex(@"\.(jxr|jpe?g|png)$", RegexOptions.IgnoreCase), Clip = new Regex(@"\.(mp4|webm)$", RegexOptions.IgnoreCase);
        public const string Root = "/user/av_contents/";
        public static bool IsPicture(string p) => Photo.IsMatch(p);
        /// <summary>The path of a screenshot or clip in the PS5's own capture folders. Anything else is refused, so nothing else can be deleted this way.</summary>
        public static string Mine(string p)
        {
            p = PsPath.Clean(p);
            if (!(p.StartsWith(Root + "photo/", StringComparison.Ordinal) && Photo.IsMatch(p)) && !(p.StartsWith(Root + "video/", StringComparison.Ordinal) && Clip.IsMatch(p))) throw new UserError("That is not a screenshot or clip.");
            return p;
        }

        /// <summary>Copies one to this PC and only says so once every byte is there. A copy that is already there is kept, and another file with that name too.</summary>
        public static async Task<string> Keep(Ftp f, string dir, string path, long size, Action<long> at, CancellationToken ct)
        {
            path = Mine(path); Directory.CreateDirectory(dir); var name = Files.SafeName(PsPath.Name(path)); var tmp = Path.Combine(dir, Guid.NewGuid().ToString("N").Substring(0, 8) + ".part");
            try
            {
                using (var o = File.Create(tmp)) await f.Get(path, o, at, ct).ConfigureAwait(false);
                if (new FileInfo(tmp).Length != size) throw new UserError($"{PsPath.Name(path)} did not arrive complete, so it was not deleted.");
                var to = Path.Combine(dir, name); for (int k = 2; File.Exists(to); k++) { if (Same(to, tmp)) return to; to = Path.Combine(dir, $"{Path.GetFileNameWithoutExtension(name)} ({k}){Path.GetExtension(name)}"); }
                File.Move(tmp, to); return to;
            }
            finally { try { File.Delete(tmp); } catch (IOException) { } }
        }
        static bool Same(string a, string b)
        {
            if (new FileInfo(a).Length != new FileInfo(b).Length) return false;
            using (var x = new BufferedStream(File.OpenRead(a), 1 << 20)) using (var y = new BufferedStream(File.OpenRead(b), 1 << 20)) { int p; while ((p = x.ReadByte()) == y.ReadByte()) if (p < 0) return true; return false; }
        }

        public static async Task<List<Capture>> List(Ftp f, CancellationToken ct)
        {
            var o = new List<Capture>();
            foreach (var k in new[] { "photo", "video" })
            {
                List<(string rel, FtpEntry e)> w; try { w = await f.Walk(Root + k, ct).ConfigureAwait(false); } catch (FtpError) { continue; }
                foreach (var x in w.Where(x => !x.e.dir && x.e.size > 0 && (k == "photo" ? Photo : Clip).IsMatch(x.rel)))
                    o.Add(new Capture { path = Root + k + "/" + x.rel, name = x.e.name, size = x.e.size, mtime = x.e.mtime, video = k == "video", title = Regex.Matches(x.rel, @"(?<![A-Z0-9])(?!NPXS)[A-Z]{4}\d{5}(?!\d)").Cast<Match>().LastOrDefault()?.Value });
            }
            return o.OrderByDescending(x => x.mtime).ToList();
        }

        /// <summary>A picture from the PS5 as a JPEG in the cache. Returns its name there.</summary>
        public static async Task<string> Picture(Ftp f, string cache, string path, long size, long mtime, int width, CancellationToken ct)
        {
            path = PsPath.Clean(path); if (size > 120_000_000) throw new UserError("That picture is too big to show here.");
            var name = Files.Hash(path + "|" + size + "|" + mtime).Substring(0, 24) + "-" + width + ".jpg"; var file = Path.Combine(cache, name); if (File.Exists(file)) return name;
            Directory.CreateDirectory(cache); var m = new MemoryStream(); await f.Get(path, m, null, ct, 120_000_000).ConfigureAwait(false);
            await Task.Run(() => Jpeg(m, file, width)).ConfigureAwait(false); return name;
        }

        public static void Jpeg(Stream from, string file, int width)
        {
            from.Position = 0; BitmapSource b;
            try { b = BitmapDecoder.Create(from, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad).Frames[0]; }
            catch (Exception e) when (e is NotSupportedException || e is FileFormatException || e is ArgumentException || e is OverflowException || e is System.Runtime.InteropServices.COMException || e is IOException) { throw new UserError("This picture is of a kind Windows cannot open."); }
            if (b.PixelWidth > width) b = new TransformedBitmap(b, new ScaleTransform((double)width / b.PixelWidth, (double)width / b.PixelWidth));
            b = b.Format.BitsPerPixel >= 48 && b.Format != PixelFormats.Rgb48 && b.Format != PixelFormats.Rgba64 && b.Format != PixelFormats.Prgba64 ? Tone(b) : new FormatConvertedBitmap(b, PixelFormats.Bgr24, null, 0);
            var j = new JpegBitmapEncoder { QualityLevel = width > 1000 ? 93 : 84 }; j.Frames.Add(BitmapFrame.Create(b)); var tmp = file + "." + Guid.NewGuid().ToString("N").Substring(0, 6) + ".tmp";
            using (var o = File.Create(tmp)) j.Save(o); if (File.Exists(file)) File.Delete(tmp); else File.Move(tmp, file);
        }

        /// <summary>HDR pictures hold real light, far brighter than white. This rolls the highlights off, so they do not burn out.</summary>
        static BitmapSource Tone(BitmapSource s)
        {
            var f = new FormatConvertedBitmap(s, PixelFormats.Rgba128Float, null, 0); int w = f.PixelWidth, h = f.PixelHeight; var row = new float[w * 4]; var o = new byte[w * h * 3]; var peak = 1f;
            for (int y = 0; y < h; y += 4) { f.CopyPixels(new System.Windows.Int32Rect(0, y, w, 1), row, w * 16, 0); for (int x = 0; x < w * 4; x += 16) peak = Math.Max(peak, Math.Max(row[x], Math.Max(row[x + 1], row[x + 2]))); }
            var gain = peak > 1.5f ? .45f : 1f; var top = Math.Min(peak, 100f) * gain; var hdr = peak > 1.5f; // white is 80 nits in the file, and about 200 in a game's menus
            for (int y = 0; y < h; y++)
            {
                f.CopyPixels(new System.Windows.Int32Rect(0, y, w, 1), row, w * 16, 0);
                for (int x = 0; x < w; x++)
                    for (int c = 0; c < 3; c++)
                    {
                        var v = row[x * 4 + c] * gain; if (!(v > 0)) v = 0; if (hdr && v > .7f) v = .7f + .3f * (1 - (float)Math.Exp(-(v - .7f) / .3f)) / (1 - (float)Math.Exp(-(Math.Max(top, 1f) - .7f) / .3f));
                        o[(y * w + x) * 3 + c] = (byte)Math.Min(255, Math.Max(0, (int)((v <= .0031308f ? 12.92 * v : 1.055 * Math.Pow(v, 1 / 2.4) - .055) * 255 + .5)));
                    }
            }
            return BitmapSource.Create(w, h, 96, 96, PixelFormats.Rgb24, null, o, w * 3);
        }

        /// <summary>The wide picture behind a game, when the PS5 keeps one that can be shown.</summary>
        public static async Task<string> Art(Ftp f, string cache, string title, CancellationToken ct)
        {
            if (!Games.Id.IsMatch(title ?? "")) throw new UserError("That is not a game this app knows.");
            List<FtpEntry> l; try { l = await f.List("/user/appmeta/" + title, ct).ConfigureAwait(false); } catch (FtpError) { return null; }
            foreach (var e in l.Where(e => !e.dir && Regex.IsMatch(e.name, @"^pic\d.*\.(png|jpe?g)$") && e.size > 0 && e.size < 60_000_000).OrderBy(e => e.name))
                try { return await Picture(f, cache, "/user/appmeta/" + title + "/" + e.name, e.size, e.mtime, 1600, ct).ConfigureAwait(false); } catch (UserError e2) when (!(e2 is LinkError)) { }
            return null;
        }

        /// <summary>Keeps the picture cache from growing without end.</summary>
        public static void Trim(string cache)
        {
            try { if (!Directory.Exists(cache)) return; long n = 0; foreach (var f in new DirectoryInfo(cache).GetFiles().OrderByDescending(f => f.LastWriteTimeUtc)) if ((n += f.Length) > 600_000_000 || f.Name.EndsWith(".tmp")) f.Delete(); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        }
    }

    public class GamePart { public string what, path, where; public long size; public int files; }

    /// <summary>Where a game lives and how much room it takes.</summary>
    public static class GameSize
    {
        public static async Task<List<GamePart>> Of(Ftp f, string id, CancellationToken ct)
        {
            if (!Games.Id.IsMatch(id ?? "")) throw new UserError("That is not a game this app knows.");
            var o = new List<GamePart>(); HashSet<string> drives; try { drives = new HashSet<string>((await f.List("/mnt", ct).ConfigureAwait(false)).Where(e => e.dir).Select(e => e.name)); } catch (FtpError) { drives = new HashSet<string>(); }
            async Task Add(string what, string where, string path)
            {
                try { var w = (await f.Walk(path, ct).ConfigureAwait(false)).Where(x => !x.e.dir).ToList(); if (w.Count > 0) o.Add(new GamePart { what = what, where = where, path = path, size = w.Sum(x => x.e.size), files = w.Count }); } catch (FtpError) { }
            }
            var homes = new List<(string root, string where)> { ("/user", "Internal storage") }; homes.AddRange(drives.Where(d => Regex.IsMatch(d, @"^ext\d+$")).OrderBy(d => d).Select(d => ("/mnt/" + d + "/user", "Extended storage")));
            foreach (var (r, w) in homes) { await Add("Game", w, $"{r}/app/{id}").ConfigureAwait(false); await Add("Update", w, $"{r}/patch/{id}").ConfigureAwait(false); await Add("Add-ons", w, $"{r}/addcont/{id}").ConfigureAwait(false); }
            var dumps = new List<(string root, string where)> { ("/data/homebrew", "Internal storage"), ("/data/etaHEN/games", "Internal storage") }; dumps.AddRange(drives.Where(d => Regex.IsMatch(d, @"^(usb|ext)\d+$")).OrderBy(d => d).Select(d => ("/mnt/" + d + "/homebrew", d.StartsWith("usb") ? "USB drive" : "Extended storage")));
            foreach (var (r, w) in dumps) await Add("Folder", w, $"{r}/{id}").ConfigureAwait(false);
            return o;
        }
    }
}
