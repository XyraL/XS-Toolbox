using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using XyraL.Toolbox.Engine;

namespace XyraL.Toolbox
{
    /// <summary>What the page can ask the app to do. Each entry checks its own input, because names in it come from the PS5 and the internet.</summary>
    public class Bridge : IDisposable
    {
        delegate Task<object> Do(JObject a, CancellationToken ct);
        readonly Dictionary<string, Do> _do; readonly MainForm _form; readonly string _start;
        readonly ConcurrentDictionary<string, CancellationTokenSource> _jobs = new ConcurrentDictionary<string, CancellationTokenSource>();
        readonly Web _web; readonly Community _community; JObject _set, _lib; Ftp _browse, _move, _side; string _ftpAt; LineStream _klog, _shell; readonly Copies _copies;
        readonly Folders _boot; Ftp _pay; JObject _known; readonly object _lock = new object(); int _busy; readonly byte[] _key; readonly Running _running = new Running(); readonly Themes _themes = new Themes(Program.Home); public string ThemeFile(string id, string rel) => _themes.Find(id, rel); readonly Diary _diary = new Diary(Program.Home, Path.Combine(Program.Docs, "Crash reports")); readonly Watcher _watch; FileStream _rec; readonly Play _play = new Play(Program.Home); readonly Discord _discord; readonly Addons _addons = new Addons(Program.Home);
        public int Busy => _busy; public bool Copying => _copies.Running; public bool Playing => _play.Playing;

        static string SetFile => Path.Combine(Program.Home, "settings.json");
        static string LibFile => Path.Combine(Program.Home, "payloads.json");
        static string PayloadDir => Path.Combine(Program.Home, "payloads");
        static string SaveDir => Path.Combine(Program.Docs, "Save backups");
        static string LookDir => Path.Combine(Program.Docs, "Looks");
        static string LogDir => Path.Combine(Program.Docs, "Logs");
        static string ShotCache => Path.Combine(Program.Home, "shots");
        static string PicDir => Path.Combine(Program.Home, "pics");
        static string SharedDir => Path.Combine(Program.Docs, "From the community");
        static string ShotDir => Path.Combine(DownDir, "Captures");
        static string ListDir => Path.Combine(Program.Docs, "Start-up lists");
        static string KnownFile => Path.Combine(Program.Home, "known.json");
        static string DownDir => Path.Combine(Program.Docs, "From PS5");

        static JObject Read(string f)
        {
            try { return File.Exists(f) ? JObject.Parse(File.ReadAllText(f)) : new JObject(); }
            catch (JsonException) { File.Copy(f, f + ".broken", true); return new JObject(); }
        }

