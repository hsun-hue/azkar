// Listener worker: Quran Lab's zipformer_p-arabic-v3.1 phoneme recogniser (the model Talqin's second listener uses),
// run on the phone with ONNX Runtime Web, fed exactly as azkar_counter.py's LiveStream feeds it (Kaldi fbank,
// 61-frame chunks advancing 48, states carried, greedy CTC), with the same matcher that counts each recitation.
// Model licence: Quran-Lab No-Profit License 1.2 (model/LICENSE): never charged for, nor any feature it powers;
// its output is no authoritative ruling on anyone's recitation.
import * as ort from "./ort/ort.wasm.min.mjs";

const SR = 16000, PAD = 120, TAIL = Math.round(0.66 * SR);
const MODEL_CACHE = "azkar-model-v3.1";

// ---------------------------------------------------------------- Kaldi fbank (80 bins, povey), as kfbank.py
const FL = 400, FS = 160, NFFT = 512, NB = 80, EPS = 1.1920928955078125e-07;
const WIN = new Float64Array(FL);
for (let i = 0; i < FL; i++) WIN[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FL - 1)), 0.85);
const MEL = (() => {
  const mel = (f) => 1127.0 * Math.log(1.0 + f / 700.0);
  const low = 20.0, high = SR / 2 - 400.0, w = SR / NFFT, ml = mel(low), mh = mel(high), d = (mh - ml) / (NB + 1);
  const banks = [];
  for (let b = 0; b < NB; b++) {
    const l = ml + b * d, c = ml + (b + 1) * d, r = ml + (b + 2) * d, row = [];
    let first = -1;
    for (let k = 0; k < NFFT / 2; k++) {
      const m = mel(w * k), v = Math.max(0, Math.min((m - l) / (c - l), (r - m) / (r - c)));
      if (v > 0) { if (first < 0) first = k; row[k - first] = v; } else if (first >= 0 && row.length) { /* past the triangle */ }
    }
    // keep a dense slice (first..last non-zero)
    const vals = [];
    for (let k = 0; k < NFFT / 2; k++) {
      const m = mel(w * k);
      vals.push(Math.max(0, Math.min((m - l) / (c - l), (r - m) / (r - c))));
    }
    let a = vals.findIndex((v) => v > 0), z = vals.length - 1;
    while (z >= 0 && !(vals[z] > 0)) z--;
    banks.push({ a, w: Float64Array.from(vals.slice(a, z + 1)) });
  }
  return banks;
})();
const COS = new Float64Array(NFFT / 2), SIN = new Float64Array(NFFT / 2), REV = new Uint16Array(NFFT);
for (let i = 0; i < NFFT / 2; i++) { COS[i] = Math.cos((2 * Math.PI * i) / NFFT); SIN[i] = -Math.sin((2 * Math.PI * i) / NFFT); }
for (let i = 0, bits = Math.log2(NFFT); i < NFFT; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); REV[i] = r; }
const RE = new Float64Array(NFFT), IM = new Float64Array(NFFT), FR = new Float64Array(FL), POW = new Float64Array(NFFT / 2 + 1);
function fft() {
  for (let i = 0; i < NFFT; i++) { const j = REV[i]; if (j > i) { let t = RE[i]; RE[i] = RE[j]; RE[j] = t; t = IM[i]; IM[i] = IM[j]; IM[j] = t; } }
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let s = 0; s < NFFT; s += size) for (let k = 0; k < half; k++) {
      const c = COS[k * step], sn = SIN[k * step], i = s + k, j = i + half;
      const tr = RE[j] * c - IM[j] * sn, ti = RE[j] * sn + IM[j] * c;
      RE[j] = RE[i] - tr; IM[j] = IM[i] - ti; RE[i] += tr; IM[i] += ti;
    }
  }
}
// frames with snip_edges=True over x (Float32Array) -> Float32Array(m*80)
function fbank(x) {
  if (x.length < FL) return new Float32Array(0);
  const m = 1 + Math.floor((x.length - FL) / FS), out = new Float32Array(m * NB);
  for (let f = 0; f < m; f++) {
    let mean = 0;
    for (let i = 0; i < FL; i++) { FR[i] = x[f * FS + i]; mean += FR[i]; }
    mean /= FL;
    for (let i = 0; i < FL; i++) FR[i] -= mean;
    for (let i = FL - 1; i > 0; i--) FR[i] -= 0.97 * FR[i - 1];
    FR[0] *= 1 - 0.97;
    for (let i = 0; i < NFFT; i++) { RE[i] = i < FL ? FR[i] * WIN[i] : 0; IM[i] = 0; }
    fft();
    for (let k = 0; k <= NFFT / 2; k++) POW[k] = RE[k] * RE[k] + IM[k] * IM[k];
    for (let b = 0; b < NB; b++) {
      const { a, w } = MEL[b];
      let s = 0;
      for (let k = 0; k < w.length; k++) s += POW[a + k] * w[k];
      out[f * NB + b] = Math.log(Math.max(s, EPS));
    }
  }
  return out;
}

