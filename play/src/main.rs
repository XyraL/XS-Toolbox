// SPDX-License-Identifier: AGPL-3.0-only
//! XyraL Play: remote play for the XyraL Toolbox, as a program of its own.
//!
//! The Toolbox starts it and talks to it through its standard input and output, so no port is open on
//! the PC and the keys of a linked PS5 are never on a command line.
//!
//! In, one JSON object per line. The first says what to do:
//!   {"do":"pair","host":"…","account":"base64","pin":"12345678"}
//!   {"do":"play","host":"…","regist":"hex","key":"hex","width":1280,"height":720,"fps":60,"kbps":10000,"codec":"h264","wake":true}
//!   {"do":"wake","host":"…","regist":"hex","key":"hex"}
//! While it plays: {"pad":{…}}, {"keyframe":true}, {"home":true}, {"passcode":"1234"} or {"passcode":null}, {"stop":true}.
//! When the input ends it stops too, so it never outlives the Toolbox.
//!
//! Out: a length of 4 bytes (little endian, what follows it), one byte for the kind, then the content.
//!   J a JSON object   H codec headers of the picture   V one picture (Annex B)
//!   h the header of the sound (14 bytes)   A one Opus packet after its number (2 bytes)
//!
//! The log goes to the standard error. It holds no key, PIN or account ID.
#![allow(dead_code, unused_imports)]
#[macro_export]
macro_rules! clog { ($lv:ident, $cat:expr, $($arg:tt)*) => { $crate::log(stringify!($lv), format!("{}: {}", $cat, format_args!($($arg)*))) }; }
#[macro_export]
macro_rules! core_debug { ($($arg:tt)*) => { $crate::clog!(Debug, "rp", $($arg)*) }; }

mod ddp;
mod glue;
mod net;
mod rp_login_pin;
mod rp_regist;
mod rp_regist_keys;
mod rp_session;
mod rp_stream;
pub use glue::{events, route};

use rp_stream::{guard, Codec, ControllerState, Passcode, Progress, StreamConfig, StreamSink};
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

/// More than this waiting for the Toolbox means it can't keep up: pictures are left out until the next whole one.
const FULL: usize = 3 << 20;

pub fn log(level: &str, text: String) {
    static T0: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    let t = T0.get_or_init(Instant::now).elapsed().as_secs_f64();
    let _ = writeln!(std::io::stderr().lock(), "{t:8.3} {level:5} {text}");
}

/// The Toolbox does not read any more. The session still ends properly, so the PS5 frees its place.
static GONE: AtomicBool = AtomicBool::new(false);

/// What the Toolbox said since the last look.
#[derive(Default)]
struct Said {
    pads: VecDeque<ControllerState>,
    passcode: Option<Passcode>,
}

/// Everything out goes through one thread, so a slow reader never holds up the network.
#[derive(Clone)]
struct Out {
    to: mpsc::Sender<Vec<u8>>,
    waiting: Arc<AtomicUsize>,
}
impl Out {
    fn start() -> (Out, std::thread::JoinHandle<()>) {
        let (to, from) = mpsc::channel::<Vec<u8>>();
        let waiting = Arc::new(AtomicUsize::new(0));
        let left = waiting.clone();
        let t = std::thread::spawn(move || {
            let mut o = std::io::stdout().lock();
            while let Ok(b) = from.recv() {
                left.fetch_sub(b.len(), Ordering::Relaxed);
                if !GONE.load(Ordering::Relaxed) && o.write_all(&b).and_then(|_| o.flush()).is_err() {
                    GONE.store(true, Ordering::Relaxed);
                }
            }
        });
        (Out { to, waiting }, t)
    }
    fn send(&self, kind: u8, b: &[u8]) {
        let mut m = Vec::with_capacity(b.len() + 5);
        m.extend_from_slice(&(b.len() as u32 + 1).to_le_bytes());
        m.push(kind);
        m.extend_from_slice(b);
        self.waiting.fetch_add(m.len(), Ordering::Relaxed);
        let _ = self.to.send(m);
    }
    fn tell(&self, v: Value) {
        self.send(b'J', v.to_string().as_bytes());
    }
}

struct Sink {
    out: Out,
    said: Arc<Mutex<Said>>,
    stop: Arc<AtomicBool>,
    keyframe: Arc<AtomicBool>,
    home: Arc<AtomicBool>,
    hevc: bool,
    /// Pictures are left out until one that stands on its own.
    skipping: bool,
    rumble: (u8, u8),
}

