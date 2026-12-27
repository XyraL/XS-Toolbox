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
    /// <summary>What the app writes down on this PC: how long games ran while it watched, and what the PS5's log said around a crash. None of it leaves the PC.</summary>
    public sealed class Diary
    {
        readonly string _time, _crashes; readonly object _lock = new object(); JObject _t;
        public Diary(string home, string crashes) { _time = Path.Combine(home, "playtime.json"); _crashes = crashes; }

        JObject Load() { if (_t != null) return _t; try { _t = File.Exists(_time) ? JObject.Parse(File.ReadAllText(_time)) : null; } catch (JsonException) { try { File.Copy(_time, _time + ".broken", true); } catch (IOException) { } } _t = _t ?? new JObject(); if (!(_t["days"] is JObject)) _t["days"] = new JObject(); if (!(_t["names"] is JObject)) _t["names"] = new JObject(); return _t; }
        public JObject Time() { lock (_lock) return (JObject)Load().DeepClone(); }
        public void Played(string day, string title, string name, int seconds)
        {
            if (!Regex.IsMatch(day ?? "", @"^\d{4}-\d\d-\d\d$") || !Regex.IsMatch(title ?? "", @"^[A-Z]{4}\d{5}$") || seconds < 1 || seconds > 600) return;
            lock (_lock) { var t = Load(); var d = (JObject)(t["days"][day] ?? (t["days"][day] = new JObject())); d[title] = ((int?)d[title] ?? 0) + seconds; if (!string.IsNullOrEmpty(name)) t["names"][title] = name; Files.WriteAtomic(_time, t.ToString(Formatting.None)); }
        }
        public void SetTime(JObject t) { lock (_lock) { _t = null; Files.WriteAtomic(_time, t.ToString(Formatting.None)); } }
        public void ClearTime() { lock (_lock) { _t = null; File.Delete(_time); } }

        string At(string name) { var n = Files.SafeName(name); var f = Path.Combine(_crashes, n); if (n != name || !n.EndsWith(".txt") || !File.Exists(f)) throw new UserError("That report is not there any more."); return f; }
        public string SaveCrash(string game, string text)
        {
            Directory.CreateDirectory(_crashes); var f = Path.Combine(_crashes, Files.SafeName($"{DateTime.Now:yyyy-MM-dd HH.mm.ss} {Regex.Replace(game ?? "PS5", @"[^\w .+-]", "").Trim()}.txt")); File.WriteAllText(f, text, new UTF8Encoding(true));
            foreach (var old in Directory.GetFiles(_crashes, "*.txt").OrderByDescending(x => x).Skip(40)) try { File.Delete(old); } catch (IOException) { } return Path.GetFileName(f);
        }
        public object Crashes() => !Directory.Exists(_crashes) ? new object[0] : Directory.GetFiles(_crashes, "*.txt").OrderByDescending(x => x).Select(f => (object)new { name = Path.GetFileName(f), size = new FileInfo(f).Length, made = new DateTimeOffset(File.GetCreationTimeUtc(f)).ToUnixTimeMilliseconds() }).ToArray();
        public string Crash(string name) => File.ReadAllText(At(name));
        public void DropCrash(string name) => File.Delete(At(name));
    }
}
