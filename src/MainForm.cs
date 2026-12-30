using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Newtonsoft.Json.Linq;
using XyraL.Toolbox.Engine;

namespace XyraL.Toolbox
{
    public class MainForm : Form
    {
        const string Origin = "https://toolbox.app/";
        readonly WebView2 _web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(11, 12, 16) };
        readonly Bridge _bridge; CoreWebView2Environment _env;

        readonly bool _hidden;
        protected override bool ShowWithoutActivation => _hidden;

        public MainForm(string file)
        {
            Text = "XyraL Toolbox"; BackColor = Color.FromArgb(11, 12, 16);
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.None; StartPosition = FormStartPosition.Manual;
            var area = Screen.FromPoint(Cursor.Position).WorkingArea; var k = DeviceDpi / 96f;
            MinimumSize = new Size((int)(980 * k), (int)(640 * k));
            Size = new Size(Math.Min((int)(1320 * k), area.Width - 40), Math.Min((int)(860 * k), area.Height - 40));
            Location = new Point(area.X + (area.Width - Width) / 2, area.Y + (area.Height - Height) / 2);
            // Tests run out of sight, so nobody clicks in them by accident.
            _hidden = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_DEBUG"));
            if (_hidden) { Size = new Size((int)(1320 * k), (int)(860 * k)); Location = new Point(-20000, 0); ShowInTaskbar = false; }
            _bridge = new Bridge(this, file); Controls.Add(_web);
            Load += async (s, e) => await Start();
            Resize += (s, e) => _bridge.Emit("window", new { max = WindowState == FormWindowState.Maximized });
            FormClosing += (s, e) =>
            {
                if (_bridge.Busy > 0 && e.CloseReason == CloseReason.UserClosing &&
                    MessageBox.Show(this, "Something is still being copied or sent. Close anyway?", "XyraL Toolbox", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) e.Cancel = true;
                else if (_bridge.Copying && e.CloseReason == CloseReason.UserClosing && !_hidden &&
                    MessageBox.Show(this, "A copy is still running. It stops now, and you can continue it the next time you open the app.\n\nClose the app?", "XyraL Toolbox", MessageBoxButtons.YesNo, MessageBoxIcon.Information) != DialogResult.Yes) e.Cancel = true;
            };
            FormClosed += (s, e) => _bridge.Dispose();
        }

        public async Task<CoreWebView2Environment> Env()
        {
            if (_env != null) return _env;
            var dir = Path.Combine(Program.Home, "runtime"); Directory.CreateDirectory(dir);
            var dll = Path.Combine(dir, "WebView2Loader.dll"); var want = Program.Resource("lib/WebView2Loader.dll");
            if (!File.Exists(dll) || !File.ReadAllBytes(dll).SequenceEqual(want)) File.WriteAllBytes(dll, want);
            CoreWebView2Environment.SetLoaderDllFolderPath(dir);
            var port = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_DEBUG"); // only the tests set this
            var opt = int.TryParse(port, out var n) ? new CoreWebView2EnvironmentOptions("--remote-debugging-port=" + n) : null;
            return _env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Home, "webview"), opt);
        }

        async Task Start()
        {
            try { await _web.EnsureCoreWebView2Async(await Env()); }
            catch (Exception e)
            {
                if (MessageBox.Show(this, "XyraL Toolbox needs the Microsoft Edge WebView2 Runtime, a free part of Windows that is missing on this PC.\n\nOpen Microsoft's download page?\n\n" + e.Message,
                    "XyraL Toolbox", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) Open("https://developer.microsoft.com/microsoft-edge/webview2/");
                Close(); return;
            }
            var w = _web.CoreWebView2; var s = w.Settings;
            s.IsNonClientRegionSupportEnabled = true; s.IsStatusBarEnabled = false; s.IsZoomControlEnabled = true; s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsGeneralAutofillEnabled = false; s.IsPasswordAutosaveEnabled = false; s.AreDefaultContextMenusEnabled = false; s.IsSwipeNavigationEnabled = false; s.AreHostObjectsAllowed = false;
            s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_HOME") != null;
            w.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            w.WebResourceRequested += Serve;
            w.NavigationStarting += (o, e) => { if (!e.Uri.StartsWith(Origin)) e.Cancel = true; };
            w.NewWindowRequested += (o, e) => { e.Handled = true; Open(e.Uri); };
            w.PermissionRequested += (o, e) => e.State = CoreWebView2PermissionState.Deny;
            w.WebMessageReceived += (o, e) =>
            {
                if (!e.Source.StartsWith(Origin)) return;
                _bridge.Handle(e.WebMessageAsJson, e.AdditionalObjects?.OfType<CoreWebView2File>().Select(f => f.Path).ToList());
            };
            w.Navigate(Origin + "index.html");
        }

        FormWindowState _was; Rectangle _spot; bool _full;
        /// <summary>Remote play over the whole screen, without the edges of the window.</summary>
        public void Full(bool on)
        {
            if (on == _full) return; _full = on;
            if (on) { _was = WindowState; _spot = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; var all = _hidden ? new Rectangle(-20000, 0, 1600, 900) : Screen.FromControl(this).Bounds; WindowState = FormWindowState.Normal; FormBorderStyle = FormBorderStyle.None; Bounds = all; }
            else { FormBorderStyle = FormBorderStyle.Sizable; Bounds = _spot; WindowState = _was; }
        }

        static readonly Dictionary<string, string> Types = new Dictionary<string, string>
        {
            [".html"] = "text/html; charset=utf-8", [".css"] = "text/css; charset=utf-8", [".js"] = "text/javascript; charset=utf-8", [".json"] = "application/json",
            [".woff2"] = "font/woff2", [".webp"] = "image/webp", [".jpg"] = "image/jpeg", [".png"] = "image/png", [".svg"] = "image/svg+xml", [".mp4"] = "video/mp4", [".ttf"] = "font/ttf", [".otf"] = "font/otf"
        };

        /// <summary>A video is handed over in pieces, the way a player asks for it.</summary>
        void Film(string file, CoreWebView2WebResourceRequestedEventArgs e)
        {
            var all = new FileInfo(file).Length; long from = 0; var m = System.Text.RegularExpressions.Regex.Match(e.Request.Headers.Contains("Range") ? e.Request.Headers.GetHeader("Range") : "", @"\Abytes=(\d{1,15})-(\d{0,15})\z");
            if (m.Success) from = long.Parse(m.Groups[1].Value); if (from >= all) { e.Response = _env.CreateWebResourceResponse(null, 416, "Range Not Satisfiable", "Content-Range: bytes */" + all); return; }
            var to = m.Success && m.Groups[2].Value != "" ? Math.Min(all - 1, long.Parse(m.Groups[2].Value)) : all - 1; to = Math.Min(to, from + (4 << 20) - 1); if (to < from) to = from; var b = new byte[to - from + 1]; int at = 0, n;
            using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { s.Position = from; while (at < b.Length && (n = s.Read(b, at, b.Length - at)) > 0) at += n; }
            e.Response = _env.CreateWebResourceResponse(new MemoryStream(b, 0, at), 206, "Partial Content", $"Content-Type: video/mp4\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {from}-{from + at - 1}/{all}");
        }

        /// <summary>The window only ever sees files from inside the app and the saved game icons. It has no way to the internet itself.</summary>
        void Serve(object o, CoreWebView2WebResourceRequestedEventArgs e)
        {
            byte[] b = null; string type = null; var u = new Uri(e.Request.Uri); var path = Uri.UnescapeDataString(u.AbsolutePath.TrimStart('/'));
            if (u.Scheme == "blob" || u.Scheme == "data") return;
            if (u.GetLeftPart(UriPartial.Authority) + "/" == Origin)
            {
                if (path.StartsWith("icons/") || path.StartsWith("shots/"))
                {
                    var f = Path.Combine(Program.Home, path.Substring(0, 5), Files.SafeName(path.Substring(6)));
                    if (File.Exists(f)) b = File.ReadAllBytes(f);
                }
                else if (path.StartsWith("pics/"))
                {
                    var f = Path.Combine(Program.Home, "pics", Files.SafeName(path.Substring(5)) + ".pic");
                    if (File.Exists(f)) { b = File.ReadAllBytes(f); type = Community.TypeOf(b); }
                }
                else if (path.StartsWith("theme/") && path.IndexOf('/', 6) is var cut && cut > 0)
                {
                    var f = _bridge.ThemeFile(path.Substring(6, cut - 6), path.Substring(cut + 1)); if (f != null && f.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase)) { Film(f, e); return; }
                    if (f != null) b = File.ReadAllBytes(f);
                }
                else b = Program.Resource("ui/" + path);
            }
            if (type == null) Types.TryGetValue(Path.GetExtension(path).ToLowerInvariant(), out type);
            var h = "Content-Type: " + (type ?? "application/octet-stream") + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n" +
                    "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
            e.Response = b == null ? _env.CreateWebResourceResponse(null, 404, "Not Found", "") : _env.CreateWebResourceResponse(new MemoryStream(b), 200, "OK", h);
        }

        public void Post(string json)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke((Action)(() => { if (!IsDisposed) _web.CoreWebView2?.PostWebMessageAsJson(json); })); } catch (InvalidOperationException) { }
        }

        /// <summary>Pictures and sound of remote play. They go as plain text, which is quicker than JSON.</summary>
        public void PostText(string s)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke((Action)(() => { if (!IsDisposed) _web.CoreWebView2?.PostWebMessageAsString(s); })); } catch (InvalidOperationException) { }
        }

        /// <summary>Keeps Windows from going to sleep in the middle of a long copy. The screen may still turn off then, but not while someone plays.</summary>
        public void StayAwake(bool on, bool screen = false)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try { BeginInvoke((Action)(() => SetThreadExecutionState(on ? screen ? 0x80000003 : 0x80000001 : 0x80000000))); } catch (InvalidOperationException) { }
        }
        [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);

        /// <summary>Opens a web page in the person's own browser. Only https, so nothing here can start a program.</summary>
        public static void Open(string url)
        {
            if (Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https") Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
        }

        // ── A window without a title bar that still snaps, resizes and has its shadow ──
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
        [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int i, uint dpi);

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int dark = 1, edge = 0x00442038; DwmSetWindowAttribute(Handle, 20, ref dark, 4); DwmSetWindowAttribute(Handle, 34, ref edge, 4);
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x83 && m.WParam != IntPtr.Zero) // WM_NCCALCSIZE: keep the side and bottom edges, give the title bar to the page
            {
                var top = ((RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT))).T;
                base.WndProc(ref m);
                var r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                r.T = top + (WindowState == FormWindowState.Maximized ? GetSystemMetricsForDpi(33, (uint)DeviceDpi) + GetSystemMetricsForDpi(92, (uint)DeviceDpi) : 0);
                Marshal.StructureToPtr(r, m.LParam, false); m.Result = IntPtr.Zero; return;
            }
            base.WndProc(ref m);
        }
    }

    /// <summary>A control page that a payload serves from the PS5, in a window of its own. It cannot reach the app or leave the PS5.</summary>
    public class PanelForm : Form
    {
        public PanelForm(MainForm main, string title, string ip, int port)
        {
            Text = title + " on " + ip; Icon = main.Icon; BackColor = Color.FromArgb(11, 12, 16); StartPosition = FormStartPosition.CenterParent;
            var k = main.DeviceDpi / 96f; Size = new Size((int)(1180 * k), (int)(780 * k));
            var web = new WebView2 { Dock = DockStyle.Fill }; Controls.Add(web); var root = $"http://{ip}:{port}/";
            Load += async (s, e) =>
            {
                await web.EnsureCoreWebView2Async(await main.Env()); var w = web.CoreWebView2;
                w.Settings.AreHostObjectsAllowed = false; w.Settings.IsWebMessageEnabled = false; w.Settings.IsPasswordAutosaveEnabled = false;
                bool Own(string u) => Uri.TryCreate(u, UriKind.Absolute, out var x) && x.Scheme == "http" && x.Host == ip;
                w.NavigationStarting += (o, a) => { if (!Own(a.Uri)) { a.Cancel = true; MainForm.Open(a.Uri); } };
                w.NewWindowRequested += (o, a) => { a.Handled = true; if (Own(a.Uri)) w.Navigate(a.Uri); else MainForm.Open(a.Uri); };
                w.PermissionRequested += (o, a) => a.State = CoreWebView2PermissionState.Deny;
                w.Navigate(root);
            };
        }
    }
}
