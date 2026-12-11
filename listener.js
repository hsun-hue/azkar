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

// ---------------------------------------------------------------- the new way to count: following the letters
// The model says, every 40 ms, how likely each of its units is being heard; each unit is one letter of the skeleton
// (or none). Summed per letter, a frame says how likely each letter is right now. A dhikr is a fixed sequence of
// letters, and a recitation of it is a path through the frames that takes its letters in order. Scored against the
// best free reading of the same frames (which scores 0), a real recitation stays near 0 and anything else falls far
// below. A count is the path reaching the last letter with a good score — at once, without waiting for more words.
// State (j, k): the recitation has reached letter j, and the last k letters were not really heard (left out, or
// heard as another letter); k may not pass K, so a path cannot run ahead of the voice through letters nobody said.
const NEG = -1e9;
const CONF_LETTER = { "ح": "ه", "ه": "ح", "ع": "ء", "ء": "ع", "ق": "ك", "ص": "س", "ض": "د", "ط": "ت", "ظ": "ز", "ذ": "ز", "ث": "س", "غ": "خ", "خ": "ه" };
// the model's units by letter: class 0 is "nothing new" (the blank, a bare vowel), class i + 1 is LETTERS[i]
function letterClasses(units, blank) {
  const sk = units.map((u, i) => { if (i === blank) return ""; const o = []; for (const ch of u) skelPush(o, ch); return o.join(""); });
  const letters = [...new Set(sk.filter(Boolean))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join("");
  return { letters, ucls: Int32Array.from(sk.map((x) => (x ? letters.indexOf(x) + 1 : 0))) };
}
// one frame of the model's log-probabilities (lp[off .. off + V)) as log-probabilities per letter
function collapse(lp, off, V, ucls, C) {
  const q = new Float64Array(C), out = new Float32Array(C);
  for (let v = 0; v < V; v++) q[ucls[v]] += Math.exp(lp[off + v]);
  for (let c = 0; c < C; c++) out[c] = Math.log(Math.max(q[c], 1e-12));
  return out;
}
// stretches of a dhikr that may be left out: an opening isti'ādhah or basmalah set off by ۝ (the letters' word span)
function optionalSpans(z) {
  const words = (t) => t.split(/\s+/).filter((w) => /[\u0621-\u064A\u0671-\u06D3]/.test(w));
  const segs = String(z.arabic || "").split("\u06DD"), wmap = z.wmap || [];
  if (segs.length < 2 || !wmap.length) return [];
  const total = segs.reduce((a, g) => a + words(g).length, 0);
  if (z.qwords && z.qwords.length && z.qwords.length !== total) return [];
  const spans = []; let w0 = 0;
  for (const g of segs) {
    const ws = words(g), w1 = w0 + ws.length;
    if (ws.length && ws.length <= 6 && /^(أَعُوذُ|بِسْمِ)/.test(ws[0])) {
      let a = wmap.findIndex((w) => w >= w0), b = wmap.findIndex((w) => w >= w1);
      if (b < 0) b = wmap.length;
      if (a >= 0 && b > a && b < wmap.length) spans.push([a, b]);
    }
    w0 = w1;
  }
  return spans;
}
class Spotter {
  constructor(z, tol, letters) {
    const sk = [...(z.sk || "")], m = (this.m = sk.length);
    this.id = z.id; this.wmap = z.wmap || new Array(m).fill(0);
    this.P = Int32Array.from(sk.map((c) => letters.indexOf(c) + 1));          // 0: a letter the model has not (never heard)
    this.alt = Int32Array.from(sk.map((c) => (CONF_LETTER[c] ? letters.indexOf(CONF_LETTER[c]) + 1 : 0)));
    this.thr = -2 * tol; this.skip = -3; this.sub = -3.5; this.ins = -2.5; this.bad = -4; this.K = 3; this.wait = 2; this.recentMin = -6;
    // where a recitation may begin: its first letters perhaps swallowed (said again and again, a phrase's opening often
    // runs into the end of the one before), or after an opening that may be left out
    const spans = optionalSpans(z);
    this.starts = new Map();
    for (const o of [0, ...spans.filter(([a]) => a === 0).map(([, b]) => b)])
      for (let j = 0; j <= Math.min(3, m - 1); j++) if (o + j < m) this.starts.set(o + j, Math.max(this.starts.get(o + j) ?? NEG, -1.5 * j));
    this.jumps = spans.filter(([a]) => a > 0);                                // [a, b): from letter a - 1 straight to letter b
    this.a = Array.from({ length: this.K + 1 }, () => new Float64Array(m).fill(NEG));
    this.s = Array.from({ length: this.K + 1 }, () => new Int32Array(m));
    this.rc = Array.from({ length: this.K + 1 }, () => new Float64Array(m));
    this.best = null; this.doneUntil = -1; this.lastCountT = null; this.lastEnd = -1;
  }
  // one frame (letter log-probabilities, its absolute index); a count is [start frame, end frame, score per letter]
  step(lq, t) {
    const { m, K, P, alt } = this;
    if (!m) return null;
    let mx = -Infinity; for (let c = 0; c < lq.length; c++) if (lq[c] > mx) mx = lq[c];
    const e = new Float64Array(m), good = new Uint8Array(m), stay = new Float64Array(m), r0 = lq[0] - mx;
    for (let j = 0; j < m; j++) {
      const el = P[j] > 0 ? lq[P[j]] - mx : NEG, ea = alt[j] > 0 ? lq[alt[j]] - mx - 1 : NEG, h = Math.max(el, ea);
      e[j] = Math.max(h, this.sub); good[j] = h >= this.bad ? 1 : 0; stay[j] = Math.max(r0, el, this.ins);
    }
    // with each path, how well its last half second or so was heard (for the highlight: a path running ahead of the
    // voice through letters nobody said pays for it here, at once)
    const a = this.a, s = this.s, rc = this.rc, L = 0.9;
    const na = a.map((row) => row.map((v, j) => v + stay[j])), ns = s.map((row) => Int32Array.from(row)), nr = rc.map((row) => row.map((v, j) => L * v + stay[j]));
    const offer = (k, j, v, st, r) => { if (k <= K && v > na[k][j]) { na[k][j] = v; ns[k][j] = st; nr[k][j] = r; } };
    for (let kf = 0; kf <= K; kf++) {
      const ak = a[kf], sk = s[kf], rk = rc[kf];
      for (let j = 1; j < m; j++) {
        if (ak[j - 1] > NEG / 2) offer(good[j] ? 0 : kf + 1, j, ak[j - 1] + e[j], sk[j - 1], L * rk[j - 1] + e[j]);
        if (j >= 2 && ak[j - 2] > NEG / 2) offer(kf + 1 + (good[j] ? 0 : 1), j, ak[j - 2] + e[j] + this.skip, sk[j - 2], L * rk[j - 2] + e[j] + this.skip);
      }
      for (const [ja, jb] of this.jumps) if (ak[ja - 1] > NEG / 2) offer(good[jb] ? 0 : kf + 1, jb, ak[ja - 1] + e[jb] - 2, sk[ja - 1], L * rk[ja - 1] + e[jb] - 2);
    }
    for (const [j, pen] of this.starts) offer(good[j] ? 0 : 1, j, pen + e[j], t, pen + e[j]);
    for (let k = 0; k <= K; k++) for (let j = 0; j < m; j++) if (ns[k][j] <= this.doneUntil) na[k][j] = NEG;
    this.a = na; this.s = ns; this.rc = nr;
    const sc = na[0][m - 1];
    if (sc >= this.thr * m && (this.best === null || sc > this.best[0])) this.best = [sc, t, ns[0][m - 1]];
    if (this.best !== null && t > this.best[1] && (t - this.best[1] >= this.wait || (P[m - 1] > 0 ? lq[P[m - 1]] - mx : NEG) < Math.max(r0, -0.5)))
      return this.commit();
    return null;
  }
  commit() {
    const [sc, end, st] = this.best;
    this.best = null; this.doneUntil = end; this.lastEnd = end; this.lastCountT = now();
    for (let k = 0; k <= this.K; k++) for (let j = 0; j < this.m; j++) if (this.s[k][j] <= end) this.a[k][j] = NEG;
    return [st, end, sc / this.m];
  }
  // at the end of listening: a recitation that reached its last letter well counts, even without frames after it
  idleCommit() { return this.best === null ? [] : [this.commit()]; }
  // the word the recitation has reached (never ahead of what was heard), or -1: the furthest letter a path got to by
  // hearing it well. (Not the best-scoring path: a fresh start on a repeated word — the second lā of "lā ilāha illā
  // llāhu waḥdahu lā sharīka lah", another Allāhumma — scores as well as the recitation itself, but has not got as far.)
  partialWord() {
    const a0 = this.a[0], r0 = this.rc[0];
    for (let j = this.m - 1; j >= 0; j--) if (a0[j] >= -3 - 0.6 * (j + 1) && r0[j] >= this.recentMin) return this.wmap[j];
    return -1;
  }
}

// ---------------------------------------------------------------- the model, streamed (as LiveStream)
let sess = null, units = null, blank = 0, T = 61, CHUNK = 48, inNames = [], outNames = [], stateInit = null, LC = null;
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
        if (this.frames) this.frames.push({ lq: collapse(d, t * V, V, LC.ucls, LC.letters.length + 1), u, p: Math.exp(best), n: this.sk.length });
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

// ---------------------------------------------------------------- the phone's own listener (the Android app): it runs the
// model itself and sends each 0.48 s as 12 frames of letter log-probabilities with the model's first guess
class NativeStream {
  constructor(letters) { this.letters = letters; this.sk = []; this.conf = []; this.raw = ""; this.last = now(); this.prev = null; this.frames = []; this.restarts = 0; }
  push(o) {
    const C = o.c, bin = atob(o.f), b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    const f = new Float32Array(b.buffer), F = o.u.length;
    for (let t = 0; t < F; t++) {
      const u = o.u[t];
      this.frames.push({ lq: f.subarray(t * C, (t + 1) * C), u, p: o.p[t] });
      if (u !== blank && u !== this.prev && units) {
        this.raw += units[u];
        for (const ch of units[u]) if (skelPush(this.sk, ch)) this.conf.push(o.p[t]);
        this.last = now();
      }
      this.prev = u;
      this.frames[this.frames.length - 1].n = this.sk.length;
    }
  }
  canRestart() { return false; }
  async restart() { return false; }
  async flush() {}
}

// ---------------------------------------------------------------- listening session (as ListenSession)
let session = null;
class Session {
  // method "old": the first-guess letters against the dhikr (Matcher); "new": the dhikr's letters followed through the
  // model's probabilities (Spotter). letters: the phone's own listener sends frames (NativeStream), with these letters.
  constructor(tol, method, letters) {
    this.tol = tol; this.method = method === "new" ? "new" : "old"; this.recent = {};
    this.stream = letters ? new NativeStream(letters) : new Ears();
    this.letters = letters || (LC && LC.letters) || "";
    this.matcher = null; this.trigger = null;
    if (this.method === "new") {
      if (!letters) this.stream.cur.frames = [];          // the page's own listener keeps each frame for the new way
      this.hist = []; this.h0 = 0; this.nf = 0; this.pending = [];
    }
  }
  setDhikr(z) {
    if (!z) { this.matcher = this.trigger = null; return; }
    if (this.matcher && this.matcher.id === z.id) return;
    if (this.method === "new") {
      this.take();
      const old = this.matcher;
      let from = this.nf;
      // The page moves on 0.75 s after a dhikr's last count; said straight through (33, 33, 33), the next one has
      // already begun by then. What was heard since that last count belongs to the new dhikr.
      if (old && old.lastCountT !== null && now() - old.lastCountT < 2.5) from = Math.max(old.lastEnd + 1, this.h0);
      this.matcher = new Spotter(z, this.tol, this.letters);
      this.matcher.chars = [...(z.sk || "")];
      for (let t = from; t < this.nf; t++) { const h = this.matcher.step(this.hist[t - this.h0].lq, t); if (h) this.pending.push(h); }
      return;
    }
    let n = this.stream.sk.length; const old = this.matcher;
    // The page moves on 0.75 s after a dhikr's last count; said straight through (33, 33, 33), the next one has
    // already begun by then. What was heard since that last count belongs to the new dhikr.
    if (old && old.lastCountT !== null && now() - old.lastCountT < 2.5) n = Math.min(n, old.anchor);
    this.matcher = new Matcher(z, n, this.tol);
    this.trigger = new Matcher(z, n, 0.35);      // "a full repetition was just heard" (independent of the count setting)
  }
  // the new way: the frames the stream has made since last time, kept a minute back (each with the first-guess
  // letters heard up to it, for the slips)
  take() {
    const src = this.stream instanceof NativeStream ? this.stream : this.stream.cur, got = src.frames || [];
    if (!got.length) return [];
    src.frames = [];
    const out = [];
    for (const f of got) { if (f.n === undefined) f.n = this.stream.sk.length; this.hist.push(f); out.push([f, this.nf++]); }
    if (this.hist.length > 1500) { const d = this.hist.length - 1500; this.hist.splice(0, d); this.h0 += d; }
    return out;
  }
  slips(start, end, P, wmap) {
    const heard = this.stream.sk.slice(start, end + 1), conf = this.stream.conf.slice(start, end + 1);
    const found = new Map();
    for (const [tag, a0, a1, b0, b1] of opcodes(P, heard)) {
      if (tag !== "replace" || a1 - a0 !== b1 - b0) continue;
      for (let k = 0; k < a1 - a0; k++) {
        const key = P[a0 + k] + "|" + heard[b0 + k];
        if (CONFUSABLE[key] && conf[b0 + k] >= 0.5) found.set(`${wmap[a0 + k]}|${key}`, [wmap[a0 + k], P[a0 + k], heard[b0 + k]]);
      }
    }
    return [...found.values()];
  }
  remember(id, sl) {
    const rec = (this.recent[id] = this.recent[id] || []);
    rec.push(sl);
    if (rec.length > 5) rec.splice(0, rec.length - 5);
  }
  match(idle) {
    const M = this.matcher, Tr = this.trigger, text = this.stream.sk;
    const hits = M.step(text);
    Tr.step(text);
    if (idle && now() - this.stream.last > 0.9) { hits.push(...M.idleCommit(text)); Tr.idleCommit(text); }
    for (const [s, e] of hits) this.remember(M.id, this.slips(s, e, M.P, M.wmap));
    return hits.length;
  }
  // the new way: every new frame through the dhikr's letters; at the end (final), a recitation that has reached its
  // last letter counts
  matchNew(final) {
    const M = this.matcher, hits = this.pending.splice(0);
    for (const [f, t] of this.take()) { const h = M.step(f.lq, t); if (h) hits.push(h); }
    if (final) hits.push(...M.idleCommit());
    for (const [st, end] of hits) {
      const fs = this.hist[st - this.h0 - 1], fe = this.hist[end - this.h0];
      const a = fs ? fs.n : 0, b = fe ? fe.n - 1 : this.stream.sk.length - 1;
      this.remember(M.id, b >= a ? this.slips(a, b, M.chars, M.wmap) : []);
    }
    return hits.length;
  }
  async process(z, idle, final) {
    if (!this.matcher) { if (this.method === "new") this.take(); return [0, []]; }
    if (this.method === "new") return [this.matchNew(final), this.hints(this.matcher.id, z)];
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

// the model's description alone (its units), for the phone's own listener: the page needs no model of its own then
async function manifestOnly(base) {
  if (units) return;
  const man = await (await fetch(base + "manifest.json", { cache: "no-cache" })).json();
  T = man.T; CHUNK = man.chunk; blank = man.blank; units = man.units; stateInit = man.states; LC = letterClasses(units, blank);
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
    T = man.T; CHUNK = man.chunk; blank = man.blank; units = man.units; stateInit = man.states; LC = letterClasses(units, blank);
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
        const tol = Math.min(0.45, Math.max(0.15, Number(arg.tolerance) || 0.3));
        if (arg.native) {                  // the phone's own listener: no model here, only what it is made of
          await manifestOnly(arg.base);
          session = new Session(tol, arg.method, String(arg.letters || LC.letters)); out = { ok: true, method: session.method };
        } else if (!sess) out = { ok: false, ...status };
        else { session = new Session(tol, arg.method); out = { ok: true, method: session.method }; }
      } else if (op === "audio" || op === "frames") {
        if (!session || (op === "frames") !== (session.stream instanceof NativeStream)) out = { ok: false, error: "not listening" };
        else {
          const z = arg.z;
          if (op === "audio" && arg.pcm && arg.pcm.length) await session.stream.feed(arg.pcm);
          if (op === "frames" && arg.o && arg.o.f) session.stream.push(arg.o);
          session.setDhikr(z && z.sk ? z : null);
          const [gained, hints] = await session.process(z, true);
          out = { ok: true, gained, hints, heard: [...session.stream.raw].slice(-60).join(""),
                  pos: session.matcher ? session.matcher.partialWord() : -1, voice: !!(z && z.sk) };
        }
      } else if (op === "stop") {
        const s = session; session = null;
        let gained = 0, hints = [];
        if (s) { await s.stream.flush(); if (s.matcher && arg.z) { s.stream.last = 0; [gained, hints] = await s.process(arg.z, true, true); } }
        out = { ok: true, gained, hints, heard: s ? [...s.stream.raw].slice(-60).join("") : "" };
      } else if (op === "testsession") {   // a whole recording through the session, on the recording's own clock
        const S = new Session(arg.tol || 0.3, arg.method); let gained = 0; const pos = [], at = [];
        CLOCK = 1000;
        try {
          for (let i = 0; i < arg.pcm.length; i += 4000) {
            CLOCK += 0.25;
            await S.stream.feed(arg.pcm.subarray(i, i + 4000)); S.setDhikr(arg.z);
            const g = (await S.process(arg.z, true))[0]; gained += g; if (g) at.push(+((i + 4000) / 16000).toFixed(2));
            pos.push(S.matcher.partialWord());
          }
          await S.stream.flush(); S.stream.last = 0; gained += (await S.process(arg.z, true, true))[0];
        } finally { CLOCK = null; }
        out = { gained, at, restarts: S.stream.restarts, sk: S.stream.sk.join(""), pos, method: S.method };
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