// ---------------------------------------------------------------- skeletons (as azkar_counter.py)
const SHORT = new Set("ًٌٍَُِّْ"), DROP = new Set("ڇؙ۪ۜ");
const SMAP = { "ں": "ن", "۾": "م", "ٲ": "ء", "ـ": "ا", "آ": "ا" };
function skelPush(out, ch) {
  if (SHORT.has(ch) || DROP.has(ch) || /\s/.test(ch)) return false;
  ch = SMAP[ch] || ch;
  if (out.length && out[out.length - 1] === ch) return false;
  out.push(ch);
  return true;
}
const CONFUSABLE = {
  "ح|ه": "ḥā (mid-throat) heard as hā", "ع|ء": "ʿayn heard as a plain hamza", "ق|ك": "qāf heard as kāf",
  "ص|س": "ṣād (heavy) heard as sīn", "ض|د": "ḍād heard as dāl", "ض|ظ": "ḍād heard as ẓā", "ض|ز": "ḍād heard as zāy",
  "ط|ت": "ṭā (heavy) heard as tā", "ظ|ز": "ẓā heard as zāy", "ظ|ذ": "ẓā (heavy) heard as dhāl", "ذ|ز": "dhāl heard as zāy",
  "ذ|د": "dhāl heard as dāl", "ث|س": "thā heard as sīn", "ث|ت": "thā heard as tā", "غ|خ": "ghayn heard as khā",
  "خ|ه": "khā heard as hā",
};
const pyRound = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
let CLOCK = null;
const now = () => (CLOCK !== null ? CLOCK : performance.now() / 1000);

// ---------------------------------------------------------------- difflib.SequenceMatcher (no junk), for slips
function opcodes(a, b) {
  const b2j = new Map();
  for (let j = 0; j < b.length; j++) { const c = b[j]; if (!b2j.has(c)) b2j.set(c, []); b2j.get(c).push(j); }
  const longest = (alo, ahi, blo, bhi) => {
    let besti = alo, bestj = blo, bestsize = 0, j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const nj = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        nj.set(j, k);
        if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
      }
      j2len = nj;
    }
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) { besti--; bestj--; bestsize++; }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize++;
    return [besti, bestj, bestsize];
  };
  const queue = [[0, a.length, 0, b.length]], blocks = [];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (k) {
      blocks.push([i, j, k]);
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged = [];
  let [i1, j1, k1] = [0, 0, 0];
  for (const [i2, j2, k2] of blocks) {
    if (i1 + k1 === i2 && j1 + k1 === j2) k1 += k2;
    else { if (k1) merged.push([i1, j1, k1]); [i1, j1, k1] = [i2, j2, k2]; }
  }
  if (k1) merged.push([i1, j1, k1]);
  merged.push([a.length, b.length, 0]);
  const ops = [];
  let i = 0, j = 0;
  for (const [ai, bj, size] of merged) {
    const tag = i < ai && j < bj ? "replace" : i < ai ? "delete" : j < bj ? "insert" : "";
    if (tag) ops.push([tag, i, ai, j, bj]);
    i = ai + size; j = bj + size;
    if (size) ops.push(["equal", ai, i, bj, j]);
  }
  return ops;
}

