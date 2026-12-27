using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Windows.Forms;

namespace XyraL.Toolbox
{
    static class Program
    {
        public static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        public static readonly string Home = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_HOME")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "XyraL Toolbox");
        public static readonly string Docs = Environment.GetEnvironmentVariable("XYRAL_TOOLBOX_HOME") is string t
            ? Path.Combine(t, "docs") : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "XyraL Toolbox");

        [STAThread]
        static void Main(string[] args)
        {
            // Everything the app needs is inside the one .exe.
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var b = Resource("lib/" + new AssemblyName(e.Name).Name + ".dll");
                return b == null ? null : Assembly.Load(b);
            };
            Run(args);
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Run(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Directory.CreateDirectory(Home);
            Application.Run(new MainForm(args.FirstOrDefault(File.Exists)));
        }

        public static byte[] Resource(string name)
        {
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) return null;
                var m = new MemoryStream(); s.CopyTo(m); return m.ToArray();
            }
        }
    }
}
