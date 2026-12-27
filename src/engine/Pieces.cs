using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace XyraL.Toolbox.Engine
{
    /// <summary>One file of a split package. "want" is the size it has to have.</summary>
    public class Piece { public int n; public string name; public long size, want; public bool here, ok; }

    /// <summary>
    /// A big PS4 package that was cut into NAME_0.pkg, NAME_1.pkg and so on. The pieces are plain cuts, so one after
    /// another they are the package. The first one says how big the whole is, which tells what is missing.
    /// </summary>
    public class PieceSet
    {
        const long Mega = 1 << 20, Usual = 1L << 32;
        public string name, contentId, titleId; public long total; public bool whole; public List<Piece> pieces = new List<Piece>();
        string _dir;
        string At(Piece p) => Path.Combine(_dir, p.name);
        internal string First => At(pieces[0]);

        static byte[] Start(string file, int n)
        {
            using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) { var b = new byte[n]; int d = 0, k; while (d < n && (k = s.Read(b, d, n - d)) > 0) d += k; return b; }
        }
        static bool Cnt(byte[] b) => b[0] == 0x7F && b[1] == 'C' && b[2] == 'N' && b[3] == 'T';

        /// <summary>The set that this file is a piece of. Null when it is a package by itself.</summary>
        public static PieceSet Find(string path)
        {
            var f = new FileInfo(path); var m = Regex.Match(f.Name, @"^(.+)_(\d{1,3})\.pkg$", RegexOptions.IgnoreCase); if (!m.Success || !f.Exists) return null;
            var stem = m.Groups[1].Value; var nr = int.Parse(m.Groups[2].Value); string Name(int n) => $"{stem}_{n}.pkg";
            if (nr > 0 && Cnt(Start(f.FullName, 4))) return null; // a whole package that only has a number in its name
            var first = new FileInfo(Path.Combine(f.DirectoryName, Name(0)));
            if (!first.Exists) throw new UserError($"{f.Name} is one piece of a bigger package, and the first piece is not in the same folder. Put all pieces in one folder and keep their names. The first one is called {Name(0)}.");
            var h = Start(first.FullName, 0x440); if (!Cnt(h)) { if (nr == 0) return null; throw new UserError($"{first.Name} is not the start of a PS4 package, so these pieces can't be joined."); }
            long total = 0; for (var i = 0; i < 8; i++) total = total << 8 | h[0x430 + i];
            if (total <= first.Length || total > 1L << 40) return null;

            // Every piece but the last has the same size. One that is still short must not decide which size that is.
            var there = Directory.GetFiles(f.DirectoryName, "*.pkg").Select(x => new FileInfo(x)).Where(x => Regex.IsMatch(x.Name, "^" + Regex.Escape(stem) + @"_(0|[1-9]\d{0,2})\.pkg$", RegexOptions.IgnoreCase)).ToList();
            var unit = there.Max(x => x.Length); if (unit < Mega || unit % Mega != 0) unit = Usual; if (unit >= total) unit = Usual; if (unit >= total) return null;
            var count = (total + unit - 1) / unit; if (count > 999) throw new UserError($"{first.Name} is not complete. Download it again.");
            var id = Encoding.ASCII.GetString(h, 0x40, 36); if (!Regex.IsMatch(id, @"^[A-Z]{2}\d{4}-[A-Z]{4}\d{5}_\d\d-[A-Z0-9]{16}$")) id = null;
            var r = new PieceSet { _dir = f.DirectoryName, name = stem + ".pkg", total = total, contentId = id, titleId = id?.Substring(7, 9) };
            for (var n = 0; n < count; n++)
            {
                var x = there.FirstOrDefault(y => string.Equals(y.Name, Name(n), StringComparison.OrdinalIgnoreCase)); var p = new Piece { n = n, name = Name(n), here = x != null, size = x?.Length ?? 0, want = n < count - 1 ? unit : total - unit * (count - 1) };
                p.ok = p.here && p.size == p.want && (n == 0 || !Cnt(Start(x.FullName, 4))); r.pieces.Add(p);
            }
            r.whole = r.pieces.All(p => p.ok); return r;
        }

        public void Check()
        {
            if (whole) return; var no = pieces.Where(p => !p.here).Select(p => p.name).ToList();
            throw new UserError(no.Count > 0 ? $"Not all pieces are there. Missing: {string.Join(", ", no)}." : $"{pieces.First(p => !p.ok).name} is not complete, or it is another file. Download it again.");
        }

        public Stream Open() { Check(); return new Reader(pieces.Select(At).ToArray(), pieces.Select(p => p.want).ToArray()); }

        /// <summary>Writes all pieces into one file. The pieces stay, and the new file gets its name only when it is complete.</summary>
        public string Join(string to, Action<string, long, long> progress, CancellationToken ct)
        {
            Check(); to = Path.GetFullPath(to); if (pieces.Any(p => string.Equals(Path.GetFullPath(At(p)), to, StringComparison.OrdinalIgnoreCase))) throw new UserError("That is one of the pieces. Pick another name for the joined file.");
            if (!to.StartsWith("\\\\"))
            {
                var d = new DriveInfo(Path.GetPathRoot(to)); if (!d.IsReady) throw new UserError($"Drive {d.Name.TrimEnd('\\')} is not ready.");
                if (d.DriveFormat.StartsWith("FAT", StringComparison.OrdinalIgnoreCase) && total >= Usual) throw new UserError($"Drive {d.Name.TrimEnd('\\')} is formatted as FAT32, which can't hold a file over 4 GB. Pick another drive, or use one that is formatted as exFAT.");
                if (d.AvailableFreeSpace < total) throw new UserError($"The joined file needs {total / 1e9:0.0} GB, and drive {d.Name.TrimEnd('\\')} has {d.AvailableFreeSpace / 1e9:0.0} GB free.");
            }
            var tmp = to + ".part"; var done = false;
            try
            {
                using (var i = Open()) using (var o = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
                {
                    var b = new byte[4 << 20]; long at = 0; int n;
                    while ((n = i.Read(b, 0, b.Length)) > 0) { ct.ThrowIfCancellationRequested(); o.Write(b, 0, n); progress(name, at += n, total); }
                    if (at != total) throw new UserError("A piece changed while it was read, so nothing was kept. Try again when all downloads are done.");
                    o.Flush(true);
                }
                if (File.Exists(to)) File.Delete(to); File.Move(tmp, to); done = true; return to;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { throw new UserError("The joined file could not be written. " + e.Message); }
            finally { if (!done) try { File.Delete(tmp); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { } }
        }

        /// <summary>Reads the pieces as if they were one file.</summary>
        class Reader : Stream
        {
            readonly string[] _f; readonly long[] _from; readonly long _len; FileStream _s; int _i = -1; long _at;
            public Reader(string[] files, long[] sizes) { _f = files; _from = new long[files.Length]; for (var i = 0; i < files.Length; i++) { _from[i] = _len; _len += sizes[i]; } }
            public override int Read(byte[] b, int o, int n)
            {
                if (_at >= _len || n <= 0) return 0; var i = Array.BinarySearch(_from, _at); if (i < 0) i = ~i - 1;
                if (i != _i) { _s?.Dispose(); _s = null; _s = new FileStream(_f[i], FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 18, FileOptions.SequentialScan); _i = i; }
                var end = i + 1 < _from.Length ? _from[i + 1] : _len; _s.Position = _at - _from[i]; var k = _s.Read(b, o, (int)Math.Min(n, end - _at)); _at += k; return k;
            }
            public override long Position { get => _at; set => _at = value; }
            public override long Length => _len;
            public override bool CanRead => true; public override bool CanSeek => true; public override bool CanWrite => false;
            public override long Seek(long o, SeekOrigin w) => _at = w == SeekOrigin.Begin ? o : w == SeekOrigin.Current ? _at + o : _len + o;
            public override void Flush() { } public override void SetLength(long v) => throw new NotSupportedException(); public override void Write(byte[] b, int o, int n) => throw new NotSupportedException();
            protected override void Dispose(bool d) { if (d) _s?.Dispose(); base.Dispose(d); }
        }
    }
}