/// Whether this picture can be shown without the ones before it.
fn stands_alone(au: &[u8], hevc: bool) -> bool {
    let mut i = 0;
    while i + 3 < au.len() {
        if au[i] == 0 && au[i + 1] == 0 && au[i + 2] == 1 {
            let t = au[i + 3];
            if hevc {
                match (t >> 1) & 0x3f {
                    16..=21 => return true,
                    0..=15 => return false,
                    _ => {}
                }
            } else {
                match t & 0x1f {
                    5 => return true,
                    1 => return false,
                    _ => {}
                }
            }
            i += 3;
        } else {
            i += 1;
        }
    }
    false
}

impl StreamSink for Sink {
    fn progress(&mut self, p: Progress) {
        let step = |s: &str| json!({"ev": "step", "step": s});
        self.out.tell(match p {
            Progress::Waking => step("waking"),
            Progress::Nonce => step("answered"),
            Progress::SessionId => step("session"),
            Progress::TakionConnected => step("connected"),
            Progress::Bang => step("keys"),
            Progress::StreamInfo(r) => json!({"ev": "size", "sizes": r}),
            Progress::FirstFrame(_) => step("picture"),
            Progress::Hidden(h) => json!({"ev": "hidden", "hidden": h}),
            Progress::Stats(s) => json!({"ev": "stats", "stats": s}),
        });
    }
    fn video(&mut self, au: &[u8], header: bool) -> bool {
        if header {
            self.out.send(b'H', au);
            return !self.stopped();
        }
        if self.out.waiting.load(Ordering::Relaxed) > FULL {
            if !self.skipping {
                clog!(Info, "play", "the Toolbox is behind, leaving pictures out");
            }
            self.skipping = true;
        } else if self.skipping {
            if stands_alone(au, self.hevc) {
                self.skipping = false;
            } else {
                self.keyframe.store(true, Ordering::Relaxed);
            }
        }
        if !self.skipping {
            self.out.send(b'V', au);
        }
        !self.stopped()
    }
    fn video_lost(&mut self, from: u16, to: u16) {
        self.out
            .tell(json!({"ev": "lost", "count": to.wrapping_sub(from).wrapping_add(1)}));
    }
    fn audio(&mut self, frame: &[u8], header: bool) -> bool {
        self.out.send(if header { b'h' } else { b'A' }, frame);
        !self.stopped()
    }
    fn input(&mut self) -> Option<ControllerState> {
        self.said.lock().unwrap().pads.pop_front()
    }
    fn rumble(&mut self, left: u8, right: u8) {
        if self.rumble != (left, right) {
            self.rumble = (left, right);
            self.out
                .tell(json!({"ev": "rumble", "strong": left, "weak": right}));
        }
    }
    fn stopped(&mut self) -> bool {
        self.stop.load(Ordering::Relaxed) || GONE.load(Ordering::Relaxed)
    }
    fn wants_keyframe(&mut self) -> bool {
        self.keyframe.swap(false, Ordering::Relaxed)
    }
    fn wants_home(&mut self) -> bool {
        self.home.swap(false, Ordering::Relaxed)
    }
    fn passcode_needed(&mut self, retry: bool) {
        self.said.lock().unwrap().passcode = None;
        self.out.tell(json!({"ev": "passcode", "again": retry}));
    }
    fn passcode(&mut self) -> Option<Passcode> {
        self.said.lock().unwrap().passcode.take()
    }
}

fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}

/// Which kind of failure it is, for the ones the Toolbox can do something about.
fn kind(e: &anyhow::Error) -> &'static str {
    let m = format!("{e:#}");
    match e.downcast_ref::<guard::NotReady>() {
        Some(guard::NotReady::Standby) => return "resting",
        Some(guard::NotReady::Unreachable) => return "silent",
        Some(guard::NotReady::InUse(_)) => return "used",
        Some(guard::NotReady::Busy(_)) => return "busy",
        None => {}
    }
    if e.is::<guard::InitClosed>() {
        "busy"
    } else if e.is::<rp_regist::NotAnswering>() {
        "silent"
    } else if m.contains("80108b03") {
        "pending"
    } else if m.contains("80108b") {
        "refused"
    } else {
        "other"
    }
}

