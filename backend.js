// The app's "server", running in the phone's browser: the same /api/... the PC version's azkar_counter.py answers
// (counts, history, settings, custom adhkar, listening), kept on the phone (localStorage), with the listener in a
// worker (listener.js). The page itself is the PC page, unchanged in how it talks to its server.
(() => {
  "use strict";
  const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const PERIODS = ["morning", "evening", "sleep", ...PRAYERS];
  // "both" = morning and evening; "prayer" = after every prayer, "prayer_fm" = after Fajr and Maghrib, "prayer_fajr" = Fajr
  const inPeriod = (z, p) => z.period === p || (z.period === "both" && (p === "morning" || p === "evening"))
    || (PRAYERS.includes(p) && (z.period === "prayer" || (z.period === "prayer_fm" && (p === "fajr" || p === "maghrib")) || (z.period === "prayer_fajr" && p === "fajr")));
  const DAY_START_HOUR = 3;            // a day's adhkar run until 3 am: a late ʿIshāʾ or bedtime set stays on its evening
  const KEY = "azkar.store.v1";
  const realFetch = window.fetch.bind(window);
  const DATA = realFetch("azkar.json").then((r) => r.json());

  // ---------------------------------------------------------------- store (as load_store / save_store)
  const pad = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(Date.now() - DAY_START_HOUR * 3600e3); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const tkey = (t) => (t < "03:00" ? "~" : "") + t;          // after midnight sorts after the evening
  const hhmm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const blankDay = () => Object.fromEntries(PERIODS.map((p) => [p, {}]));

  function periodSummary(data, defaults) {
    const all = defaults.concat(data.custom_azkar || []), out = {};
    for (const p of PERIODS) {
      const items = all.filter((z) => inPeriod(z, p));
      const counts = (data.progress || {})[p] || {};
      const done = items.filter((z) => (counts[z.id] || 0) >= z.target).length;
      const times = Object.values(((data.done_at || {})[p]) || {}).sort((a, b) => (tkey(a) < tkey(b) ? -1 : 1));
      const start = (data.started || {})[p] || times[0] || null;
      out[p] = [done, items.length, start, times.length ? times[times.length - 1] : null];
    }
    return out;
  }
  function save(data) { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {} }
  function load(D) {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) {}
    if (!data) {
      data = { date: today(), progress: blankDay(), done_at: blankDay(), started: {}, custom_azkar: [], history: {}, settings: { ...D.settings, located: false } };
      if (D.seed) {                               // history and settings brought over from the PC version
        data.history = { ...(D.seed.history || {}) };
        data.settings = { ...D.settings, ...(D.seed.settings || {}) };
        const t = D.seed.today;
        if (t && t.date === data.date) Object.assign(data, { progress: { ...blankDay(), ...t.progress }, done_at: { ...blankDay(), ...t.done_at }, started: t.started || {} });
      }
      save(data);
    }
    const had = data.settings || {};
    data.settings = { ...D.settings, ...had };
    if (!("located" in had)) data.settings.located = true;      // phones set up before this version already chose their place
    data.custom_azkar = data.custom_azkar || [];
    data.history = data.history || {};
    if ((data.date || "") < today()) {                         // never backwards (a day saved after midnight by an older version)
      if (data.date) {
        data.history[data.date] = periodSummary(data, D.azkar);
        const keys = Object.keys(data.history).sort();
        for (const k of keys.slice(0, Math.max(0, keys.length - D.history_days))) delete data.history[k];
      }
      Object.assign(data, { date: today(), progress: blankDay(), done_at: blankDay(), started: {} });
      save(data);
    }
    for (const p of PERIODS) { data.progress[p] = data.progress[p] || {}; (data.done_at = data.done_at || {})[p] = data.done_at[p] || {}; }
    data.started = data.started || {};
    return data;
  }

  // ---------------------------------------------------------------- text helpers for custom adhkar (as to_qt / letter_skel)
  const SHORT = new Set("ًٌٍَُِّْ"), DROP = new Set("ڇؙ۪ۜ"), SMAP = { "ں": "ن", "۾": "م", "ٲ": "ء", "ـ": "ا", "آ": "ا" };
  function toQt(text) {
    const nonjoin = new Set("اأإآٱدذرزوؤةىء");
    let t = text.replace(/۝/g, " ").replace(/[ۖ-ۜ]/g, " ").replace(/([ً-ِْ])ّ/g, "ّ$1");
    const out = [];
    for (const ch of t) {
      if (ch === "ٰ") {
        let j = out.length - 1;
        while (j >= 0 && (("ً" <= out[j] && out[j] <= "ْ") || "ٓٔ".includes(out[j]))) j--;
        const base = j >= 0 ? out[j] : "";
        if (base && !nonjoin.has(base) && base !== "ـ" && !(out.length && out[out.length - 1] === "ـ")) out.push("ـ");
      }
      out.push(ch);
    }
    return out.join("").replace(/\s+/g, " ").trim();
  }
  function letterSkel(word) {
    const w = word.replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, "")
      .replace(/ٱ/g, "").replace(/[أإ]/g, "ء").replace(/ة/g, "ت").replace(/ى/g, "ا");
    return [...w];
  }
  function customSkel(arabic) {
    const words = toQt(arabic).split(" ").filter(Boolean), sk = [], wmap = [];
    words.forEach((w, i) => {
      for (let ch of letterSkel(w)) {
        if (SHORT.has(ch) || DROP.has(ch) || /\s/.test(ch)) continue;
        ch = SMAP[ch] || ch;
        if (sk.length && sk[sk.length - 1] === ch) continue;
        sk.push(ch); wmap.push(i);
      }
    });
    return { sk: sk.join(""), wmap, qwords: words };
  }
  function customSegments(z) {
    return [{ t: "text", words: toQt(z.arabic).split(" ").filter(Boolean).map((w) => ({ runs: [[w, ""]], rules: [], plain: w })) }];
  }
  const pub = (z) => {
    const o = { ...z };
    delete o.sk; delete o.wmap; delete o.qwords;
    o.voice = !!z.sk;
    if (!o.segments) o.segments = customSegments(z);
    return o;
  };

  // ---------------------------------------------------------------- the listener worker
  const worker = new Worker("listener.js", { type: "module" });
  let seq = 0;
  const waiting = new Map();
  worker.onmessage = (e) => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); if (f) f(e.data.out); };
  const call = (op, arg, transfer) => new Promise((res) => { const id = ++seq; waiting.set(id, res); worker.postMessage({ id, op, arg }, transfer || []); });
  // Load the model once the page is cross-origin isolated (the service worker's headers), so it can use several cores.
  const startLoad = () => { if (!startLoad.done) { startLoad.done = true; call("load", { base: new URL("model/", location.href).href }); } };
  // (the Android app's own listener, when it runs the model itself, needs none of this: window.__azEarOn)
  if (window.__azEarOn) { /* the model is the phone's */ }
  else if (window.crossOriginIsolated || !("serviceWorker" in navigator)) startLoad();
  else setTimeout(startLoad, 6000);     // first visit: the page reloads under the service worker before this
  window.__azkarStartLoad = startLoad;
  let lastZ = null;

  // ---------------------------------------------------------------- the API
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  async function api(path, query, method, body) {
    const D = await DATA;
    const byId = () => { const s = load(D), m = {}; for (const z of D.azkar.concat(s.custom_azkar)) m[z.id] = z; return m; };
    const engine = async () => (window.__azEarOn && window.__azEarStatus ? window.__azEarStatus() : await call("status"));
    if (path === "/api/engine") return json(await engine());
    if (path === "/api/state") {
      const s = load(D);
      return json({ date: s.date, azkar: D.azkar.concat(s.custom_azkar).map(pub), settings: s.settings, engine: await engine(),
        progress: s.progress, done_at: s.done_at, started: s.started,
        history: Object.keys(s.history).sort().slice(-6).map((d) => ({ date: d, ...s.history[d] })) });
    }
    if (method !== "POST") return json({ error: "Not Found" }, 404);
    if (path === "/api/listen/audio") {
      const z = byId()[query.get("id") || ""] || null;
      lastZ = z;
      const pcm = body instanceof ArrayBuffer ? new Float32Array(body.slice(0, body.byteLength - (body.byteLength % 4))) : new Float32Array(0);
      return json(await call("audio", { pcm, z }, [pcm.buffer]));
    }
    if (path === "/api/listen/frames") {             // what the Android app's own listener heard (its frames)
      const z = byId()[query.get("id") || ""] || null;
      lastZ = z;
      let o = {};
      try { o = typeof body === "string" ? JSON.parse(body) : {}; } catch (_) {}
      return json(await call("frames", { o, z }));
    }
    let b = {};
    try { b = typeof body === "string" && body ? JSON.parse(body) : {}; } catch (_) { return json({ error: "Invalid JSON" }, 400); }
    if (path === "/api/progress") { progress(D, b); return json({ ok: true }); }
    if (path === "/api/listen/start") return json(await call("start", { tolerance: b.tolerance, method: b.method, native: !!b.native, letters: b.letters, base: new URL("model/", location.href).href }));
    if (path === "/api/listen/stop") { const z = lastZ; lastZ = null; return json(await call("stop", { z })); }
    if (path === "/api/settings") {
      const s = load(D);
      for (const [k, v] of Object.entries(b)) if (k in D.settings && ["number", "boolean", "string"].includes(typeof v)) s.settings[k] = v;
      save(s);
      return json({ ok: true, settings: s.settings });
    }
    if (path === "/api/custom/delete") {
      const s = load(D);
      s.custom_azkar = s.custom_azkar.filter((z) => z.id !== b.id);
      for (const p of PERIODS) { delete s.progress[p][b.id]; delete s.done_at[p][b.id]; }
      save(s);
      return json({ ok: true });
    }
    if (path === "/api/reset") {
      if (!PERIODS.includes(b.period)) return json({ error: "Invalid period" }, 400);
      const s = load(D);
      s.progress[b.period] = {}; s.done_at[b.period] = {}; delete s.started[b.period];
      save(s);
      return json({ ok: true });
    }
    if (path === "/api/custom") {
      const title = String(b.title || "").trim(), arabic = String(b.arabic || "").trim();
      const period = b.period || "both";
      let target = parseInt(b.target, 10); target = Number.isFinite(target) ? Math.max(1, Math.min(1000, target)) : 33;
      if (!["morning", "evening", "both", "sleep", "prayer"].includes(period) || !title || !arabic) return json({ error: "Title and Arabic text are required" }, 400);
      const s = load(D);
      const item = { id: `custom_${Date.now()}`, period, title, arabic, translation: String(b.translation || "").trim() || "Custom dhikr",
        target, match_phrases: [String(b.phrase || "").trim() || arabic], source: "Custom", ...customSkel(arabic) };
      if (!item.sk) { delete item.sk; delete item.wmap; }
      s.custom_azkar.push(item);
      save(s);
      return json(pub(item), 201);
    }
    return json({ error: "Not Found" }, 404);
  }
  function progress(D, body) {
    const items = Array.isArray(body.items) ? body.items : [body];
    const s = load(D), targets = {};
    for (const z of D.azkar.concat(s.custom_azkar)) targets[z.id] = z.target;
    for (const it of items) {
      if (!it || !PERIODS.includes(it.period) || typeof it.id !== "string" || !Number.isInteger(it.count)) continue;
      const c = Math.max(0, it.count);
      if (c > 0 && !s.started[it.period]) s.started[it.period] = hhmm();
      s.progress[it.period][it.id] = c;
      if (c >= (targets[it.id] ?? 1e9)) { if (!s.done_at[it.period][it.id]) s.done_at[it.period][it.id] = hhmm(); }
      else delete s.done_at[it.period][it.id];
    }
    save(s);
  }

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    const i = url.pathname.indexOf("/api/");
    if (url.origin !== location.origin || i < 0) return realFetch(input, init);
    return api(url.pathname.slice(i), url.searchParams, (init.method || "GET").toUpperCase(), init.body);
  };
  const realBeacon = navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null;
  navigator.sendBeacon = (u, data) => {
    const url = new URL(u, location.href);
    if (url.pathname.includes("/api/progress")) {        // localStorage is synchronous, so this lands even as the page closes
      try { const D = window.__azkarData; if (D) { progress(D, JSON.parse(data)); return true; } } catch (_) {}
      window.fetch(u, { method: "POST", body: data });
      return true;
    }
    return realBeacon ? realBeacon(u, data) : false;
  };
  DATA.then((D) => { window.__azkarData = D; });

  // ---------------------------------------------------------------- backup (export / import the counts and history)
  window.azkarBackup = {
    export() { return localStorage.getItem(KEY) || "{}"; },
    import(text) {
      const d = JSON.parse(text);
      if (!d || typeof d !== "object" || !d.progress || !d.history) throw new Error("Not an azkar backup");
      if (d.history && !d.date) d.date = today();
      localStorage.setItem(KEY, JSON.stringify(d));
    },
  };
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
})();