        public Bridge(MainForm form, string file)
        {
            _form = form; _start = file; _web = new Web(Path.Combine(Program.Home, "web")); _community = new Community(_web, PicDir); _set = Read(SetFile); _lib = Read(LibFile); _known = Read(KnownFile); _boot = new Folders(Program.Home);
            Task.Run(() => { Media.Trim(ShotCache); Media.Trim(PicDir); }); _key = Helper.Key(Path.Combine(Program.Home, "helper.key"));
            _discord = new Discord((state, who) => Emit("discord", new { state, who }));
            _watch = new Watcher((id, files, why) => Emit("watched", new { id, files, why }));
            _copies = new Copies(Path.Combine(Program.Home, "copies"), () => FtpPort, () => ShellPort, (ip, ct) => Helper.Open(ip, HelperPort, _key, ct), Emit, on => form.StayAwake(on || _play.Playing, _play.Playing));
            _do = new Dictionary<string, Do>
            {
                ["init"] = (a, ct) => R(new { version = Program.Version, helper = Helper.Version, settings = _set, library = _lib, known = _known, start = _start, addons = _addons.All(), folders = new { saves = SaveDir, looks = LookDir, down = DownDir, shots = ShotDir } }),
                ["settings"] = (a, ct) => { _set = (JObject)a["settings"]; Files.WriteAtomic(SetFile, _set.ToString()); return R(true); },
                ["cancel"] = (a, ct) => { if (_jobs.TryGetValue(S(a, "job"), out var c)) c.Cancel(); return R(true); },
                ["window"] = (a, ct) =>
                {
                    switch (S(a, "do"))
                    {
                        case "min": _form.WindowState = FormWindowState.Minimized; break;
                        case "max": _form.WindowState = _form.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; break;
                        case "full": _form.Full(true); break;
                        case "unfull": _form.Full(false); break;
                        case "close": _form.BeginInvoke((Action)_form.Close); break;
                    }
                    return R(true);
                },
                ["url"] = (a, ct) => { MainForm.Open(S(a, "url")); return R(true); },
                ["folder"] = (a, ct) =>
                {
                    var d = S(a, "which") == "saves" ? SaveDir : S(a, "which") == "looks" ? LookDir : S(a, "which") == "logs" ? LogDir : S(a, "which") == "payloads" ? PayloadDir : S(a, "which") == "lists" ? ListDir : S(a, "which") == "shots" ? ShotDir : S(a, "which") == "crashes" ? Path.Combine(Program.Docs, "Crash reports") : DownDir;
                    Directory.CreateDirectory(d); Process.Start("explorer.exe", "\"" + d + "\""); return R(true);
                },
                ["pick"] = (a, ct) =>
                {
                    using (var d = new OpenFileDialog { Multiselect = (bool?)a["many"] ?? false, Filter = S(a, "filter") ?? "All files|*.*", Title = S(a, "title") })
                        return R(d.ShowDialog(_form) == DialogResult.OK ? d.FileNames : new string[0]);
                },
                ["saveAs"] = (a, ct) =>
                {
                    using (var d = new SaveFileDialog { Filter = S(a, "filter") ?? "All files|*.*", Title = S(a, "title"), FileName = S(a, "name"), OverwritePrompt = true })
                        return R(d.ShowDialog(_form) == DialogResult.OK ? d.FileName : null);
                },
                ["pickFolder"] = (a, ct) =>
                {
                    using (var d = new FolderBrowserDialog { Description = S(a, "title"), ShowNewFolderButton = true })
                        return R(d.ShowDialog(_form) == DialogResult.OK ? d.SelectedPath : null);
                },
                ["dropped"] = (a, ct) => R(((JArray)a["paths"]).Select(p => (string)p).Where(p => File.Exists(p) || Directory.Exists(p)).Select(p => new { path = p, dir = Directory.Exists(p) })),

                // The console
                ["find"] = async (a, ct) => await Discovery.Find(new[] { FtpPort, LoaderPort }, t => Emit("finding", t), ct),
                ["checkIp"] = (a, ct) => R(Net.CheckIp(S(a, "ip"))),
                ["status"] = Status,
                ["ports"] = async (a, ct) =>
                {
                    var ip = Ip(); var l = a["ports"].Select(p => (int)p).ToArray();
                    var r = await Task.WhenAll(l.Select(p => Net.IsOpen(ip, p, 900, ct))); return l.Where((p, i) => r[i]).ToArray();
                },
                ["panel"] = (a, ct) => { new PanelForm(_form, S(a, "title"), Ip(), (int)a["port"]).Show(_form); return R(true); },

                // Sending
                ["inspect"] = (a, ct) => Task.Run(() => Payload.Inspect(S(a, "path"))),
                ["send"] = Send,

                // Payloads
                ["catalog"] = async (a, ct) => await _web.Payloads(B(a, "force"), ct),
                ["menus"] = async (a, ct) => await _web.MenuList(B(a, "force"), ct),
                ["release"] = async (a, ct) => await _web.Release(S(a, "repo"), S(a, "pattern"), B(a, "force"), ct),
                ["get"] = Get,
                ["community"] = async (a, ct) => await _community.All(B(a, "force"), ct),
                ["communityItem"] = async (a, ct) => await _community.One((long)a["id"], B(a, "force"), ct),
                ["communityPic"] = async (a, ct) => await _community.Picked(S(a, "id"), ct),
                ["communityGet"] = GetShared,
                ["forget"] = (a, ct) =>
                {
                    var id = S(a, "id"); if (_lib[id] == null) return R(_lib);
                    var d = Path.Combine(PayloadDir, Files.SafeName(id)); if (Directory.Exists(d)) Directory.Delete(d, true);
                    _lib.Remove(id); Files.WriteAtomic(LibFile, _lib.ToString()); return R(_lib);
                },

                // Payloads that live on the PS5, and what starts by itself
                ["known"] = (a, ct) => { lock (_lock) { foreach (var x in ((JObject)a["add"]).Properties()) if (Regex.IsMatch(x.Name, "^[0-9a-f]{64}$")) _known[x.Name] = x.Value; Files.WriteAtomic(KnownFile, _known.ToString(Formatting.None)); } return R(true); },
                ["version"] = async (a, ct) => await _web.VersionOf(S(a, "repo"), S(a, "sha"), ct),
                ["boot"] = Boot,
                ["bootRuns"] = async (a, ct) => { var ip = Ip(); if (await Net.IsOpen(ip, MgrPort, 900, ct)) using (var m = Mgr()) return await m.Running(ct); if (await Net.IsOpen(ip, ShellPort, 900, ct)) return (await PsShell.Procs(ip, ShellPort, ct)).Where(p => p.can && p.title == null); return null; },
                ["bootEnd"] = async (a, ct) => { if (await Net.IsOpen(Ip(), MgrPort, 900, ct)) using (var m = Mgr()) await m.End((int)a["pid"], S(a, "name"), ct); else await PsShell.End(Ip(), ShellPort, (int)a["pid"], S(a, "name"), ct); return true; },
                ["mgrNewer"] = async (a, ct) => { using (var m = Mgr()) return await m.Newer(a["ids"].Select(x => (string)x), ct); },
                ["mgrUpdate"] = async (a, ct) => { using (var m = Mgr()) return await m.Update(S(a, "key"), ct); },
                ["bootPut"] = async (a, ct) =>
                {
                    var p = P(a); var b = await Task.Run(() => FromPc(a)); var name = S(a, "name");
                    if (S(a, "dir") == null) { using (var m = Mgr()) await m.Give(name, b, S(a, "key"), ct); return true; }
                    using (var h = await Try(ct)) await _boot.Put(Y(), h, Ip(), Folders.GoodDir(S(a, "dir")) + "/" + Folders.GoodName(name), b, S(a, "was"), n => p(name, n, b.Length), ct); return true;
                },
                ["bootDrop"] = async (a, ct) => { if (S(a, "key") != null) { using (var m = Mgr()) await m.Delete(S(a, "key"), ct); } else await _boot.Remove(Y(), Ip(), S(a, "path"), S(a, "was"), ct); return true; },
                ["bootBack"] = async (a, ct) => { using (var h = await Try(ct)) await _boot.Back(Y(), h, Ip(), S(a, "path"), S(a, "sha"), S(a, "was"), ct); return true; },
                ["bootRun"] = async (a, ct) =>
                {
                    if (S(a, "key") != null) { using (var m = Mgr()) await m.Start(S(a, "key"), ct); return true; }
                    var p = P(a); var label = S(a, "label"); var b = await Folders.Fetch(Y(), PsPath.Clean(S(a, "path")), ct);
                    var refused = await Loader.Send(Ip(), LoaderPort, b, (x, y) => p(label, x, y), t => Emit("output", new { label, text = t }), ct); if (refused != null) throw new UserError("The ELF loader refused the file. It said: " + Regex.Replace(refused, @"^\[elfldr\.elf\]\s*", "")); return true;
                },
                ["bootSave"] = async (a, ct) =>
                {
                    string old; if (S(a, "dir") == null) { using (var m = Mgr()) old = await m.Save(S(a, "before") ?? "", S(a, "text") ?? "", B(a, "enabled"), (int?)a["delay"] ?? 0, ct); old = old.Replace(",", "\n"); }
                    else using (var h = await Try(ct)) old = await _boot.Save(Y(), h, S(a, "dir"), S(a, "before"), S(a, "text"), ct);
                    OldLists.Keep(ListDir, S(a, "place"), old); return true;
                },
                ["oldLists"] = (a, ct) => Task.Run(() => OldLists.All(ListDir)),

                // Files on the PS5
                ["ls"] = async (a, ct) => await F().List(S(a, "path"), ct),
                ["mkdir"] = async (a, ct) => { await F().MakeDir(W(a, "path"), ct); return true; },
                ["rename"] = async (a, ct) => { await F().Rename(W(a, "from"), W(a, "to"), ct); return true; },
                ["measure"] = async (a, ct) => { List<(string rel, FtpEntry e)> w = null; using (var h = await Try(ct)) if (h != null) try { w = await h.Walk(PsPath.Clean(S(a, "path"))); } catch (UserError) { } w = w ?? await F().Walk(S(a, "path"), ct); return new { files = w.Count(x => !x.e.dir), size = w.Where(x => !x.e.dir).Sum(x => x.e.size) }; },
                ["rm"] = Remove,
                ["copy"] = (a, ct) => R(Copy(a)),
                ["copies"] = (a, ct) => R(_copies.All()),
                ["copyDo"] = (a, ct) => { if (S(a, "id") == null) _copies.DoAll(S(a, "do")); else _copies.Do(S(a, "id"), S(a, "do")); return R(true); },
                ["showFile"] = (a, ct) => { var f = Path.GetFullPath(S(a, "path")); if (File.Exists(f) || Directory.Exists(f)) Process.Start("explorer.exe", "/select,\"" + f + "\""); return R(true); },

                // The console and its games, through the shell
                ["info"] = async (a, ct) => await PsShell.Info(Ip(), ShellPort, ct),
                ["launch"] = async (a, ct) => { await PsShell.Launch(Ip(), ShellPort, S(a, "title"), ct); return true; },
                ["close"] = async (a, ct) => { await PsShell.Close(Ip(), ShellPort, S(a, "title"), ct); return true; },
                ["rest"] = async (a, ct) => { using (var h = await Try(ct)) if (h != null) { await Power(h, 1); return true; } await PsShell.Rest(Ip(), ShellPort, ct); return true; },
                ["procs"] = async (a, ct) => await PsShell.Procs(Ip(), ShellPort, ct),
                ["end"] = async (a, ct) => { await PsShell.End(Ip(), ShellPort, (int)a["pid"], S(a, "name"), ct); return true; },
                ["notify"] = async (a, ct) => { await PsShell.Notify(Ip(), ShellPort, S(a, "text"), ct); return true; },
                ["browse"] = async (a, ct) => { await PsShell.Browse(Ip(), ShellPort, S(a, "url"), ct); return true; },
                ["pkgInfo"] = (a, ct) => Task.Run(() => (object)PkgHost.Inspect(S(a, "path"))),
                ["join"] = async (a, ct) =>
                {
                    var p = P(a); _form.StayAwake(true);
                    try { return await Task.Run(() => (PieceSet.Find(S(a, "path")) ?? throw new UserError("That is already one whole package.")).Join(S(a, "to"), p, ct)); } finally { if (!Copying && !Playing) _form.StayAwake(false); }
                },
                ["install"] = async (a, ct) => { _form.StayAwake(true); try { using (var h = await Try(ct)) return await PkgHost.Install(Ip(), ShellPort, h, S(a, "path"), P(a), t => Emit("hint", t), ct); } finally { if (!Copying && !Playing) _form.StayAwake(false); } },

                // Our own helper
                ["helperStart"] = async (a, ct) =>
                {
                    var p = P(a); var refused = await Loader.Send(Ip(), LoaderPort, Helper.Elf(_key), (x, y) => p("XyraL Helper", x, y), t => Emit("output", new { label = "XyraL Helper", text = t }), ct);
                    if (refused != null) throw new UserError("The ELF loader refused the helper. It said: " + Regex.Replace(refused, @"^\[elfldr\.elf\]\s*", ""));
                    for (int i = 0; i < 24; i++) { await Task.Delay(500, ct); using (var h = await Try(ct)) if (h != null && (string)(await h.Info())["version"] == Helper.Version) return true; }
                    throw new UserError("The helper was sent, but it does not answer. Look at the PS5 for a message, and at the Logs tab.");
                },
                ["helperStop"] = async (a, ct) => { using (var h = await H(ct)) await h.Ask(Helper.QUIT, null); return true; },
                ["fan"] = async (a, ct) => { using (var h = await H(ct)) return JObject.Parse(Encoding.UTF8.GetString(await h.Ask(Helper.FAN, null, (uint)(int)a["target"]))); },
                ["power"] = async (a, ct) => { using (var h = await H(ct)) await Power(h, S(a, "do") == "restart" ? (byte)2 : S(a, "do") == "off" ? (byte)3 : throw new UserError("Unknown request.")); return true; },
                ["relocate"] = async (a, ct) => { var p = P(a); using (var h = await H(ct)) await h.Ask(B(a, "move") ? Helper.MOVE : Helper.COPY, (n, at, of) => p(n, at, of), B(a, "move") ? PsPath.Writable(S(a, "from"), false) : PsPath.Clean(S(a, "from")), PsPath.Writable(S(a, "to"), false)); return true; },
                ["unzip"] = async (a, ct) =>
                {
                    var p = P(a); using (var h = await H(ct))
                    { var r = Encoding.UTF8.GetString(await h.Ask(Helper.UNZIP, (n, at, of) => p(n, at, of), PsPath.Clean(S(a, "from")), PsPath.Writable(S(a, "to"), false))).Split(new[] { '\n' }, 2); return new { skipped = int.Parse(r[0]), path = r[1] }; }
                },

                // Pictures, sizes and searching
                ["captures"] = async (a, ct) => await Media.List(Q(), ct),
                ["picture"] = async (a, ct) => await Media.Picture(Q(), ShotCache, S(a, "path"), (long)a["size"], (long?)a["mtime"] ?? 0, B(a, "small") ? 480 : 3840, ct),
                ["savePicture"] = async (a, ct) =>
                {
                    var n = await Media.Picture(Q(), ShotCache, S(a, "path"), (long)a["size"], (long?)a["mtime"] ?? 0, 3840, ct); Directory.CreateDirectory(ShotDir);
                    var b = Files.SafeName(Path.GetFileNameWithoutExtension(PsPath.Name(S(a, "path")))); var to = Path.Combine(ShotDir, b + ".jpg"); for (int k = 2; File.Exists(to); k++) to = Path.Combine(ShotDir, $"{b} ({k}).jpg");
                    File.Copy(Path.Combine(ShotCache, n), to); return to;
                },
                ["dropCaptures"] = async (a, ct) =>
                {
                    // One after another: each is copied first when that is wanted, and only deleted when its copy is complete.
                    // With the helper the PS5 deletes it by itself, and its gallery knows. "plain" only takes the file away.
                    var l = ((JArray)a["items"]).Select(x => (path: Media.Mine((string)x["path"]), size: (long)x["size"])).ToList(); var keep = B(a, "keep"); var p = P(a); var gone = new List<string>(); var kept = new List<string>(); var bad = new List<string>(); string why = null; string refused = null;
                    long all = keep ? l.Sum(x => x.size) : l.Count, done = 0;
                    using (var h = B(a, "plain") ? null : await H(ct))
                    foreach (var (path, size) in l)
                    {
                        try
                        {
                            if (keep) { var at = done; kept.Add(await Media.Keep(M(), ShotDir, path, size, n => p(PsPath.Name(path), at + n, all), ct)); }
                            ct.ThrowIfCancellationRequested();
                            if (h == null) await M().Delete(path, ct);
                            else { var code = BitConverter.ToUInt32(await h.Ask(Helper.FORGET, null, path), 0); if (code != 0) { refused = $"0x{code:X8}"; throw new UserError($"The PS5 refused to delete it ({refused})."); } }
                            gone.Add(path);
                        }
                        catch (UserError e) { bad.Add(path); why = e.Message; if (e is LinkError || refused != null) break; }
                        catch (OperationCanceledException) { break; }
                        done += keep ? size : 1; p(PsPath.Name(path), done, all);
                    }
                    return new { gone, kept, bad, why, refused, left = l.Count - gone.Count - bad.Count };
                },
                ["remote"] = async (a, ct) =>
                {
                    var c = await Me(ct); return new { link = _play.Linked(Ip(), c?.id), online = c != null, resting = c?.standby ?? false, playing = _play.Playing, wait = _play.Wait(Ip()) };
                },
                ["remoteLook"] = async (a, ct) => { using (var h = await H(ct)) { var o = await Rp(h, 0); o.Remove("pin"); o["id"] = (string)o["id"] != ""; return o; } },
                ["remoteLink"] = async (a, ct) =>
                {
                    using (var h = await H(ct))
                    {
                        var o = await Rp(h, (byte)(B(a, "on") ? 1 : 0)); var id = (string)o["id"]; if (id == "") throw new UserError("The user on the PS5 has no account ID, and Remote Play needs one."); var acc = Enumerable.Range(0, 8).Select(i => Convert.ToByte(id.Substring(i * 2, 2), 16)).ToArray();
                        var typed = Regex.Replace(S(a, "pin") ?? "", @"\s", ""); if (typed != "" && !Regex.IsMatch(typed, @"^\d{8}$")) throw new UserError("The code has 8 digits.");
                        try
                        {
                            for (int n = 0; n < 3; n++)
                            {
                                if (n > 0) await Task.Delay(2000, ct);
                                if (await _play.Pair(PlayHost(), Ip(), acc, (string)o["name"], typed != "" ? typed : ((int)(await Rp(h, 2))["pin"]).ToString("D8"), ct) == "linked") return true;
                                if (typed != "") throw new UserError("The PS5 wants a new code. Close Link Device on the PS5, open it again, and type the new one.");
                            }
                            throw new UserError("The PS5 did not take a code three times in a row. Open Link Device on the PS5 and type its code here instead.");
                        }
                        finally { if (typed == "") try { await Rp(h, 3); } catch (UserError) { } }
                    }
                },
                ["remoteForget"] = async (a, ct) => { _play.Forget(Ip(), (await Me(ct))?.id); return true; },
                ["remotePlay"] = async (a, ct) =>
                {
                    var c = await Me(ct); _play.Start(PlayHost(), Ip(), c?.id, (JObject)a["how"], o => Emit("remote", o), _form.PostText, () => { _form.StayAwake(Copying); Emit("remoteOver", null); }); _form.StayAwake(true, true); return true;
                },
                ["remoteWake"] = async (a, ct) => { await _play.Wake(PlayHost(), Ip(), (await Me(ct))?.id, ct); return true; },
                ["remoteTell"] = (a, ct) => { _play.Tell((JObject)a["say"]); return R(true); },
                ["remoteStop"] = (a, ct) => { _play.Stop(); return R(true); },
                ["remoteLog"] = (a, ct) => R(_play.Log),
                // A recording comes in parts while it runs, into one new file that this app names itself.
                ["recOn"] = (a, ct) => { _rec?.Dispose(); Directory.CreateDirectory(ShotDir); _rec = new FileStream(Path.Combine(ShotDir, "Remote play " + DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss") + (B(a, "mp4") ? ".mp4" : ".webm")), FileMode.CreateNew); return R(_rec.Name); },
                ["recAdd"] = async (a, ct) => { if (_rec == null) return false; var b = Convert.FromBase64String(S(a, "data")); await _rec.WriteAsync(b, 0, b.Length); return true; },
                ["recOff"] = (a, ct) => { var n = _rec?.Name; _rec?.Dispose(); _rec = null; return R(n); },
                ["shot"] = (a, ct) =>
                {
                    var b = Convert.FromBase64String(S(a, "data")); Directory.CreateDirectory(ShotDir); var f = Path.Combine(ShotDir, "Remote play " + DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss.fff") + ".png"); File.WriteAllBytes(f, b); return R(f);
                },
                ["usage"] = async (a, ct) =>
                {
                    var p = P(a); using (var h = await Try(ct)) return await Usage.Read(Q(), async d => { if (h != null) try { var w = await h.Walk(d); if (w != null) return w; } catch (UserError e) when (!(e is LinkError)) { } return await Q().Walk(d, ct); }, p, ct);
                },
                ["play"] = async (a, ct) =>
                {
                    var from = PsPath.Clean(S(a, "path")); if (!from.StartsWith(Media.Root) || !Regex.IsMatch(from, @"\.(mp4|webm)$", RegexOptions.IgnoreCase)) throw new UserError("That is not a clip.");
                    Directory.CreateDirectory(ShotDir); var to = Path.Combine(ShotDir, Files.SafeName(PsPath.Name(from))); var size = (long)a["size"]; var p = P(a);
                    if (!File.Exists(to) || new FileInfo(to).Length != size)
                    {
                        for (int k = 2; File.Exists(to); k++) to = Path.Combine(ShotDir, Files.SafeName($"{Path.GetFileNameWithoutExtension(from)} ({k}){Path.GetExtension(from)}"));
                        try { using (var o = File.Create(to + ".part")) await M().Get(from, o, n => p(PsPath.Name(from), n, size), ct); File.Move(to + ".part", to); } catch { try { File.Delete(to + ".part"); } catch (IOException) { } throw; }
                    }
                    if (!B(a, "quiet")) Process.Start(new ProcessStartInfo(to) { UseShellExecute = true }); return to;
                },
                ["art"] = async (a, ct) => await Media.Art(Q(), ShotCache, S(a, "title"), ct),
                ["gameSize"] = async (a, ct) => await GameSize.Of(Q(), S(a, "title"), ct),
                ["search"] = async (a, ct) =>
                {
                    var o = new List<object>(); var word = S(a, "word").Trim(); if (word.Length < 2) throw new UserError("Type at least two letters."); var todo = new Queue<string>(new[] { PsPath.Clean(S(a, "path")) }); var seen = 0; var p = P(a);
                    while (todo.Count > 0 && o.Count < 500 && seen < 20000)
                    {
                        var d = todo.Dequeue(); seen++; p(d, seen, seen + todo.Count); List<FtpEntry> l; try { l = await Q().List(d, ct); } catch (FtpError) { continue; }
                        foreach (var e in l)
                        {
                            if (e.name.IndexOf(word, StringComparison.CurrentCultureIgnoreCase) >= 0) o.Add(new { path = PsPath.Join(d, e.name), e.name, e.dir, e.size, e.mtime });
                            if (e.dir && !Regex.IsMatch(PsPath.Join(d, e.name), "^/(dev|proc|mnt/sandbox)(/|$)")) todo.Enqueue(PsPath.Join(d, e.name));
                        }
                    }
                    return new { found = o, more = todo.Count > 0 };
                },
                ["readText"] = async (a, ct) =>
                {
                    var m = new MemoryStream(); await F().Get(S(a, "path"), m, null, ct, 2_000_000); var b = m.ToArray();
                    if (b.Take(4000).Any(x => x == 0)) throw new UserError("That is not a text file. Download it to open it with another program.");
                    try { return new UTF8Encoding(false, true).GetString(b); } catch (DecoderFallbackException) { throw new UserError("That file has characters this editor would damage. Download it to change it with another program."); }
                },
                ["writeText"] = async (a, ct) => { await F().Put(W(a, "path"), new MemoryStream(new UTF8Encoding(false).GetBytes(S(a, "text") ?? "")), null, ct); return true; },

                // Games and saves
                ["games"] = async (a, ct) => { await Games.Read(M(), Path.Combine(Program.Home, "icons"), g => Emit("game", g), ct); return true; },
                ["saves"] = async (a, ct) => await Saves.List(F(), ct),
                ["backups"] = (a, ct) => Task.Run(() => (object)Saves.Backups(SaveDir)),
                ["backup"] = async (a, ct) => await Saves.Backup(M(), SaveDir, S(a, "user"), S(a, "title"), S(a, "name"), false, P(a), ct),
                ["autoBackup"] = async (a, ct) => await Saves.Automatic(M(), SaveDir, S(a, "user"), S(a, "title"), S(a, "name"), P(a), ct),
                ["restore"] = async (a, ct) =>
                {
                    var t = (string)JObject.Parse(File.ReadAllText(Path.Combine(S(a, "dir"), "backup.json")))["title"];
                    var c = (await Discovery.Query(new[] { System.Net.IPAddress.Parse(Ip()) }, 1500, true, ct)).FirstOrDefault();
                    if ((c?.titleId ?? await _running.Fresh(Ip(), ShellPort, FtpPort, ct)) == t) throw new UserError("That game is running. Close it on the PS5 first, then put the save back. If it is closed already, start the shell on Home and try again.");
                    return new { stay = await Saves.Restore(M(), SaveDir, S(a, "dir"), P(a), ct) };
                },
                ["backupName"] = (a, ct) => { Saves.Name(SaveDir, S(a, "dir"), S(a, "name")); return R(true); },
                // Slots: several saves of one game that the helper keeps on the PS5
                ["slots"] = async (a, ct) => { using (var h = await H(ct)) return await h.Call("saves", null); },
                ["slotDo"] = async (a, ct) =>
                {
                    string what = S(a, "do"), user = S(a, "user") ?? "", title = S(a, "title") ?? "", id = S(a, "id") ?? "", name = Files.OneLine(S(a, "name"), 90) ?? "";
                    if (!Regex.IsMatch(what ?? "", "^(keep|load|rename|delete)$") || !Regex.IsMatch(user, "^[0-9a-fA-F]{8}$") || !Games.Id.IsMatch(title) || what != "keep" && !Regex.IsMatch(id, "^[0-9a-f]{12}$")) throw new UserError("That is not a save this app knows.");
                    if (name == "" && (what == "keep" || what == "rename")) throw new UserError("Give it a name.");
                    var p = P(a); using (var h = await H(ct)) return await h.Call("save", (n, at, of) => p(n, at, of), ("do", what), ("user", user), ("title", title), ("id", id), ("name", name));
                },
                ["openPage"] = async (a, ct) => { using (var h = await H(ct)) await h.Call("open", null); return true; },

                // Logs and shell
                ["klog"] = (a, ct) => Stream(a, "klog", KlogPort, "The system log is not running. Start it with the button, then connect again."),
                ["shell"] = (a, ct) => Stream(a, "shell", ShellPort, "The shell is not running. Start it with the button, then connect again."),
                ["shellSend"] = async (a, ct) => { if (_shell == null) throw new UserError("Connect the shell first."); await _shell.Write(S(a, "text") + "\n"); return true; },
                ["saveText"] = (a, ct) =>
                {
                    using (var d = new SaveFileDialog { FileName = Files.SafeName(S(a, "name")), Filter = "Text file|*.txt" })
                    { if (d.ShowDialog(_form) != DialogResult.OK) return R(false); File.WriteAllText(d.FileName, S(a, "text")); return R(true); }
                },

                // The status on Discord. The page says what to show, and only when the person turned it on.
                ["discord"] = (a, ct) => { var id = S(a, "app"); if (id != null && !Regex.IsMatch(id, @"^\d{15,22}$")) throw new UserError("That is not an app ID from Discord. It is a long number."); _discord.Show(id, a["activity"] as JObject); return R(_discord.State); },

                // Add-ons
                ["addonLook"] = async (a, ct) => { if (S(a, "url") != null) return await _web.Addon(S(a, "url"), ct); var x = await Task.Run(() => _addons.Load(S(a, "path"))); x.Remove("from"); x.Remove("mine"); return x; },
                ["addonPut"] = (a, ct) => { _addons.Save((JObject)a["addon"]); return R(_addons.All()); },
                ["addonDrop"] = (a, ct) => { _addons.Drop(S(a, "id")); return R(_addons.All()); },
                ["addonOut"] = (a, ct) => { _addons.Out(S(a, "id"), S(a, "to")); return R(true); },

                // Watching a file or a folder on this PC
                ["watch"] = (a, ct) => { var l = a["list"].Select(x => ((string)x["id"], Path.GetFullPath((string)x["path"]))).ToList(); return Task.Run(() => (object)_watch.Set(l)); },
                ["inside"] = (a, ct) => { var d = S(a, "path"); if (!Directory.Exists(d)) throw new UserError("That folder is not on this PC any more."); return R(Directory.GetFileSystemEntries(d).Where(x => !Path.GetFileName(x).StartsWith(".") && Path.GetFileName(x) != "node_modules").ToArray()); },
                ["push"] = async (a, ct) =>
                {
                    var root = Path.GetFullPath(S(a, "root")).TrimEnd('\\'); var to = W(a, "to"); var n = 0;
                    foreach (var rel in a["files"].Select(x => (string)x))
                    {
                        var f = Path.GetFullPath(Path.Combine(root, rel)); if (!f.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase)) throw new UserError("That file is not in the folder.");
                        if (!File.Exists(f)) continue; if (new FileInfo(f).Length > 256L << 20) throw new UserError(rel + " is over 256 MB. Copy it in Files, which can go on after a break."); var x = PsPath.Writable(PsPath.Join(to, rel.Replace('\\', '/')), (bool?)_set["unlocked"] ?? false);
                        await Q().MakeDirs(PsPath.Parent(x), ct); using (var s = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) await Q().Put(x, s, null, ct); n++;
                    }
                    return n;
                },

                // What the app writes down, and moving it to another PC
                ["played"] = (a, ct) => { _diary.Played(S(a, "day"), S(a, "title"), S(a, "name"), (int)a["seconds"]); return R(true); },
                ["time"] = (a, ct) => R(_diary.Time()), ["timeClear"] = (a, ct) => { _diary.ClearTime(); return R(true); },
                ["crashSave"] = (a, ct) => R(_diary.SaveCrash(S(a, "game"), S(a, "text"))), ["crashes"] = (a, ct) => R(_diary.Crashes()), ["crash"] = (a, ct) => R(_diary.Crash(S(a, "name"))), ["crashDrop"] = (a, ct) => { _diary.DropCrash(S(a, "name")); return R(true); },
                ["keepSetup"] = (a, ct) =>
                {
                    using (var d = new SaveFileDialog { FileName = "XyraL Toolbox " + DateTime.Now.ToString("yyyy-MM-dd") + ".json", Filter = "Toolbox backup|*.json" })
                    { if (d.ShowDialog(_form) != DialogResult.OK) return R(false); File.WriteAllText(d.FileName, new JObject { ["toolbox"] = Program.Version, ["settings"] = _set, ["time"] = _diary.Time(), ["addons"] = _addons.All() }.ToString()); return R(true); }
                },
                ["readSetup"] = (a, ct) =>
                {
                    JObject o; try { o = JObject.Parse(File.ReadAllText(S(a, "path"))); } catch (JsonException) { throw new UserError("That is not a backup of this app."); }
                    if (o["toolbox"] == null || !(o["settings"] is JObject)) throw new UserError("That is not a backup of this app."); if (!B(a, "use")) return R(new { version = (string)o["toolbox"], setups = (o["settings"]["setups"] as JArray)?.Count ?? 0, consoles = (o["settings"]["consoles"] as JArray)?.Count ?? 0 });
                    File.Copy(SetFile, SetFile + ".before", true); _set = (JObject)o["settings"]; _set.Remove("unlocked"); _set.Remove("watches"); Files.WriteAtomic(SetFile, _set.ToString()); if (o["time"] is JObject t) _diary.SetTime(t); foreach (var x in (o["addons"] as JArray ?? new JArray()).OfType<JObject>()) try { _addons.Save(x); } catch (UserError) { } return R(true);
                },

                // Themes for the PS5 itself
                ["themes"] = (a, ct) => Task.Run(() => (object)_themes.All()),
                ["themeCopy"] = (a, ct) => Task.Run(() => (object)_themes.Copy(S(a, "id"), S(a, "name"))),
                ["themeSave"] = (a, ct) => R(_themes.Save(S(a, "id"), S(a, "name"), S(a, "by"), (JObject)a["settings"])),
                ["themeAdd"] = (a, ct) => Task.Run(() => (object)_themes.Add(S(a, "id"), S(a, "key"), S(a, "name") ?? Path.GetFileName(S(a, "path")), S(a, "path"), S(a, "data") == null ? null : Convert.FromBase64String(S(a, "data")))),
                ["themeOpen"] = (a, ct) => Task.Run(() => (object)_themes.Open(S(a, "path"))),
                ["themeOut"] = (a, ct) => Task.Run(() => { _themes.Pack(S(a, "id"), S(a, "to")); return (object)true; }),
                ["themeDrop"] = (a, ct) => { _themes.Drop(S(a, "id")); return R(true); },
                ["themeState"] = async (a, ct) => await Themes.State(Ip(), ThemePort, ct),
                ["themeSend"] = async (a, ct) => { var p = P(a); return await _themes.Send(S(a, "id"), Ip(), ThemePort, M(), (n, x, y) => p(n, x, y), ct); },
                ["themeUse"] = async (a, ct) => { await Themes.Use(Ip(), ThemePort, S(a, "name"), ct); return true; },
                ["themeOff"] = async (a, ct) => { await Themes.Off(Ip(), ThemePort, M(), ct); return true; },
                ["themeStart"] = async (a, ct) =>
                {
                    var p = P(a); if (B(a, "on")) await Themes.On(M(), ct); var no = await Loader.Send(Ip(), LoaderPort, await Task.Run(() => Themes.Tool()), (x, y) => p("XyraL Themes", x, y), t => Emit("output", new { label = "XyraL Themes", text = t }), ct);
                    if (no != null) throw new UserError("The ELF loader refused the file. It said: " + Files.OneLine(no, 200)); return true;
                },
                ["themeLog"] = async (a, ct) => await Themes.Log(LogDir, M(), ct),

                // Looks
                ["image"] = async (a, ct) =>
                {
                    var b = Convert.FromBase64String(S(a, "data")); if (b.Length > 32_000_000) throw new UserError("That picture came out over 32 MB, which is more than Home Screen Manager takes.");
                    var n = Files.SafeName(S(a, "name")); Directory.CreateDirectory(LookDir); File.WriteAllBytes(Path.Combine(LookDir, n), b);
                    if (!B(a, "send")) return Path.Combine(LookDir, n);
                    const string dir = "/data/homescreenmanager/pictures"; await M().MakeDirs(dir, ct); await M().Put(dir + "/" + n, new MemoryStream(b), null, ct); return dir + "/" + n;
                },
            };
        }

        /// <summary>What the PS5 says about itself, or null when it is quiet.</summary>
        async Task<ConsoleInfo> Me(CancellationToken ct) => (await Discovery.Query(new[] { System.Net.IPAddress.Parse(Ip()) }, 1500, true, ct)).FirstOrDefault();
        static async Task<JObject> Rp(Helper h, byte what) => JObject.Parse(Encoding.UTF8.GetString(await h.Ask(Helper.REMOTE, null, what)));
        string PlayHost() => Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_PLAY") ?? Ip(); // only the tests set this

        static Task<object> R(object o) => Task.FromResult(o);
        static string S(JObject a, string k) => (string)a[k];
        static bool B(JObject a, string k) => (bool?)a[k] ?? false;
        int PortOf(string k, int d) { var p = (int?)_set["ports"]?[k] ?? d; return p > 0 && p < 65536 ? p : d; }
        int FtpPort => PortOf("ftp", 2121); int LoaderPort => PortOf("loader", 9021); int KlogPort => PortOf("klog", 3232); int ShellPort => PortOf("shell", 2323); int HelperPort => PortOf("helper", Helper.DefaultPort);
        int MgrPort => PortOf("manager", PayloadManager.DefaultPort); int ThemePort => PortOf("themes", Themes.DefaultPort); PayloadManager Mgr() => new PayloadManager(Ip(), MgrPort);
        Task<Helper> H(CancellationToken ct) => Helper.Open(Ip(), HelperPort, _key, ct);
        /// <summary>The helper when it runs, and otherwise null.</summary>
        async Task<Helper> Try(CancellationToken ct) { try { return await H(ct); } catch (UserError) { return null; } }
        /// <summary>The network of the PS5 may be gone before the answer is here. That is no error.</summary>
        static async Task Power(Helper h, byte how) { try { await h.Ask(Helper.POWER, null, how); } catch (LinkError) { } }
        async Task<object> Help(string ip, CancellationToken ct)
        {
            try { using (var h = await Helper.Open(ip, HelperPort, _key, ct, 1200)) return await h.Info(); } catch (NotOurs) { return new { other = true }; } catch (UserError) { return null; }
        }
        string Ip() { var i = (string)_set["ip"]; if (string.IsNullOrEmpty(i)) throw new UserError("Pick your PS5 first, at the top right."); return Net.CheckIp(i); }
        string W(JObject a, string k) => PsPath.Writable(S(a, k), (bool?)_set["unlocked"] ?? false);
        void Sync() { var at = Ip() + ":" + FtpPort; if (at == _ftpAt) return; _browse?.Dispose(); _move?.Dispose(); _side?.Dispose(); _pay?.Dispose(); _pay = new Ftp(Ip(), FtpPort) { WantExact = true }; _browse = new Ftp(Ip(), FtpPort); _move = new Ftp(Ip(), FtpPort); _side = new Ftp(Ip(), FtpPort); _ftpAt = at; }
        Ftp F() { lock (_lock) { Sync(); return _browse; } }
        /// <summary>For pictures, sizes and searches, so that they never hold up the folder that is open.</summary>
        Ftp Q() { lock (_lock) { Sync(); return _side; } }
        /// <summary>For payloads that live on the PS5. It takes files exactly as they are.</summary>
        Ftp Y() { lock (_lock) { Sync(); return _pay; } }
        Ftp M() { lock (_lock) { Sync(); return _move; } }

        /// <summary>Progress for one job, a few times a second at most.</summary>
        Action<string, long, long> P(JObject a)
        {
            var job = S(a, "job"); long last = 0;
            return (what, at, of) => { var n = Environment.TickCount & int.MaxValue; if (at < of && Math.Abs(n - last) < 120) return; last = n; Emit("progress", new { job, what, at, of }); };
        }

        async Task<object> Status(JObject a, CancellationToken ct)
        {
            var ip = Ip();
            var q = Discovery.Query(new[] { System.Net.IPAddress.Parse(ip) }, 1200, true, ct); var f = Net.IsOpen(ip, FtpPort, 1200, ct); var u = Help(ip, ct);
            var c = (await q).FirstOrDefault(); var ftp = await f; var help = await u; var on = c != null || ftp || help != null || await Discovery.Ping(ip);
            string id = c?.titleId, name = c?.titleName; bool sees = id != null; if (!sees && on && c?.standby != true) (id, name, sees) = await _running.Now(ip, ShellPort, FtpPort, ftp, ct);
            return new { ip, online = on, ftp, helper = help, name = c?.name, firmware = c?.firmware, titleId = id, titleName = name, sees, standby = c?.standby ?? false, detail = c != null, linked = _play.Linked(ip, c?.id) != null };
        }

        /// <summary>Everything that is kept on the PS5 to be started there. Each part can be missing.</summary>
        async Task<object> Boot(JObject a, CancellationToken ct)
        {
            var ip = Ip(); var f = Net.IsOpen(ip, FtpPort, 1200, ct); var on = await Net.IsOpen(ip, MgrPort, 1200, ct); JObject o = null, mgr = null; string trouble = null;
            if (on) try { using (var m = Mgr()) mgr = await m.Read(ct); } catch (UserError e) { trouble = e.Message; }
            if (await f) using (var h = await Try(ct))
            {
                o = await _boot.Read(Y(), h, ip, ct);
                // It keeps no version for files that were handed to it, so those are told apart by their fingerprint.
                foreach (var x in (mgr?["items"] as JArray ?? new JArray()).Where(x => !(bool)x["repo"] && (string)x["path"] != null && ((string)x["path"]).StartsWith("/data/pldmgr/")))
                    try { var path = PsPath.Clean((string)x["path"]); var e = (await Y().List(PsPath.Parent(path), ct)).FirstOrDefault(y => y.name == PsPath.Name(path)); if (e != null) x["sha"] = await _boot.Sum(Y(), h, ip, path, e.size, e.mtime, ct); } catch (LinkError) { throw; } catch (UserError) { }
            }
            return new { folders = o?["folders"], usb = o?["usb"], mgr, trouble, kept = _boot.Kept(ip) };
        }

        /// <summary>A payload from this PC, and only if it is still the file that was checked.</summary>
        byte[] FromPc(JObject a)
        {
            var l = S(a, "id") == null ? null : _lib[S(a, "id")] ?? throw new UserError("Download it first."); var path = (string)l?["path"] ?? S(a, "path");
            if (!File.Exists(path)) throw new UserError("That file is not on this PC any more. Download it again."); if (new FileInfo(path).Length > 90_000_000) throw new UserError("That file is too big for a payload.");
            var b = File.ReadAllBytes(path); if (b.Length < 64 || b[0] != 0x7f && BitConverter.ToUInt32(b, 0) != 0xEEF51454) throw new UserError("That is not a PS5 payload, so it was not put there.");
            if (l != null && Folders.Sha(b) != (string)l["sha256"]) throw new UserError("The file on this PC has changed since it was downloaded, so it was not used. Download it again."); return b;
        }

        async Task<object> Send(JObject a, CancellationToken ct)
        {
            var path = S(a, "path"); var id = S(a, "id"); var label = S(a, "label") ?? Path.GetFileName(path);
            if (id != null)
            {
                var l = _lib[id] ?? throw new UserError("Download it first."); path = (string)l["path"];
                if (!File.Exists(path)) throw new UserError("The downloaded file is gone. Download it again.");
                if (await Task.Run(() => Files.Sha256(path)) != (string)l["sha256"]) throw new UserError("The file on this PC has changed since it was downloaded, so it was not sent. Download it again.");
            }
            var p = P(a); var refused = await Loader.Send(Ip(), LoaderPort, path, (x, y) => p(label, x, y), t => Emit("output", new { label, text = t }), ct);
            if (refused != null) throw new UserError("The ELF loader refused the file. It said: " + Regex.Replace(refused, @"^\[elfldr\.elf\]\s*", ""));
            return true;
        }

        async Task<object> Get(JObject a, CancellationToken ct)
        {
            var id = S(a, "id"); var p = P(a); var name = S(a, "name");
            var file = Path.Combine(PayloadDir, Files.SafeName(id), Files.SafeName(S(a, "version") ?? "latest"), Files.SafeName(S(a, "file")));
            var sha = await _web.Download(S(a, "url"), file, S(a, "sha256"), (x, y) => p(name, x, y), ct);
            lock (_lock)
            {
                var old = (string)_lib[id]?["path"];
                _lib[id] = new JObject { ["name"] = name, ["version"] = S(a, "version"), ["path"] = file, ["sha256"] = sha, ["checked"] = !string.IsNullOrEmpty(S(a, "sha256")), ["date"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
                Files.WriteAtomic(LibFile, _lib.ToString());
                if (old != null && old != file && Path.GetFullPath(old).StartsWith(Path.GetFullPath(PayloadDir))) try { File.Delete(old); } catch (IOException) { }
            }
            return _lib;
        }

        /// <summary>Downloads something from the community. Payloads go to the other payloads, and the rest into a folder where the person finds it.</summary>
        async Task<object> GetShared(JObject a, CancellationToken ct)
        {
            var id = (long)a["id"]; var key = "c-" + id; string file = null;
            var (c, sha) = await _community.Get(id, x =>
            {
                var name = Files.SafeName((string)x["file"]); var type = (string)x["type"];
                return file = type == "elf" || type == "bin" ? Path.Combine(PayloadDir, key, Files.SafeName((string)x["tag"]), name) : Path.Combine(SharedDir, Files.SafeName((string)x["name"] + " " + (string)x["tag"]), name);
            }, P(a), ct);
            if (file.StartsWith(SharedDir)) Files.FromTheWeb(file, (string)c["repo"]); // so Windows warns before it opens a program, as it does for a browser's download
            lock (_lock)
            {
                var old = (string)_lib[key]?["path"];
                _lib[key] = new JObject { ["name"] = c["name"], ["version"] = c["tag"], ["path"] = file, ["sha256"] = sha, ["checked"] = c["sha256"].Type != JTokenType.Null, ["date"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), ["type"] = c["type"] };
                Files.WriteAtomic(LibFile, _lib.ToString());
                if (old != null && old != file && Path.GetFullPath(old).StartsWith(Path.GetFullPath(PayloadDir))) try { File.Delete(old); } catch (IOException) { }
            }
            return new JObject { ["library"] = _lib, ["path"] = file, ["item"] = c };
        }

        async Task<object> Remove(JObject a, CancellationToken ct)
        {
            var path = W(a, "path"); var p = P(a);
            if (!B(a, "dir")) { await M().Delete(path, ct); return true; }
            var ours = true; try { PsPath.Writable(path, false); } catch (UserError) { ours = false; }
            if (ours) using (var h = await Try(ct)) if (h != null) { await h.Ask(Helper.DEL, (n1, at, of) => p(n1, at, of), path); return true; }
            var w = await M().Walk(path, ct); int n = 0;
            foreach (var x in w.Where(x => !x.e.dir)) { await M().Delete(path + "/" + x.rel, ct); p(x.rel, ++n, w.Count); }
            foreach (var x in w.Where(x => x.e.dir).OrderByDescending(x => x.rel.Count(c => c == '/'))) { await M().RemoveDir(path + "/" + x.rel, ct); p(x.rel, ++n, w.Count); }
            await M().RemoveDir(path, ct); return true;
        }

        /// <summary>Puts files or folders in the copy queue.</summary>
        string Copy(JObject a)
        {
            var j = new CopyJob { up = B(a, "up"), ip = Ip(), check = B(a, "check"), to = S(a, "to") };
            if (j.up)
            {
                j.to = PsPath.Clean(j.to); j.paths = a["paths"].Select(x => Path.GetFullPath((string)x)).ToList();
                foreach (var x in j.paths)
                {
                    if (!File.Exists(x) && !Directory.Exists(x)) throw new UserError(x + " is not there any more.");
                    var n = Path.GetFileName(x.TrimEnd('\\')); if (n == "") throw new UserError("A whole drive cannot be copied. Choose a folder in it.");
                    PsPath.Writable(PsPath.Join(j.to, n), (bool?)_set["unlocked"] ?? false);
                }
            }
            else
            {
                if (string.IsNullOrEmpty(j.to)) j.to = DownDir; j.to = Path.GetFullPath(j.to);
                j.items = a["items"].Select(x => new CopyItem { path = PsPath.Clean((string)x["path"]), dir = (bool)x["dir"], size = (long?)x["size"] ?? 0 }).ToList();
                if (j.items.Any(x => x.path == "/")) throw new UserError("Choose a folder to copy, not the whole PS5.");
            }
            var c = j.up ? j.paths.Count : j.items.Count; if (c == 0) throw new UserError("There is nothing to copy.");
            j.name = (j.up ? Path.GetFileName(j.paths[0].TrimEnd('\\')) : PsPath.Name(j.items[0].path)) + (c > 1 ? $" and {c - 1} more" : "");
            return _copies.Add(j);
        }

        async Task<object> Stream(JObject a, string which, int port, string refused)
        {
            if (which == "klog") { _klog?.Dispose(); _klog = null; } else { _shell?.Dispose(); _shell = null; }
            if (!B(a, "on")) return false;
            // Lines are collected for a moment, so a busy log cannot flood the window.
            var sb = new StringBuilder(); var pending = 0;
            var l = new LineStream(t =>
            {
                lock (sb) sb.Append(t);
                if (Interlocked.Exchange(ref pending, 1) == 0)
                    Task.Delay(120).ContinueWith(_ => { Interlocked.Exchange(ref pending, 0); string o; lock (sb) { o = sb.ToString(); sb.Clear(); } Emit(which, o); }, TaskScheduler.Default);
            }, () => Emit(which + "Closed", null));
            await l.Open(Ip(), port, refused);
            if (which == "klog") _klog = l; else _shell = l;
            return true;
        }

        static readonly JsonSerializerSettings Js = new JsonSerializerSettings { DateParseHandling = DateParseHandling.None };
        public void Emit(string ev, object data) => _form.Post(JsonConvert.SerializeObject(new { ev, data }));

        public async void Handle(string json, List<string> files)
        {
            var q = JsonConvert.DeserializeObject<JObject>(json, Js); var id = (int)q["id"]; var cmd = (string)q["cmd"]; var a = q["args"] as JObject ?? new JObject();
            if (files != null && files.Count > 0) a["paths"] = new JArray(files);
            var job = cmd == "cancel" ? null : (string)a["job"]; var cts = new CancellationTokenSource(); if (job != null) { _jobs[job] = cts; Interlocked.Increment(ref _busy); }
            try
            {
                await Task.Yield(); // a dialog must not open inside the browser's own event
                if (!_do.TryGetValue(cmd, out var f)) throw new UserError("Unknown request: " + cmd);
                var r = await f(a, cts.Token);
                _form.Post(JsonConvert.SerializeObject(new { id, ok = true, data = r }));
            }
            catch (Exception e)
            {
                var stop = e is OperationCanceledException;
                var m = stop ? "Stopped." : e is UserError ? e.Message : "Something went wrong: " + e.Message;
                _form.Post(JsonConvert.SerializeObject(new { id, ok = false, error = m, stopped = stop }));
            }
            finally { if (job != null) { _jobs.TryRemove(job, out _); Interlocked.Decrement(ref _busy); } cts.Dispose(); }
        }

        public void Dispose() { _discord.Dispose(); _running.Dispose(); _klog?.Dispose(); _shell?.Dispose(); _browse?.Dispose(); _move?.Dispose(); _side?.Dispose(); _pay?.Dispose(); _copies.Dispose(); _play.Dispose(); _watch.Dispose(); _rec?.Dispose(); }
    }
}
