// Prayer reminders in the Android app: a notification some minutes after each prayer (after Fajr and ʿAṣr, with the
// morning and evening adhkār), and one as each prayer's time comes in (its own notification channel, so its sound can
// be an adhān). The phone sets them itself: the page works out its next 30 days of times from its own prayer times
// and hands them to Android's alarm clock (window.AzkarNative), so they come even with the app closed, with no
// server and nothing leaving the phone. Both on by default (Settings → Reminders); the phone asks once.
(() => {
  const N = window.AzkarNative;
  if (!N) return;
  const LANG = "__LANG__";
  const T = __T__;
  const R = __R__;
  const P5 = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const KEY = "__KEY__";
  const st = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify({ ...st(), ...o })); } catch (_) {} };
  const el = (id) => document.getElementById(id);
  const ST = () => (typeof state !== "undefined" ? state : null);          // the page's state (a script-level const)
  const S = () => (ST() && ST().settings) || {};
  const on = () => S().reminders !== false;
  const adhanOn = () => pref("adhanAlerts", true) !== false;              // shared by both languages
  const sleepOn = () => pref("sleepRemind", false) === true;              // off unless asked for (shared)
  const sleepAt = () => { const m = /^(\d\d?):(\d\d)$/.exec(pref("sleepAt", "22:30") || ""); return m ? [+m[1], +m[2]] : [22, 30]; };
  const fastOn = () => pref("fastRemind", false) === true;                // off unless asked for (shared)
  const minutes = () => Number(S().reminder_min) || 10;
  const perm = () => { try { return N.notifPermission(); } catch (_) { return "denied"; } };
  const pad = (n) => String(n).padStart(2, "0");
  const dayOf = (t) => { const d = new Date(t - 3 * 3600e3); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };   // the app's day runs to 3 am
  const setDone = (k) => { const l = itemsOf(k); return l.length > 0 && l.every((z) => isDone(z, k)); };
  const label = (it) => it ? `${PRAYER_LABEL[it[1]]}, ${fmtTime(new Date(it[0]))}` : "";

  // the next 30 days of reminders, minus today's prayers whose adhkār are already done
  function items() {
    if (!on()) return [];
    const out = [], now = Date.now(), m = minutes(), base = new Date();
    base.setHours(12, 0, 0, 0);
    for (let d = 0; d < 30; d++) {
      const day = new Date(base); day.setDate(base.getDate() + d);
      const p = prayerTimes(day, S());
      for (const k of P5) {
        const t = Math.round(p[k].getTime() + m * 60000);
        if (!(t > now + 30000)) continue;
        if (dayOf(t) === state.date && setDone(k)) continue;
        out.push([t, k, ymd(day), m]);
      }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // the next 30 days of prayer times, each one's notification as its time comes in
  function adhanItems() {
    if (!adhanOn()) return [];
    const out = [], now = Date.now(), base = new Date(), place = S().place || "";
    base.setHours(12, 0, 0, 0);
    for (let d = 0; d < 30; d++) {
      const day = new Date(base); day.setDate(base.getDate() + d);
      const p = prayerTimes(day, S());
      for (const k of P5) {
        const t = Math.round(p[k].getTime());
        if (!(t > now + 30000)) continue;
        const name = k === "dhuhr" && day.getDay() === 5 ? T.jumuah : PRAYER_LABEL[k];
        // with the day, the prayer and the body's pattern, so the phone can set it again if the place changes
        out.push({ t, k: "adhan_" + k, title: T.adhanTitle(name), body: T.adhanBody(fmtTime(p[k]), place),
          d: ymd(day), p: k, off: 0, tpl: T.adhanBody("\u0001", "\u0002") });
      }
    }
    return out;
  }

  // the Sunnah fasts of the next 30 days, each reminded an hour after the Maghrib before it (by the app's Hijri date)
  function fastItems() {
    if (!fastOn() || typeof window.__azHijriOf !== "function") return [];
    const out = [], now = Date.now(), base = new Date();
    base.setHours(12, 0, 0, 0);
    for (let d = 1; d <= 30; d++) {
      const day = new Date(base); day.setDate(base.getDate() + d);
      const h = window.__azHijriOf(day);
      if (!h || h.m === 9) continue;                                          // Ramadan: obligatory anyway
      if ((h.m === 10 && h.d === 1) || (h.m === 12 && h.d >= 10 && h.d <= 13)) continue;   // the Eids, the days of Tashrīq
      const why = [];
      if (h.m === 12 && h.d === 9) why.push(T.fastWhy.arafah);
      if (h.m === 1 && h.d === 10) why.push(T.fastWhy.ashura);
      if (h.m === 1 && h.d === 9) why.push(T.fastWhy.tasua);
      if (h.d >= 13 && h.d <= 15) why.push(T.fastWhy.white);
      if (day.getDay() === 1) why.push(T.fastWhy.mon);
      if (day.getDay() === 4) why.push(T.fastWhy.thu);
      if (!why.length) continue;
      const eve = new Date(day); eve.setDate(day.getDate() - 1);
      const t = Math.round(prayerTimes(eve, S()).maghrib.getTime() + 60 * 60000);
      if (!(t > now + 30000)) continue;
      out.push({ t, k: "fast", title: T.fastTitle(why.join(LANG === "ar" ? "، " : ", ")), body: T.fastBody,
        d: ymd(eve), p: "maghrib", off: 60, tpl: T.fastBody });
    }
    return out;
  }
  window.__azFastItems = fastItems;

  // the before-sleep adhkār at the chosen clock time, each night (not tonight once they are done)
  function sleepItems() {
    if (!sleepOn()) return [];
    const out = [], now = Date.now(), [h, m] = sleepAt();
    for (let d = 0; d < 30; d++) {
      const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, m, 0, 0);
      if (!(+t > now + 30000)) continue;
      if (dayOf(+t) === state.date && setDone("sleep")) continue;
      out.push({ t: +t, k: "sleep", title: T.sleepTitle, body: T.sleepBody });
    }
    return out;
  }
  window.__azSleepItems = sleepItems;

  // hand the phone's alarm clock the next reminders (when anything that changes them has changed, or twice a day)
  function sync(force) {
    if (!ST() || !ST().date || (!on() && !adhanOn() && !fastOn() && !sleepOn()) || perm() !== "granted") { render(); return; }
    const s = S();
    const basis = JSON.stringify([LANG, on(), adhanOn(), fastOn(), sleepOn(), sleepAt().join(":"), sleepOn() && setDone("sleep"), pref("hijriAdj", 0), minutes(), s.lat, s.lng, s.place, s.fajr_angle, s.isha_angle, s.asr_factor, new Date().getTimezoneOffset(), state.date, P5.filter(setDone)]);
    if (!force && st().basis === basis && Date.now() - (st().last || 0) < 12 * 3600e3 && st().ok) { render(); return; }
    const list = items();
    let ok = false;
    try {
      ok = N.setReminders(JSON.stringify({ lang: LANG, items: list.map(([t, k, d, off]) => ({ t, k, title: R.title[k], body: R.body[k] || R.body.other, d, p: k, off })).concat(adhanItems(), fastItems(), sleepItems()) }));
    } catch (e) { console.warn("reminders:", e && e.message); }
    save({ basis, last: Date.now(), ok: !!ok, next: list[0] || null });
    render();
  }

  function stop() {
    try { N.setReminders(JSON.stringify({ lang: LANG, items: [] })); } catch (_) {}
    save({ ok: false, basis: null, next: null });
    render();
  }

  // the user's tap: the phone's own permission prompt, then the alarms
  const ask = () => new Promise((res) => { window.__azPermDone = (p) => { window.__azPermDone = null; res(p); }; N.requestNotifPermission(); });
  async function allow() {
    let p = perm();
    if (p === "default") p = await ask();
    if (p === "granted") {
      sync(true);
      if (st().ok) toast(T.started(label(st().next)), 4000);
    }
    render();
  }

  function test() {
    sync(true);
    try { N.testReminder(JSON.stringify({ title: R.title.test, body: R.body.test })); toast(T.testSent, 3500); } catch (_) {}
  }

  function render() {
    // home: one banner, only when there is something to do
    const b = el("remindBanner");
    if (b) {
      const later = Date.now() - (st().later || 0) < 3 * 86400e3;
      const askNow = on() && !later && perm() === "default";
      b.classList.toggle("hidden", !askNow);
      if (askNow) {
        el("remindText").textContent = T.ask(minutes());
        el("btnRemindAllow").classList.remove("hidden");
        el("btnRemindLater").textContent = T.later;
      }
    }
    // settings: what is happening
    const sec = el("remindSec");
    if (sec) {
      sec.classList.remove("hidden");
      adhanRow(); fastRow(); sleepRow();
      const chk = el("sRemind"), act = el("btnRemindAct"), note = el("remindNote");
      const want = chk ? chk.checked : on();
      let msg = T.off, btn = "";
      if (want) {
        const p = perm();
        if (p === "denied") { msg = T.denied; btn = T.openSettings; }
        else if (p === "default") { msg = T.waiting; btn = T.allow; }
        else { msg = T.on(label(nextItem())) + (N.canExact() ? "" : " " + T.inexact); btn = T.test; }
      }
      if (note) note.textContent = msg;
      if (act) { act.textContent = btn; act.classList.toggle("hidden", !btn); }
    }
  }
  // Settings → Reminders: the prayer-time notification (applies at once, in both languages)
  function adhanRow() {
    if (el("sAdhan")) { el("sAdhan").checked = adhanOn(); return; }
    const head = el("remindSec").querySelector("h4");
    if (!head) return;
    const lab = document.createElement("label"); lab.className = "chk";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.id = "sAdhan"; cb.checked = adhanOn();
    lab.append(cb, document.createTextNode(" " + T.adhanSwitch));
    const sound = document.createElement("p"); sound.className = "faint"; sound.id = "adhanSound";
    sound.style.cssText = "font-size:.75rem;margin:-.2rem 0 .7rem";
    const a = document.createElement("button"); a.type = "button"; a.className = "linkish"; a.textContent = T.adhanSound;
    a.onclick = () => { try { N.openChannelSettings("adhan"); } catch (_) {} };
    sound.append(document.createTextNode(T.adhanSoundNote + " "), a);
    head.after(lab, sound);
    cb.onchange = async () => {
      setPref("adhanAlerts", cb.checked);
      if (cb.checked && perm() === "default") await allow(); else if (cb.checked || on() || fastOn() || sleepOn()) sync(true); else if (st().ok) stop();
      render();
    };
  }
  // Settings → Reminders: the Sunnah fasts (off until switched on; both languages)
  function fastRow() {
    if (el("sFast")) { el("sFast").checked = fastOn(); return; }
    const after = el("adhanSound");
    if (!after) return;
    const lab = document.createElement("label"); lab.className = "chk";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.id = "sFast"; cb.checked = fastOn();
    lab.append(cb, document.createTextNode(" " + T.fastSwitch));
    const note = document.createElement("p"); note.className = "faint"; note.id = "fastNote";
    note.style.cssText = "font-size:.75rem;margin:-.2rem 0 .7rem"; note.textContent = T.fastNote;
    after.after(lab, note);
    cb.onchange = async () => {
      setPref("fastRemind", cb.checked);
      if (cb.checked && perm() === "default") await allow(); else sync(true);
      render();
    };
  }
  // Settings → Reminders: the before-sleep adhkār at a time of your choosing (off until switched on)
  function sleepRow() {
    const hm = sleepAt().map(pad).join(":");
    if (el("sSleep")) { el("sSleep").checked = sleepOn(); if (document.activeElement !== el("sSleepAt")) el("sSleepAt").value = hm; return; }
    const after = el("fastNote");
    if (!after) return;
    const lab = document.createElement("label"); lab.className = "chk"; lab.id = "sleepRow";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.id = "sSleep"; cb.checked = sleepOn();
    const tm = document.createElement("input"); tm.type = "time"; tm.id = "sSleepAt"; tm.value = hm;
    lab.append(cb, document.createTextNode(" " + T.sleepSwitch + " "), tm);
    after.after(lab);
    tm.onchange = () => { if (tm.value) { setPref("sleepAt", tm.value); sync(true); } };
    cb.onchange = async () => {
      setPref("sleepRemind", cb.checked);
      if (cb.checked && perm() === "default") await allow(); else sync(true);
      render();
    };
  }
  function nextItem() {
    try { return items()[0] || null; } catch (_) { return st().next || null; }
  }

  // a tap on a reminder opens that prayer's adhkār
  function go(k) {
    if (k === "now") { try { k = currentPeriod(); } catch (_) { k = "morning"; } }   // the Quick Settings tile
    if (!k || !(k in PERIOD_NAME) || !ST() || !ST().azkar) return;
    beginSession(k);
  }
  function fromHash() {
    const m = location.hash.match(/^#go=(\w+)/);
    if (m) { history.replaceState(null, "", location.pathname + location.search); go(m[1]); }
  }
  window.addEventListener("hashchange", () => { if (ST() && ST().date) fromHash(); });
  function ready() {
    render();
    fromHash();
    sync();
  }

  const bAllow = el("btnRemindAllow"), bLater = el("btnRemindLater"), bAct = el("btnRemindAct"), chk = el("sRemind");
  if (bAllow) bAllow.onclick = allow;
  if (bLater) bLater.onclick = () => { save({ later: Date.now() }); render(); };
  if (bAct) bAct.onclick = () => { const p = perm(); if (p === "default") allow(); else if (p === "denied") N.openNotificationSettings(); else test(); };
  if (chk) chk.onchange = render;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ST() && ST().date) { render(); sync(); } });

  window.azkarRemind = {
    ready, sync, render,
    renderSettings: render,
    async settingsSaved() { if (on() || adhanOn() || fastOn() || sleepOn()) sync(true); else if (st().ok) { stop(); toast(T.stopped); } render(); },
  };
  if (window.__azReady) ready();
})();