// ---------------------------------------------------------------- matcher (as Matcher in azkar_counter.py)
// Counts full recitations: edit distance of the whole dhikr against any stretch of what was heard; a count is committed
// at the best end once speech has moved on 4 letters, or paused. Right after a count in continuous speech, an alignment
// anchored there lets the next repetition's opening (up to 30%) be missing at a quarter point a letter: said again and
// again, a phrase's first letters are often swallowed into the end of the one before.
class Matcher {
  constructor(z, start, tol) {
    this.id = z.id; this.P = [...(z.sk || "")]; this.m = this.P.length;
    this.wmap = z.wmap || new Array(this.m).fill(0);
    this.thr = Math.max(2, pyRound(tol * this.m));
    const nh = Math.max(1, pyRound(0.30 * this.m));
    this.acost = this.P.map((_, i) => (i < nh ? 0.25 : 1));
    this.lastCountT = null;                       // when the last recitation was counted
    this.reset(start, false);
  }
  reset(start, anchored) {
    this.pos = start;
    this.D = Array.from({ length: this.m + 1 }, (_, j) => j);
    this.S = new Array(this.m + 1).fill(start);
    this.A = null;
    if (anchored) { this.A = [0]; for (let j = 1; j <= this.m; j++) this.A[j] = this.A[j - 1] + this.acost[j - 1]; }
    this.anchor = start;
    this.best = null;
  }
  step(text) {
    const out = [], P = this.P, m = this.m;
    if (!m) { this.pos = text.length; return out; }
    while (this.pos < text.length) {
      const c = text[this.pos], Dp = this.D, Sp = this.S;
      const D = new Array(m + 1).fill(0), S = new Array(m + 1).fill(this.pos + 1);
      for (let j = 1; j <= m; j++) {
        const a = Dp[j - 1] + (P[j - 1] === c ? 0 : 1), b = Dp[j] + 1, d = D[j - 1] + 1;
        if (a <= b && a <= d) { D[j] = a; S[j] = Sp[j - 1]; }
        else if (b <= d) { D[j] = b; S[j] = Sp[j]; }
        else { D[j] = d; S[j] = S[j - 1]; }
      }
      if (this.A) {
        const Ap = this.A, A = new Array(m + 1);
        A[0] = Ap[0] + 1; let mn = A[0];
        for (let j = 1; j <= m; j++) {
          A[j] = Math.min(Ap[j - 1] + (P[j - 1] === c ? 0 : 1), Ap[j] + 1, A[j - 1] + this.acost[j - 1]);
          if (A[j] < mn) mn = A[j];
        }
        this.A = mn <= this.thr ? A : null;
        if (this.A && A[m] < D[m]) { D[m] = A[m]; S[m] = this.anchor; }
      }
      this.D = D; this.S = S;
      const end = this.pos;
      this.pos++;
      if (D[m] <= this.thr + 1e-9 && (this.best === null || D[m] < this.best[0] - 1e-9)) this.best = [D[m], end, S[m]];
      if (this.best !== null && end - this.best[1] >= 4) out.push(this.commit(true));
    }
    return out;
  }
  commit(anchored) { const [, end, start] = this.best; this.best = null; this.lastCountT = now(); this.reset(end + 1, anchored); return [start, end]; }
  // the word the recitation has reached: where the cheapest alignment ends (a letter heard in order earns half a point,
  // an error costs one) — never ahead of what was heard
  partialWord() {
    if (!this.m) return -1;
    let best = null, bj = -1, bd = 0;
    const A = this.A;
    for (let j = 1; j <= this.m; j++) {
      const d = A ? Math.min(this.D[j], A[j]) : this.D[j], sc = d - 0.5 * j;
      if (best === null || sc <= best + 1e-9) { best = sc; bj = j; bd = d; }
    }
    if (bj < 2 || bd > Math.max(2, 0.4 * bj)) return -1;
    return this.wmap[bj - 1];
  }
  idleCommit(text) { if (this.best === null) return []; const hit = this.commit(false); this.step(text); return [hit]; }
}

// is the reciter between phrases? quiet relative to the voice and to the room's own noise
class Pause {
  constructor() { this.peak = 0; this.noise = null; this.quiet = 0; this.speech = false; }
  push(x) {
    for (let i = 0; i + 160 <= x.length; i += 160) {
      let s2 = 0;
      for (let k = i; k < i + 160; k++) s2 += x[k] * x[k];
      const rms = Math.sqrt(s2 / 160) + 1e-12;
      this.peak = Math.max(rms, this.peak * 0.9995);
      if (this.noise === null) this.noise = rms;
      this.noise = rms < this.noise ? 0.9 * this.noise + 0.1 * rms : this.noise * 1.002;
      if (rms < Math.max(0.003, Math.min(0.25 * this.peak, Math.max(0.05 * this.peak, 2.2 * this.noise)))) this.quiet++;
      else { this.quiet = 0; this.speech = true; }
    }
  }
}

