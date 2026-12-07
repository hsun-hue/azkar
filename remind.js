// Prayer reminders: a notification some minutes after each prayer (after Fajr and ʿAṣr, with the morning and evening
// adhkār), delivered by the reminder server (push/) while the app is closed. The phone works out its next 30 days of
// reminder times from its own prayer times and hands them over with the push address its browser gives it; nothing
// else leaves the phone. On by default (Settings → Reminders); the phone still asks once for permission.
(() => {
  const SERVER = "https://azkar-reminders.htariq78-264.workers.dev".replace(/\/+$/, "");
  const LANG = "en";
  const T = {
    ask: (m) => `Prayer reminders are on: ${m} minutes after each prayer, with the morning and evening adhkār. Allow notifications so they can reach you.`,
    iosHome: "To get prayer reminders on iPhone, add this app to your Home Screen (Share → Add to Home Screen), then open it from there.",
    allow: "Allow notifications", later: "Not now", ok: "OK", test: "Send a test reminder",
    off: "Off.",
    unsupported: "This browser can't show notifications.",
    waiting: "Waiting for your permission.",
    denied: "Notifications are blocked for this app. Allow them in the phone's settings for this app, then come back.",
    on: (next) => `On${next ? ` — next: ${next}` : ""}. The phone sends the reminder server only its reminder times and a push address; nothing you recite leaves it.`,
    error: "Couldn't reach the reminder server — it will try again when you next open the app.",
    started: (next) => `Reminders on${next ? ` — next: ${next}` : ""}`,
    testSent: "Test sent — it should arrive in a few seconds",
    stopped: "Reminders off",
  };
  const P5 = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const KEY = "azkar.remind.v1";
  const st = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify({ ...st(), ...o })); } catch (_) {} };
  const el = (id) => document.getElementById(id);
  const ST = () => (typeof state !== "undefined" ? state : null);          // the page's state (a script-level const)
  const S = () => (ST() && ST().settings) || {};
  const on = () => S().reminders !== false;
  const minutes = () => Number(S().reminder_min) || 10;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const perm = () => ("Notification" in window ? Notification.permission : "unsupported");
  const pad = (n) => String(n).padStart(2, "0");
  const dayOf = (t) => { const d = new Date(t - 3 * 3600e3); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };   // the app's day runs to 3 am
  const setDone = (k) => { const l = itemsOf(k); return l.length > 0 && l.every((z) => isDone(z, k)); };
  const b64uDec = (s) => { const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  const label = (it) => it ? `${PRAYER_LABEL[it[1]]}, ${fmtTime(new Date(it[0]))}` : "";
  let busy = null, lastErr = false;

  // the next 30 days of reminders, minus today's prayers whose adhkār are already done
  function items() {
    const out = [], now = Date.now(), m = minutes(), base = new Date();
    base.setHours(12, 0, 0, 0);
    for (let d = 0; d < 30; d++) {
      const day = new Date(base); day.setDate(base.getDate() + d);
      const p = prayerTimes(day, S());
      for (const k of P5) {
        const t = Math.round(p[k].getTime() + m * 60000);
        if (!(t > now + 30000)) continue;
        if (dayOf(t) === state.date && setDone(k)) continue;
        out.push([t, k]);
      }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  async function serverKey(fresh) {
    if (!fresh && st().key) return st().key;
    const j = await (await fetch(SERVER + "/vapid", { cache: "no-store" })).json();
    save({ key: j.key });
    return j.key;
  }
  function sameKey(sub, key) {
    const a = sub.options && sub.options.applicationServerKey;
    if (!a) return true;
    const x = new Uint8Array(a), y = b64uDec(key);
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  async function subscription() {
    const reg = await navigator.serviceWorker.ready;
    let key = await serverKey(), sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) {                                   // the server's key changed: subscribe afresh
      key = await serverKey(true);
      if (!sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    }
    return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uDec(key) });
  }

  // hand the server this phone's next reminders (when anything that changes them has changed, or twice a day)
  async function sync(force) {
    if (!SERVER || !on() || !supported() || perm() !== "granted" || !ST() || !ST().date) { render(); return; }
    if (busy) return busy;
    busy = (async () => {
      try {
        const sub = await subscription(), s = S();
        const basis = JSON.stringify([sub.endpoint, LANG, minutes(), s.lat, s.lng, s.fajr_angle, s.isha_angle, s.asr_factor, new Date().getTimezoneOffset(), state.date, P5.filter(setDone)]);
        if (!force && st().basis === basis && Date.now() - (st().last || 0) < 12 * 3600e3 && st().ok) return;
        const id = st().id || (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
        const list = items();
        const res = await fetch(SERVER + "/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, sub: sub.toJSON(), lang: LANG, items: list }) });
        if (!res.ok) throw new Error("server " + res.status);
        save({ id, basis, last: Date.now(), ok: true, next: list[0] || null });
        lastErr = false;
      } catch (e) {
        lastErr = true; save({ ok: false });
        console.warn("reminders:", e && e.message);
      } finally {
        busy = null; render();
      }
    })();
    return busy;
  }

  async function stop() {
    const id = st().id;
    try { if (id && SERVER) await fetch(SERVER + "/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); } catch (_) {}
    try { const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (_) {}
    save({ ok: false, basis: null, next: null });
    render();
  }

  // the user's tap: ask for permission (straight from the tap, as iPhones require), then subscribe and sync
  async function allow() {
    let p = perm();
    try { if (p === "default") p = await Notification.requestPermission(); } catch (_) {}
    if (p === "granted") {
      await sync(true);
      if (st().ok) toast(T.started(label(st().next)), 4000);
    }
    render();
  }

  async function test() {
    await sync(true);
    const id = st().id;
    if (!id || !st().ok) return;
    try {
      const j = await (await fetch(SERVER + "/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })).json();
      toast(j.ok ? T.testSent : T.error, 3500);
    } catch (_) { toast(T.error, 3500); }
  }

  function render() {
    // home: one banner, only when there is something to do
    const b = el("remindBanner");
    if (b) {
      let msg = "", ask = false;
      const later = Date.now() - (st().later || 0) < 3 * 86400e3;
      if (SERVER && on() && !later) {
        if (ios && !standalone() && !("PushManager" in window && "Notification" in window && perm() === "granted")) msg = T.iosHome;
        else if (supported() && perm() === "default") { msg = T.ask(minutes()); ask = true; }
      }
      b.classList.toggle("hidden", !msg);
      if (msg) {
        el("remindText").textContent = msg;
        el("btnRemindAllow").classList.toggle("hidden", !ask);
        el("btnRemindLater").textContent = ask ? T.later : T.ok;
      }
    }
    // settings: what is happening
    const sec = el("remindSec");
    if (sec) {
      sec.classList.toggle("hidden", !SERVER);
      const chk = el("sRemind"), act = el("btnRemindAct"), note = el("remindNote");
      const want = chk ? chk.checked : on();
      let msg = T.off, btn = "";
      if (want) {
        if (ios && !standalone() && perm() !== "granted") msg = T.iosHome;
        else if (!supported()) msg = T.unsupported;
        else if (perm() === "denied") msg = T.denied;
        else if (perm() === "default") { msg = T.waiting; btn = T.allow; }
        else if (lastErr || st().ok === false) { msg = T.error; btn = T.test; }
        else { msg = T.on(label(nextItem())); btn = T.test; }
      }
      if (note) note.textContent = msg;
      if (act) { act.textContent = btn; act.classList.toggle("hidden", !btn); }
    }
  }
  function nextItem() {
    try { return items()[0] || null; } catch (_) { return st().next || null; }
  }

  // a tap on a reminder opens that prayer's adhkār
  function go(k) {
    if (!k || !(k in PERIOD_NAME) || !ST() || !ST().azkar) return;
    beginSession(k);
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.go) go(e.data.go); });

  function fromHash() {
    const m = location.hash.match(/^#go=(\w+)/);
    if (m) { history.replaceState(null, "", location.pathname + location.search); go(m[1]); }
  }
  window.addEventListener("hashchange", () => { if (ST() && ST().date) fromHash(); });
  function ready() {
    render();
    fromHash();
    if (SERVER && on() && supported() && !st().key) serverKey().catch(() => {});      // ready for the tap
    sync();
  }

  const bAllow = el("btnRemindAllow"), bLater = el("btnRemindLater"), bAct = el("btnRemindAct"), chk = el("sRemind");
  if (bAllow) bAllow.onclick = allow;
  if (bLater) bLater.onclick = () => { save({ later: Date.now() }); render(); };
  if (bAct) bAct.onclick = () => (perm() === "default" ? allow() : test());
  if (chk) chk.onchange = render;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ST() && ST().date) { render(); sync(); } });

  window.azkarRemind = {
    ready, sync, render,
    renderSettings: render,
    async settingsSaved() { if (on()) await sync(true); else if (st().ok || st().id) { await stop(); toast(T.stopped); } render(); },
  };
  if (window.__azReady) ready();
})();
