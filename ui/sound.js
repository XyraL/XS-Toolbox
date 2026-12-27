// Plays the sound of remote play as it comes in. It keeps a little in hand, and skips ahead when too much piles up.
const LOW = 48000 * .04, HIGH = 48000 * .16;
registerProcessor('xs-sound', class extends AudioWorkletProcessor {
  constructor() { super(); this.q = []; this.have = 0; this.at = 0; this.on = false; this.port.onmessage = e => { this.q.push(e.data); this.have += e.data[0].length; while (this.have > HIGH && this.q.length > 1) { this.have -= this.q[0][0].length - this.at; this.q.shift(); this.at = 0; } }; }
  process(_, [out]) {
    if (!this.on && this.have < LOW) return true; this.on = true; const n = out[0].length; let i = 0;
    while (i < n && this.q.length) { const [l, r] = this.q[0], k = Math.min(n - i, l.length - this.at); out[0].set(l.subarray(this.at, this.at + k), i); out[1]?.set(r.subarray(this.at, this.at + k), i); i += k; this.at += k; this.have -= k; if (this.at >= l.length) { this.q.shift(); this.at = 0; } }
    if (i < n) this.on = false; return true;
  }
});