// ---------------------------------------------------------------- the model, streamed (as LiveStream)
let sess = null, units = null, blank = 0, T = 61, CHUNK = 48, inNames = [], outNames = [], stateInit = null;
const status = { ready: false, loading: false, error: null, note: "" };

function zeroStates() {
  const st = {};
  for (const [name, { type, dims }] of Object.entries(stateInit)) {
    const n = dims.reduce((a, b) => a * b, 1);
    st[name] = type === "int64" ? new ort.Tensor("int64", new BigInt64Array(n), dims) : new ort.Tensor("float32", new Float32Array(n), dims);
  }
  return st;
}

class Stream {
  constructor() {
    this.audio = new Float32Array(PAD); this.base = 0; this.nextFrame = 0;
    this.feats = new Float32Array(0); this.states = zeroStates(); this.prev = null;
    this.sk = []; this.conf = []; this.raw = ""; this.lastNew = now(); this.skText = "";
  }
  async run() {
    while (this.feats.length >= T * 80) {
      const feed = { x: new ort.Tensor("float32", this.feats.slice(0, T * 80), [1, T, 80]), ...this.states };
      const res = await sess.run(feed);
      for (const o of outNames.slice(1)) this.states[o.slice(4)] = res[o];
      this.feats = this.feats.slice(CHUNK * 80);
      const lp = res[outNames[0]], [, F, V] = lp.dims, d = lp.data;
      for (let t = 0; t < F; t++) {
        let u = 0, best = -Infinity;
        for (let k = 0; k < V; k++) { const v = d[t * V + k]; if (v > best) { best = v; u = k; } }
        if (u !== blank && u !== this.prev) {
          const unit = units[u], c = Math.exp(best);
          this.raw += unit;
          for (const ch of unit) if (skelPush(this.sk, ch)) this.conf.push(c);
          this.lastNew = now();
        }
        this.prev = u;
      }
    }
    this.skText = this.sk.join("");
  }
  async feed(x) {
    const a = new Float32Array(this.audio.length + x.length); a.set(this.audio); a.set(x, this.audio.length); this.audio = a;
    const total = this.base + this.audio.length, avail = total < FL ? 0 : 1 + Math.floor((total - FL) / FS);
    if (avail > this.nextFrame) {
      const s = this.nextFrame * FS - this.base, e = (avail - 1) * FS + FL - this.base;
      const f = fbank(this.audio.subarray(s, e)), nf = new Float32Array(this.feats.length + f.length);
      nf.set(this.feats); nf.set(f, this.feats.length); this.feats = nf;
      this.nextFrame = avail;
      const cut = this.nextFrame * FS - this.base;
      this.audio = this.audio.slice(cut); this.base += cut;
    }
    await this.run();
  }
  async flush() {
    await this.feed(new Float32Array(TAIL));
    if (this.feats.length) {
      const n = this.feats.length / 80, nf = new Float32Array(T * 80).fill(Math.log(EPS));
      nf.set(this.feats); this.feats = nf;
      if (n) await this.run();
    }
  }
}

// ---------------------------------------------------------------- the model's stream, started afresh at a pause once a
// repetition has been heard in full (as Ears): said again and again, a phrase's opening is often lost because the model
// still "remembers" the last one; a fresh start hears every repetition the way it heard the first
class Ears {
  constructor() {
    this.cur = new Stream(); this.seed = 0; this.baseSk = []; this.baseConf = []; this.baseRaw = "";
    this.pause = new Pause(); this.restartedInPause = false; this.restarts = 0; this.last = now();
  }
  get sk() { return this.baseSk.concat(this.cur.sk.slice(this.seed)); }
  get conf() { return this.baseConf.concat(this.cur.conf.slice(this.seed)); }
  get raw() { return this.baseRaw + this.cur.raw; }
  async run(fn) { const n0 = this.cur.sk.length; await fn(); if (this.cur.sk.length > n0) { this.last = now(); return true; } return false; }
  async feed(x) {
    await this.run(() => this.cur.feed(x));
    this.pause.push(x);
    if (this.pause.quiet * 10 < 120) this.restartedInPause = false;
  }
  canRestart() { return this.pause.speech && !this.restartedInPause && this.pause.quiet * 10 >= 120; }
  async restart() {
    const got = await this.run(() => this.cur.flush());
    this.baseSk.push(...this.cur.sk.slice(this.seed)); this.baseConf.push(...this.cur.conf.slice(this.seed)); this.baseRaw += this.cur.raw;
    this.cur = new Stream(); this.seed = 0;
    if (this.baseSk.length) { this.cur.sk = [this.baseSk[this.baseSk.length - 1]]; this.cur.conf = [0]; this.seed = 1; }
    this.restartedInPause = true; this.restarts++;
    return got;
  }
  async flush() { await this.run(() => this.cur.flush()); }
}

