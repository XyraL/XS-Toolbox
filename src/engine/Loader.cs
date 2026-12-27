using System;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace XyraL.Toolbox.Engine
{
    /// <summary>Sends a file to the ELF loader, and listens to what the payload prints afterwards.</summary>
    public static class Loader
    {
        /// <returns>The first words back when the loader refused the file, or null when it took it.</returns>
        public static Task<string> Send(string ip, int port, string file, Action<long, long> progress, Action<string> output, CancellationToken ct)
        {
            // Read first: once the loader has seen half a file, it cannot be tried again.
            byte[] data;
            try { data = File.ReadAllBytes(file); } catch (IOException e) { throw new UserError("That file could not be read: " + e.Message); }
            return Send(ip, port, data, progress, output, ct);
        }

        public static async Task<string> Send(string ip, int port, byte[] data, Action<long, long> progress, Action<string> output, CancellationToken ct)
        {
            if (data.Length < 64) throw new UserError("That file is empty or cut off, so it was not sent.");
            var c = await Net.Connect(ip, port, 5000, ct,
                $"The ELF loader is not running on port {port}. Jailbreak the PS5 again, or start your ELF loader, then send once more.").ConfigureAwait(false);
            var s = c.GetStream(); // taken once: after the half-close below, .NET no longer hands it out
            try
            {
                s.WriteTimeout = 20000;
                for (int at = 0; at < data.Length;)
                {
                    int n = Math.Min(65536, data.Length - at);
                    var w = s.WriteAsync(data, at, n, ct);
                    if (await Task.WhenAny(w, Task.Delay(20000, ct)).ConfigureAwait(false) != w) { ct.ThrowIfCancellationRequested(); throw new UserError("The PS5 stopped taking the file halfway. Try again."); }
                    await w.ConfigureAwait(false);
                    at += n; progress(at, data.Length);
                }
                c.Client.Shutdown(SocketShutdown.Send);
            }
            catch (Exception e) when (e is IOException || e is SocketException)
            {
                c.Dispose();
                throw new UserError("The PS5 closed the connection before the whole file was across. The loader may not support this file.");
            }

            // The loader ties the payload's own output to this connection, so it stays open.
            var refused = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
            _ = Task.Run(async () =>
            {
                try
                {
                    using (c)
                    {
                        var b = new byte[8192]; int n; var dec = Encoding.UTF8.GetDecoder(); var ch = new char[8192];
                        while ((n = await s.ReadAsync(b, 0, b.Length).ConfigureAwait(false)) > 0)
                        {
                            var t = new string(ch, 0, dec.GetChars(b, 0, n, ch, 0)).Replace("\0", "");
                            if (t.Contains("[elfldr.elf] Error") || t.Contains("[elfldr.elf] Unknown")) refused.TrySetResult(t.Trim());
                            if (t.Length > 0) output(t);
                        }
                    }
                }
                catch { }
                finally { refused.TrySetResult(null); }
            });
            return await Task.WhenAny(refused.Task, Task.Delay(1200)).ConfigureAwait(false) == refused.Task ? await refused.Task.ConfigureAwait(false) : null;
        }
    }

    /// <summary>A plain text connection that stays open: the system log and the shell.</summary>
    public class LineStream : IDisposable
    {
        TcpClient _c; readonly Action<string> _on; readonly Action _closed; bool _done;
        public LineStream(Action<string> on, Action closed) { _on = on; _closed = closed; }

        public async Task Open(string ip, int port, string refused)
        {
            _c = await Net.Connect(ip, port, 4000, CancellationToken.None, refused).ConfigureAwait(false);
            _ = Task.Run(async () =>
            {
                try
                {
                    var s = _c.GetStream(); var b = new byte[16384]; var dec = Encoding.UTF8.GetDecoder(); var ch = new char[16384]; int n;
                    while ((n = await s.ReadAsync(b, 0, b.Length).ConfigureAwait(false)) > 0) _on(new string(ch, 0, dec.GetChars(b, 0, n, ch, 0)).Replace("\0", ""));
                }
                catch { }
                if (!_done) { _done = true; _closed(); }
            });
        }

        public async Task Write(string text)
        {
            var b = Encoding.UTF8.GetBytes(text);
            try { await _c.GetStream().WriteAsync(b, 0, b.Length).ConfigureAwait(false); }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException) { throw new UserError("The connection to the PS5 has closed. Connect again."); }
        }

        public void Dispose() { _done = true; _c?.Dispose(); }
    }
}
