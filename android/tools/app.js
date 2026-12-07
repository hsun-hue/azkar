// The Android app's shell (only in the app; the website is unchanged): an app bar with the Hijri date and the next
// prayer, a bottom bar (Adhkār · Prayer · Tasbīḥ · Settings), a Prayer screen (the sun's path, a live countdown, the
// Hijri date that turns at Maghrib), full-screen Settings with switches, one place shared by both languages, and the
// data the home-screen widgets show (handed to the phone, which draws them).
(() => {
  const N = window.AzkarNative;
  if (!N || typeof state === "undefined") return;
  const html = document.documentElement;
  html.classList.add("app");
  const AR = html.lang === "ar";
  const $id = (id) => document.getElementById(id);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const pad2 = (n) => String(n).padStart(2, "0");

  const L = AR ? {
    nav: { home: "الأذكار", prayer: "الصلاة", tasbih: "المسبحة", settings: "الإعدادات" },
    names: { fajr: "الفجر", sunrise: "الشروق", dhuhr: "الظهر", jumuah: "الجمعة", asr: "العصر", maghrib: "المغرب", isha: "العشاء" },
    months: ["محرّم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوّال", "ذو القعدة", "ذو الحجة"],
    hsuffix: "هـ", next: "الصلاة التالية", nextTag: "التالية", until: "بعد", adh: "الأذكار", adhDone: "تمّت ✓",
    mid: "منتصف الليل", third: "الثلث الأخير من الليل", change: "تغيير", asr1: "العصر: الجمهور", asr2: "العصر: الحنفي",
    hijri: "التاريخ الهجري", hijriAdj: ["−2", "−1", "كما يُحسب", "+1", "+2"], hijriNote: "حسب تقويم أم القرى؛ عدّليه ليوافق رؤية بلدك.",
    hijriMaghrib: "يبدأ اليوم الهجري عند المغرب", look: "المظهر", dark: "داكن", light: "فاتح",
    w: { in: "بعد %s", open: "افتحي التطبيق مرة لتظهر المواقيت", after: "بعد الصلاة", morning: "الصباح", evening: "المساء", sleep: "قبل النوم", now: "الآن", done: "تمّت" },
    loc: "en-GB", dateLocale: "ar-SA-u-ca-gregory-nu-latn",
  } : {
    nav: { home: "Adhkār", prayer: "Prayer", tasbih: "Tasbīḥ", settings: "Settings" },
    names: { fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", jumuah: "Jumuʿah", asr: "ʿAṣr", maghrib: "Maghrib", isha: "ʿIshāʾ" },
    months: ["Muḥarram", "Ṣafar", "Rabīʿ al-Awwal", "Rabīʿ al-Ākhir", "Jumādā al-Ūlā", "Jumādā al-Ākhirah", "Rajab", "Shaʿbān", "Ramaḍān", "Shawwāl", "Dhū al-Qaʿdah", "Dhū al-Ḥijjah"],
    hsuffix: "AH", next: "Next prayer", nextTag: "next", until: "in", adh: "Adhkār", adhDone: "Done ✓",
    mid: "Middle of the night", third: "Last third of the night", change: "Change", asr1: "ʿAṣr: standard", asr2: "ʿAṣr: Ḥanafī",
    hijri: "Hijri date", hijriAdj: ["−2", "−1", "As calculated", "+1", "+2"], hijriNote: "Umm al-Qura calendar; adjust it to match the moonsighting where you are.",
    hijriMaghrib: "The new Hijri day begins at Maghrib", look: "Appearance", dark: "Dark", light: "Light",
    w: { in: "in %s", open: "Open Azkar once to show the times", after: "After prayer", morning: "Morning", evening: "Evening", sleep: "Before sleep", now: "Now", done: "Done" },
    loc: "en-US", dateLocale: undefined,
  };
  const KEYS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
  const P5 = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const ICON = {
    home: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>',
    prayer: '<svg viewBox="0 0 24 24"><path d="M4 20h16M6 20v-6.5a6 6 0 0 1 12 0V20M12 4v3.5M10.5 5.5h3M9.5 20v-3a2.5 2.5 0 0 1 5 0v3"/></svg>',
    tasbih: '<svg viewBox="0 0 24 24"><circle cx="12" cy="4.5" r="1.6"/><circle cx="17.3" cy="6.7" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/><circle cx="17.3" cy="17.3" r="1.6"/><circle cx="6.7" cy="6.7" r="1.6"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="6.7" cy="17.3" r="1.6"/><path d="M12 18.5v3"/></svg>',
    settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  };
  const tick = () => { try { N.haptic(); } catch (_) {} };

  // ---------------------------------------------------------------- the Hijri date (Umm al-Qura), turning at Maghrib
  const HF = (() => {
    for (const c of ["islamic-umalqura", "islamic-civil"]) {
      try {
        const f = new Intl.DateTimeFormat("en-u-ca-" + c + "-nu-latn", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
        if (f.resolvedOptions().calendar === c) return f;
      } catch (_) {}
    }
    return null;
  })();
  const hijriAdj = () => Math.max(-2, Math.min(2, Number(pref("hijriAdj", 0)) || 0));
  const hijriMaghrib = () => pref("hijriMaghrib", true) !== false;
  function hijriOf(day, shift) {
    if (!HF) return null;
    const p = {};
    for (const x of HF.formatToParts(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate() + shift, 12))) p[x.type] = x.value;
    const h = { d: +p.day, m: +p.month, y: parseInt(p.year, 10) };
    return h.d && h.m && h.y ? h : null;
  }
  const hijriText = (h) => (h ? `${h.d} ${L.months[h.m - 1]} ${h.y} ${L.hsuffix}` : "");
  function hijriNow(now = new Date()) {
    const after = hijriMaghrib() && now >= prayerTimes(now, state.settings).maghrib;
    return hijriOf(now, hijriAdj() + (after ? 1 : 0));
  }
  const gregText = (d, opts) => d.toLocaleDateString(L.dateLocale, opts || { weekday: "long", day: "numeric", month: "long" });

  // ---------------------------------------------------------------- the day's times and the next one
  function day(now = new Date()) {
    const t = prayerTimes(now, state.settings);
    let next = KEYS.map((k) => ({ k, t: t[k] })).find((e) => e.t > now);
    if (!next) { const tm = new Date(now); tm.setDate(tm.getDate() + 1); next = { k: "fajr", t: prayerTimes(tm, state.settings).fajr, tomorrow: true }; }
    return { t, next, fri: now.getDay() === 5 };
  }
  const nameOf = (k, fri) => (k === "dhuhr" && fri ? L.names.jumuah : L.names[k]);
  function hms(ms) { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return `${h}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`; }
  function short(ms) {
    const m = Math.max(0, Math.ceil(ms / 60000)), h = Math.floor(m / 60);
    if (AR) return `${L.until} ${h ? `${h} س ${pad2(m % 60)} د` : `${m} د`}`;
    return `${L.until} ${h ? `${h}h ${pad2(m % 60)}m` : `${m} min`}`;
  }

  // ---------------------------------------------------------------- chrome: app bar, bottom bar, the Prayer screen
  const brand = $id("brand"), top = $id("top");
  const hij = mk("span"); hij.id = "appHijri"; brand.append(hij);
  const nextBtn = mk("button"); nextBtn.id = "appNext"; nextBtn.type = "button"; nextBtn.append(mk("b"), mk("small"));
  top.insertBefore(nextBtn, $id("engineDot"));
  nextBtn.onclick = () => { tick(); tab("prayer"); };

  const nav = mk("nav"); nav.id = "appNav";
  for (const t of ["home", "prayer", "tasbih", "settings"]) {
    const b = mk("button"); b.type = "button"; b.dataset.tab = t;
    const ic = mk("span", "ic"); ic.innerHTML = ICON[t];
    b.append(ic, mk("span", null, L.nav[t]));
    b.onclick = () => { tick(); tab(t); };
    nav.append(b);
  }
  document.body.append(nav);

  const pv = mk("section", "hidden"); pv.id = "prayerView";
  pv.innerHTML = `<div class="pvHead"><div class="pvHijri" id="pvHijri"></div><div class="pvGreg" id="pvGreg"></div></div>
    <div class="pvHero"><div id="pvArcBox" style="width:100%"></div><div class="pvNext" id="pvNextL"></div><div class="pvNName" id="pvNName"></div>
    <div class="pvNTime" id="pvNTime"></div><div class="pvCd" id="pvCd"></div></div>
    <div class="pvList" id="pvList"></div><div class="pvNight" id="pvNight"></div><button class="pvMeta" id="pvMeta" type="button"></button>`;
  $id("home").after(pv);
  $id("pvMeta").onclick = () => { tick(); tab("settings"); setTimeout(() => { const g = $id("btnGeo"); if (g) g.scrollIntoView({ block: "center" }); }, 250); };

  let cur = "home", pvTimer = 0;
  function syncNav() {
    const modal = document.querySelector("#settingsModal.open");
    const active = modal ? "settings" : cur;
    for (const b of nav.children) b.classList.toggle("on", b.dataset.tab === active);
    html.classList.toggle("nonav", state.view !== "home");
  }
  function closePrayer() {
    if (pv.classList.contains("hidden")) return;
    pv.classList.add("hidden"); clearInterval(pvTimer); cur = "home";
  }
  function closeSettings() { const m = $id("settingsModal"); if (m && m.classList.contains("open")) m.classList.remove("open"); }
  function tab(t) {
    if (t === "tasbih") { closeSettings(); const b = $id("btnTasbih"); if (b) b.click(); return; }
    if (t === "settings") { if (!document.querySelector("#settingsModal.open")) openSettings(); syncNav(); return; }
    closeSettings();
    if (state.view !== "home") show("home");
    if (t === "prayer") {
      $id("home").classList.add("hidden"); pv.classList.remove("hidden"); cur = "prayer";
      renderPrayer(); clearInterval(pvTimer); pvTimer = setInterval(tickPrayer, 1000);
      window.scrollTo(0, 0);
    } else {
      closePrayer(); $id("home").classList.remove("hidden"); renderHome(); window.scrollTo(0, 0);
    }
    syncNav();
  }
  window.__azTab = tab;

  // the page's own view changes (a session begins, Home from a session…) close the Prayer screen
  const show0 = window.show;
  window.show = function (v) { closePrayer(); const r = show0.apply(this, arguments); syncNav(); return r; };
  new MutationObserver(syncNav).observe($id("settingsModal"), { attributes: true, attributeFilter: ["class"] });

  // the phone's Back button: the Prayer screen goes home; the rest as before
  const back0 = window.__azBack;
  window.__azBack = () => {
    if (document.querySelector(".modal.open") || ($id("drawer") && $id("drawer").classList.contains("open"))) return back0 ? back0() : false;
    if (cur === "prayer") { tab("home"); return true; }
    return back0 ? back0() : false;
  };

  // ---------------------------------------------------------------- Settings: back arrow, appearance, Hijri date
  for (const id of ["settingsModal", "customModal"]) {
    const h = document.querySelector(`#${id} .mbox>h3`), cancel = id === "settingsModal" ? $id("btnCancelSettings") : document.querySelector(`#${id} .mact button`);
    if (!h || !cancel) continue;
    const b = mk("button", "appBack"); b.type = "button"; b.innerHTML = ICON.back; b.onclick = () => { tick(); cancel.click(); };
    h.prepend(b);
  }
  function seg(options, value, onPick) {
    const s = mk("div", "appSeg");
    options.forEach(([v, label]) => {
      const b = mk("button", v === value ? "on" : "", label); b.type = "button";
      b.onclick = () => { tick(); for (const x of s.children) x.classList.toggle("on", x === b); onPick(v); };
      s.append(b);
    });
    return s;
  }
  {
    const anchor = $id("remindSec");
    const lang = anchor && anchor.previousElementSibling && anchor.previousElementSibling.previousElementSibling && anchor.previousElementSibling.previousElementSibling.previousElementSibling;
    const where = lang && lang.tagName === "H4" ? lang : anchor;
    if (where) {
      const h = mk("h4", null, L.look);
      const theme = () => html.dataset.theme || "dark";
      const s = seg([["dark", L.dark], ["light", L.light]], theme(), (v) => { if (theme() !== v) $id("btnTheme").click(); });
      where.before(h, s);
    }
    const auto = $id("sAuto"), autoLabel = auto && auto.closest("label");
    if (autoLabel) {
      const h = mk("h4", null, L.hijri);
      const s = seg([-2, -1, 0, 1, 2].map((v, i) => [String(v), L.hijriAdj[i]]), String(hijriAdj()), (v) => { setPref("hijriAdj", Number(v)); refresh(); });
      const note = mk("p", "appNote", L.hijriNote);
      const lab = mk("label", "chk"); const cb = mk("input"); cb.type = "checkbox"; cb.checked = hijriMaghrib();
      cb.onchange = () => { setPref("hijriMaghrib", cb.checked); refresh(); };
      lab.append(cb, document.createTextNode(" " + L.hijriMaghrib));
      autoLabel.after(h, s, note, lab);
    }
  }

  // the keyboard hides the bottom bar
  addEventListener("focusin", (e) => { if (e.target.matches("input:not([type=checkbox]),textarea")) html.classList.add("kb"); });
  addEventListener("focusout", () => setTimeout(() => { if (!document.activeElement || !document.activeElement.matches("input:not([type=checkbox]),textarea")) html.classList.remove("kb"); }, 120));

  // ---------------------------------------------------------------- app bar and Prayer screen, kept current
  function renderBar() {
    if (!state.date) return;
    const now = new Date(), d = day(now);
    hij.textContent = hijriText(hijriNow(now));
    nextBtn.firstChild.textContent = `${nameOf(d.next.k, d.fri && !d.next.tomorrow)} ${fmtTime(d.next.t)}`;
    nextBtn.lastChild.textContent = short(d.next.t - now);
  }

  const R = Math.PI / 180;
  function sunAlt(ms, lat, lng) {
    const n = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * n) * R, q = 280.459 + 0.98564736 * n;
    const Lr = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, e = (23.439 - 3.6e-7 * n) * R;
    const ra = Math.atan2(Math.cos(e) * Math.sin(Lr), Math.cos(Lr)), dec = Math.asin(Math.sin(e) * Math.sin(Lr));
    const H = (280.46061837 + 360.98564736629 * n + lng) * R - ra, la = lat * R;
    return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)) / R;
  }
  function arc(t, now, next) {
    const lat = Number(state.settings.lat) || 0, lng = Number(state.settings.lng) || 0;
    const Wd = 300, Ht = 76, hz = 54, topY = 8, bot = Ht - 4, t0 = +t.fajr - 40 * 6e4, t1 = +t.isha + 40 * 6e4;
    if (!(t1 > t0)) return "";
    const pts = []; let mx = 5, mn = -6;
    for (let i = 0; i <= 90; i++) { const tt = t0 + ((t1 - t0) * i) / 90, a = sunAlt(tt, lat, lng); pts.push([tt, a]); mx = Math.max(mx, a); mn = Math.min(mn, a); }
    const X = (tt) => 8 + ((Wd - 16) * (tt - t0)) / (t1 - t0), Y = (a) => (a >= 0 ? hz - ((hz - topY) * a) / mx : hz + ((bot - hz) * a) / mn), f = (v) => v.toFixed(1);
    const d = pts.map((p, i) => (i ? "L" : "M") + f(X(p[0])) + " " + f(Y(p[1]))).join("");
    const marks = KEYS.map((k) => {
      const x = f(X(+t[k])), y = f(Y(sunAlt(+t[k], lat, lng)));
      return next && next.k === k && !next.tomorrow ? `<circle cx="${x}" cy="${y}" r="4.4" fill="none" stroke="var(--gold)" stroke-width="1.8"/>`
        : `<circle cx="${x}" cy="${y}" r="2.6" fill="currentColor" opacity="${+t[k] <= +now ? 0.45 : 0.95}"/>`;
    }).join("");
    let sun = "";
    if (+now >= t0 && +now <= t1) { const x = f(X(+now)), y = f(Y(sunAlt(+now, lat, lng))); sun = `<circle cx="${x}" cy="${y}" r="10" fill="var(--gold)" opacity=".22"/><circle cx="${x}" cy="${y}" r="5" fill="var(--gold)"/>`; }
    return `<svg class="pvArc" viewBox="0 0 ${Wd} ${Ht}" aria-hidden="true"><defs><clipPath id="pvD"><rect width="${Wd}" height="${hz}"/></clipPath><clipPath id="pvN"><rect y="${hz}" width="${Wd}" height="${Ht - hz}"/></clipPath></defs>
      <line x1="0" x2="${Wd}" y1="${hz}" y2="${hz}" stroke="currentColor" stroke-opacity=".35"/>
      <path d="${d}" fill="none" stroke="currentColor" stroke-opacity=".9" stroke-width="1.8" stroke-linecap="round" clip-path="url(#pvD)"/>
      <path d="${d}" fill="none" stroke="currentColor" stroke-opacity=".4" stroke-width="1.4" stroke-dasharray="2 3" clip-path="url(#pvN)"/>${marks}${sun}</svg>`;
  }
  const setDone = (k) => { const l = itemsOf(k); return l.length > 0 && l.every((z) => isDone(z, k)); };
  let pvMinute = -1;
  function renderPrayer() {
    if (!state.date) return;
    const now = new Date(), d = day(now), t = d.t;
    pvMinute = Math.floor(+now / 60000);
    $id("pvHijri").textContent = hijriText(hijriNow(now));
    $id("pvGreg").textContent = [gregText(now), state.settings.place].filter(Boolean).join(" · ");
    $id("pvArcBox").innerHTML = arc(t, now, d.next);
    $id("pvNextL").textContent = L.next;
    $id("pvNName").textContent = nameOf(d.next.k, d.fri && !d.next.tomorrow);
    $id("pvNTime").textContent = fmtTime(d.next.t);
    $id("pvCd").textContent = hms(d.next.t - now);
    const cp = currentPrayer(now), list = $id("pvList"); list.innerHTML = "";
    for (const k of KEYS) {
      const past = t[k] <= now, row = mk("div", "pvRow" + (past ? " past" : "") + (k === cp && now >= t.fajr ? " cur" : "") + (!d.next.tomorrow && d.next.k === k ? " next" : ""));
      const nm = mk("span", "n", nameOf(k, d.fri)); nm.dataset.tag = L.nextTag;
      row.append(nm, mk("span", "t", fmtTime(t[k])));
      const b = mk("button", "adh" + (k === "sunrise" ? " none" : setDone(k) ? " done" : ""), k === "sunrise" ? "" : setDone(k) ? L.adhDone : L.adh);
      b.type = "button";
      if (k !== "sunrise") b.onclick = () => { tick(); beginSession(k); };
      row.append(b); list.append(row);
    }
    const tm = new Date(now); tm.setDate(tm.getDate() + 1);
    const span = +prayerTimes(tm, state.settings).fajr - +t.maghrib;
    $id("pvNight").innerHTML = "";
    for (const [label, part] of [[L.mid, 1 / 2], [L.third, 2 / 3]]) {
      const box = mk("div"); box.append(mk("small", null, label), mk("b", null, fmtTime(new Date(+t.maghrib + span * part)))); $id("pvNight").append(box);
    }
    const meth = $id("sFajr"), mOpt = meth && [...meth.options].find((o) => o.value === `${state.settings.fajr_angle}/${state.settings.isha_angle}` || (o.value === "18.5/-90" && state.settings.isha_angle < 0 && state.settings.fajr_angle === 18.5));
    const metaBtn = $id("pvMeta"); metaBtn.innerHTML = "";
    metaBtn.append(document.createTextNode([mOpt ? mOpt.textContent : "", Number(state.settings.asr_factor) === 2 ? L.asr2 : L.asr1].filter(Boolean).join(" · ") + " · "), mk("u", null, L.change));
  }
  function tickPrayer() {
    if (pv.classList.contains("hidden")) return;
    const now = new Date();
    if (Math.floor(+now / 60000) !== pvMinute) { renderPrayer(); renderBar(); return; }
    const d = day(now); $id("pvCd").textContent = hms(d.next.t - now);
  }

  // ---------------------------------------------------------------- one place for both languages
  const PLACE = "azkar.app.place";
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  const placeOf = (s) => ({ place: s.place || "", lat: Number(s.lat), lng: Number(s.lng), fajr_angle: Number(s.fajr_angle), isha_angle: Number(s.isha_angle), asr_factor: Number(s.asr_factor) });
  const samePlace = (a, b) => a && b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4 && a.fajr_angle === b.fajr_angle && a.isha_angle === b.isha_angle && a.asr_factor === b.asr_factor;
  function remember() { if (state.settings && state.settings.located !== false) try { localStorage.setItem(PLACE, JSON.stringify({ ...placeOf(state.settings), t: Date.now() })); } catch (_) {} }
  async function adoptPlace() {
    let shared = readJSON(PLACE);
    if (!shared) {                       // first run of this version: the English side's place, if one was chosen there
      const en = readJSON("azkar.store.v1");
      if (en && en.settings && en.settings.located) shared = placeOf(en.settings);
      else if (!AR && state.settings.located) shared = placeOf(state.settings);
      if (shared) try { localStorage.setItem(PLACE, JSON.stringify({ ...shared, t: Date.now() })); } catch (_) {}
    }
    if (!shared || samePlace(shared, placeOf(state.settings))) return;
    let name = shared.place;
    const near = typeof nearestCity === "function" ? nearestCity(shared.lat, shared.lng) : null;
    if (near && near.d < 60 && typeof CITY_NAME === "function") name = CITY_NAME(near.c);
    const body = { place: name, lat: shared.lat, lng: shared.lng, fajr_angle: shared.fajr_angle, isha_angle: shared.isha_angle, asr_factor: shared.asr_factor, located: true };
    const res = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    if (res && res.settings) { state.settings = res.settings; if (state.view === "home") renderHome(); else renderTimes(); window.azkarRemind && azkarRemind.sync(true); }
  }
  const okBtn = $id("btnLocOk");
  if (okBtn) okBtn.addEventListener("click", () => setTimeout(remember, 600));

  // ---------------------------------------------------------------- what the home-screen widgets show
  function widgetData() {
    const S = state.settings, base = new Date(); base.setHours(12, 0, 0, 0);
    const days = [];
    for (let i = -1; i < 30; i++) {
      const dd = new Date(base); dd.setDate(base.getDate() + i);
      const p = prayerTimes(dd, S), adj = hijriAdj();
      const h0 = hijriText(hijriOf(dd, adj)), h1 = hijriMaghrib() ? hijriText(hijriOf(dd, adj + 1)) : h0;
      days.push({ d: `${dd.getFullYear()}-${pad2(dd.getMonth() + 1)}-${pad2(dd.getDate())}`, fri: dd.getDay() === 5,
        t: KEYS.map((k) => +p[k]), s: KEYS.map((k) => fmtTime(p[k])), h: [h0, h1], g: gregText(dd, { weekday: "short", day: "numeric", month: "short" }) });
    }
    const count = (k) => { const l = itemsOf(k); return [l.filter((z) => isDone(z, k)).length, l.length]; };
    return {
      v: 1, lang: AR ? "ar" : "en", rtl: AR, place: S.place || "", appDay: state.date,
      names: L.names, w: L.w,
      prog: { prayers: P5.map((k) => setDone(k)), morning: count("morning"), evening: count("evening"), sleep: count("sleep") },
      days,
    };
  }
  let wT = 0;
  function pushWidgets(soon) {
    clearTimeout(wT);
    const go = () => { try { if (state.date) N.setWidgetData(JSON.stringify(widgetData())); } catch (e) { console.warn("widgets:", e && e.message); } };
    if (soon) wT = setTimeout(go, 900); else go();
  }
  function refresh() { renderBar(); if (cur === "prayer") renderPrayer(); pushWidgets(true); }

  const flush0 = window.flushSaves;
  window.flushSaves = function () { const r = flush0.apply(this, arguments); pushWidgets(true); return r; };
  if (window.azkarRemind) {
    const saved0 = azkarRemind.settingsSaved;
    azkarRemind.settingsSaved = async function () { remember(); const r = await saved0.apply(this, arguments); refresh(); return r; };
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pushWidgets(false); else refresh(); });
  setInterval(() => { if (!document.hidden) renderBar(); }, 30000);

  // ---------------------------------------------------------------- start, once the page has its state
  function start() {
    syncNav(); renderBar(); pushWidgets(false);
    adoptPlace().then(() => { renderBar(); pushWidgets(false); }).catch(() => {});
    const m = location.hash.match(/^#tab=(\w+)/);
    if (m) { history.replaceState(null, "", location.pathname + location.search); tab(m[1]); }
  }
  (function wait(n) { if (window.__azReady && state.date) start(); else if (n < 600) setTimeout(() => wait(n + 1), 50); })(0);
})();