// ---------------------------------------------------------------- listening session (as ListenSession)
let session = null;
class Session {
  constructor(tol) { this.stream = new Ears(); this.matcher = null; this.trigger = null; this.tol = tol; this.recent = {}; }
  setDhikr(z) {
    if (!z) { this.matcher = this.trigger = null; return; }
    if (!this.matcher || this.matcher.id !== z.id) {
      let n = this.stream.sk.length; const old = this.matcher;
      // The page moves on 0.75 s after a dhikr's last count; said straight through (33, 33, 33), the next one has
      // already begun by then. What was heard since that last count belongs to the new dhikr.
      if (old && old.lastCountT !== null && now() - old.lastCountT < 2.5) n = Math.min(n, old.anchor);
      this.matcher = new Matcher(z, n, this.tol);
      this.trigger = new Matcher(z, n, 0.35);      // "a full repetition was just heard" (independent of the count setting)
    }
  }
  slips(start, end) {
    const M = this.matcher, heard = this.stream.sk.slice(start, end + 1), conf = this.stream.conf.slice(start, end + 1);
    const found = new Map();
    for (const [tag, a0, a1, b0, b1] of opcodes(M.P, heard)) {
      if (tag !== "replace" || a1 - a0 !== b1 - b0) continue;
      for (let k = 0; k < a1 - a0; k++) {
        const key = M.P[a0 + k] + "|" + heard[b0 + k];
        if (CONFUSABLE[key] && conf[b0 + k] >= 0.5) found.set(`${M.wmap[a0 + k]}|${key}`, [M.wmap[a0 + k], M.P[a0 + k], heard[b0 + k]]);
      }
    }
    return [...found.values()];
  }
  match(idle) {
    const M = this.matcher, Tr = this.trigger, text = this.stream.sk;
    const hits = M.step(text);
    Tr.step(text);
    if (idle && now() - this.stream.last > 0.9) { hits.push(...M.idleCommit(text)); Tr.idleCommit(text); }
    for (const [s, e] of hits) {
      const rec = (this.recent[M.id] = this.recent[M.id] || []);
      rec.push(this.slips(s, e));
      if (rec.length > 5) rec.splice(0, rec.length - 5);
    }
    return hits.length;
  }
  async process(z, idle) {
    if (!this.matcher) return [0, []];
    let gained = this.match(idle);
    if (this.stream.canRestart() && this.trigger.best !== null) { if (await this.stream.restart()) gained += this.match(idle); }
    return [gained, this.hints(this.matcher.id, z)];
  }
  hints(id, z) {
    const rec = this.recent[id] || [];
    if (!rec.length) return [];
    const tally = new Map();
    for (const s of rec) for (const k of s) { const key = k.join("|"); tally.set(key, [k, (tally.get(key) || [k, 0])[1] + 1]); }
    const need = z.target <= 3 ? 1 : 2, words = z.qwords || [];
    return [...tally.values()].sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= need).slice(0, 4).map(([[wi, exp, heard], n]) => ({
      wi, word: words[wi] || "", expected: exp, heard, what: CONFUSABLE[exp + "|" + heard], times: n, of: rec.length,
    }));
  }
}

// ---------------------------------------------------------------- loading the model (downloaded once, then offline)
async function modelBytes(base) {
  const man = await (await fetch(base + "manifest.json", { cache: "no-cache" }).catch(() => caches.match(base + "manifest.json"))).json();
  const cache = await caches.open(MODEL_CACHE);
  const total = man.parts.reduce((a, p) => a + p.size, 0), buf = new Uint8Array(total);
  let off = 0;
  for (const p of man.parts) {
    const url = new URL(base + p.file, self.location.href).href;
    let res = await cache.match(url), bytes;
    if (res) bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes || bytes.length !== p.size) {
      status.note = `Downloading the listener (one time) — ${Math.round((off / total) * 100)}%`;
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(`model download failed (${r.status})`);
      const reader = r.body.getReader(), chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        status.note = `Downloading the listener (one time) — ${Math.round(((off + got) / total) * 100)}%`;
      }
      bytes = new Uint8Array(got);
      let o = 0; for (const c of chunks) { bytes.set(c, o); o += c.length; }
      if (bytes.length !== p.size) throw new Error("model download incomplete — try again on Wi-Fi");
      await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
    }
    buf.set(bytes, off); off += bytes.length;
  }
  for (const k of await cache.keys()) if (!man.parts.some((p) => k.url.endsWith("/" + p.file))) await cache.delete(k);
  return { buf, man };
}