fn play(v: &Value, out: &Out, sink: &mut Sink) -> anyhow::Result<rp_stream::StreamReport> {
    let creds = rp_session::SessionCreds::from_hex(text(v, "regist"), text(v, "key"))?;
    let n = |k: &str, d: u64, lo: u64, hi: u64| v[k].as_u64().unwrap_or(d).clamp(lo, hi) as u32;
    let cfg = StreamConfig {
        width: n("width", 1280, 640, 3840),
        height: n("height", 720, 360, 2160),
        fps: if v["fps"].as_u64() == Some(30) { 30 } else { 60 },
        bitrate_kbps: n("kbps", 10000, 2000, 50000),
        codec: Codec::from_name(text(v, "codec")).unwrap_or(Codec::H264),
        wake: v["wake"].as_bool().unwrap_or(false),
        ..StreamConfig::default()
    };
    sink.hevc = cfg.codec.is_hevc();
    out.tell(json!({"ev": "start"}));
    rp_stream::run_stream(text(v, "host"), &creds, cfg, Duration::MAX, sink)
}

fn main() {
    log(
        "Info",
        format!("XyraL Play {}", env!("CARGO_PKG_VERSION")),
    );
    let (out, writer) = Out::start();
    let mut lines = std::io::BufReader::new(std::io::stdin()).lines();
    let first: Value = match lines.next() {
        Some(Ok(l)) => serde_json::from_str(&l).unwrap_or(Value::Null),
        _ => return,
    };
    let host = text(&first, "host").to_string();
    match text(&first, "do") {
        "pair" => match rp_regist::pair_with_pin(&host, text(&first, "account"), text(&first, "pin")) {
            Ok(p) => out.tell(json!({"ev": "paired", "regist": p.regist_key, "key": p.rp_key, "name": p.nickname, "mac": p.mac})),
            Err(e) => out.tell(json!({"ev": "failed", "kind": kind(&e), "why": format!("{e:#}")})),
        },
        "play" => {
            let said = Arc::new(Mutex::new(Said::default()));
            let stop = Arc::new(AtomicBool::new(false));
            let keyframe = Arc::new(AtomicBool::new(false));
            let home = Arc::new(AtomicBool::new(false));
            let mut sink = Sink { home: home.clone(), out: out.clone(), said: said.clone(), stop: stop.clone(), keyframe: keyframe.clone(), hevc: false, skipping: false, rumble: (0, 0) };
            std::thread::spawn(move || {
                for l in lines {
                    let Ok(l) = l else { break };
                    let Ok(mut v) = serde_json::from_str::<Value>(&l) else { continue };
                    if v["stop"] == true {
                        break;
                    }
                    if v["keyframe"] == true {
                        keyframe.store(true, Ordering::Relaxed);
                    }
                    if v["home"] == true {
                        home.store(true, Ordering::Relaxed);
                    }
                    if let Some(p) = v.get("passcode") {
                        let d = p.as_str().filter(|d| rp_stream::valid_passcode(d));
                        said.lock().unwrap().passcode = Some(d.map_or(Passcode::Cancel, |d| Passcode::Digits(d.to_string())));
                    }
                    if let Ok(p) = serde_json::from_value::<ControllerState>(v["pad"].take()) {
                        let mut s = said.lock().unwrap();
                        if s.pads.len() < 256 {
                            s.pads.push_back(p);
                        }
                    }
                }
                stop.store(true, Ordering::Relaxed);
            });
            let r = play(&first, &out, &mut sink);
            // The PS5 keeps its one place for a while. The Toolbox waits that long before the next try.
            let wait = guard::held_for(&host).map_or(0, |d| d.as_secs() + 1);
            out.tell(match r {
                Ok(r) => {
                    clog!(Info, "play", "ended: {r:?}");
                    json!({"ev": "ended", "why": r.disconnect_reason, "frames": r.video.frames, "wait": wait})
                }
                Err(e) => {
                    clog!(Info, "play", "failed: {e:#}");
                    json!({"ev": "failed", "kind": kind(&e), "why": format!("{e:#}"), "wait": wait})
                }
            });
        }
        "wake" => {
            let r = rp_session::SessionCreds::from_hex(text(&first, "regist"), text(&first, "key"))
                .and_then(|c| guard::wake_call(&host, &c));
            out.tell(match r {
                Ok(()) => json!({"ev": "sent"}),
                Err(e) => json!({"ev": "failed", "kind": "other", "why": format!("{e:#}")}),
            });
        }
        _ => out.tell(json!({"ev": "failed", "kind": "other", "why": "not a request this program knows"})),
    }
    drop(out);
    // The sink had a copy of the way out too, and is gone by now.
    let _ = writer.join();
}