async function load(base) {
  if (sess || status.loading) return;
  Object.assign(status, { loading: true, error: null, note: "Loading the listener…" });
  try {
    const { buf, man } = await modelBytes(base);
    status.note = "Starting the listener…";
    ort.env.wasm.wasmPaths = new URL("./ort/", self.location.href).href;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    ort.env.wasm.simd = true;
    sess = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    T = man.T; CHUNK = man.chunk; blank = man.blank; units = man.units; stateInit = man.states;
    outNames = sess.outputNames; inNames = sess.inputNames;
    const warm = new Stream(); await warm.feed(new Float32Array(SR / 2));
    Object.assign(status, { ready: true, loading: false, note: "", threads: ort.env.wasm.numThreads });
  } catch (e) {
    Object.assign(status, { ready: false, loading: false, error: String(e && e.message || e), note: "" });
  }
}

// ---------------------------------------------------------------- messages from the page
let queue = Promise.resolve();
self.onmessage = (ev) => {
  const { id, op, arg } = ev.data;
  queue = queue.then(async () => {
    let out;
    try {
      if (op === "load") { load(arg.base); out = { ...status }; }
      else if (op === "status") out = { ...status };
      else if (op === "start") {
        if (!sess) out = { ok: false, ...status };
        else { session = new Session(Math.min(0.45, Math.max(0.15, Number(arg.tolerance) || 0.3))); out = { ok: true }; }
      } else if (op === "audio") {
        if (!session) out = { ok: false, error: "not listening" };
        else {
          const z = arg.z;
          if (arg.pcm && arg.pcm.length) await session.stream.feed(arg.pcm);
          session.setDhikr(z && z.sk ? z : null);
          const [gained, hints] = session.matcher ? await session.process(z, true) : [0, []];
          out = { ok: true, gained, hints, heard: [...session.stream.raw].slice(-60).join(""),
                  pos: session.matcher ? session.matcher.partialWord() : -1, voice: !!(z && z.sk) };
        }
      } else if (op === "stop") {
        const s = session; session = null;
        let gained = 0, hints = [];
        if (s) { await s.stream.flush(); if (s.matcher && arg.z) { s.stream.last = 0; [gained, hints] = await s.process(arg.z, true); } }
        out = { ok: true, gained, hints };
      } else if (op === "testsession") {   // a whole recording through the session, on the recording's own clock
        const S = new Session(arg.tol); let gained = 0; const pos = [];
        CLOCK = 1000;
        try {
          for (let i = 0; i < arg.pcm.length; i += 4000) {
            CLOCK += 0.25;
            await S.stream.feed(arg.pcm.subarray(i, i + 4000)); S.setDhikr(arg.z);
            gained += (await S.process(arg.z, true))[0]; pos.push(S.matcher.partialWord());
          }
          await S.stream.flush(); S.stream.last = 0; gained += (await S.process(arg.z, true))[0];
        } finally { CLOCK = null; }
        out = { gained, restarts: S.stream.restarts, sk: S.stream.sk.join(""), pos };
      } else if (op === "test") {          // feeds a whole recording in 250 ms pieces (self-test)
        const st = new Stream(); const x = arg.pcm, t0 = performance.now();
        for (let i = 0; i < x.length; i += 4000) await st.feed(x.subarray(i, i + 4000));
        await st.flush();
        out = { raw: st.raw, sk: st.sk.join(""), conf: st.conf, ms: performance.now() - t0, threads: ort.env.wasm.numThreads, fb: arg.fb ? Array.from(fbank(x.subarray(0, 4000))) : undefined };
      }
    } catch (e) { out = { ok: false, error: String(e && e.message || e) }; }
    self.postMessage({ id, out });
  });
};
