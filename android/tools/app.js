// The Android app's shell (only in the app; the website is unchanged): an app bar with the Hijri date and the next
// prayer, a bottom bar (Adhkār · Prayer · Qibla · Places · Settings), a Prayer screen (the sun's path, a live
// countdown, the Hijri date that turns at Maghrib, Zawāl and the other times without voluntary prayer, the night's
// middle and last third), a Qibla compass (the phone's own compass, from true north), app bars on the reading
// screens, a Places screen (prayer times in other cities), full-screen Settings with switches, one place shared by both languages, and the data the
// home-screen widgets show (handed to the phone, which draws them).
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
    nav: { home: "الأذكار", prayer: "الصلاة", qibla: "القبلة", places: "مدن", settings: "الإعدادات" },
    names: { fajr: "الفجر", sunrise: "الشروق", zawal: "الزوال", dhuhr: "الظهر", jumuah: "الجمعة", asr: "العصر", maghrib: "المغرب", isha: "العشاء" },
    noPrayer: "لا صلاة", nowTag: "الآن",
    avoidTitle: "أوقات النهي عن صلاة التطوع", avoid: { rise: "بعد الشروق", zawal: "قبيل الزوال", set: "قبيل الغروب" },
    avoidSrc: "صحيح مسلم 831 · تقدير الدقائق لابن عثيمين (الشرح الممتع)",
    pl: { guess: (c) => `المواقيت محسوبة لمدينة ${c}، تقديرًا من المنطقة الزمنية للهاتف.`, use: "استخدمي موقعي", keep: (c) => `إبقاء ${c}`,
      finding: "جارٍ تحديد موقعك…", fail: "تعذّر تحديد موقعك — اضبطيه من الإعدادات.", done: (c) => `المواقيت الآن لمدينة ${c}` },
    fo: { title: "اتباع موقعي", off: "متوقف — المواقيت للمكان المحدد أدناه.", asking: "في انتظار إذن الموقع من أندرويد…",
      always: (p, ago) => `يعمل — تتبعكِ المواقيت حتى والتطبيق مغلق. الآن: ${p}${ago ? ` (منذ ${ago})` : ""}.`,
      while: (p) => `يعمل والتطبيق مفتوح فقط. الآن: ${p}. اسمحي به «طوال الوقت» لتتبعكِ المواقيت والتطبيق مغلق.`,
      allow: "السماح طوال الوقت", denied: "لم يُسمح بالموقع — يمكنكِ السماح به من إعدادات الهاتف.",
      note: "تقريبي (أبراج الاتصال والواي فاي)، ويسمّي المدينةَ محرّكُ الأماكن في أندرويد (Google). يتجدد المكان إذا ابتعدتِ بضعة كيلومترات؛ وتغيير المكان يدويًا يتبدل عند الانتقال.",
      moved: (c) => `المواقيت الآن لـ ${c} (موقعك)`, min: (n) => `${n} د`, hr: (n) => `${n} س`, day: (n) => `${n} ي` },
    q: { from: "من الشمال الجغرافي", facing: "أنتِ تتجهين إلى القبلة", right: (d) => `استديري يمينًا ${d}°`, left: (d) => `استديري يسارًا ${d}°`,
      dist: (km) => `الكعبة على بعد ${km} كم`, flat: "أمسكي الهاتف مسطّحًا، أو قائمًا أمامك.",
      calib: "البوصلة تحتاج إلى معايرة: حرّكي الهاتف على شكل الرقم 8، بعيدًا عن المعادن والمغناطيس.",
      none: (d, dir) => `لا توجد بوصلة في هذا الهاتف. اتجهي ${d}° مع عقارب الساعة من الشمال (${dir}).`, quiet: (d, dir) => `لم تصل قراءة من بوصلة الهاتف بعد — جارٍ إعادة المحاولة. في الأثناء: اتجهي ${d}° مع عقارب الساعة من الشمال (${dir}).`, reading: "جارٍ قراءة البوصلة…",
      hint: "أبعدي الهاتف عن المعادن والمغناطيس وسمّاعات الأذن.", myLoc: "موقعي",
      dirs: ["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"], card: ["ش", "ق", "ج", "غ"] },
    ear: { models: [["v3", "نموذج السمع: المدمج (v3.1)"], ["v4", "نموذج السمع: TajweedFormer V4 · جديد، قيد التجربة"]],
      v4note: "V4 نموذج Quran Lab الأحدث، تشغّله عُدّة Quran Lab نفسها: ينزّل النموذج منهم مرة واحدة (نحو ٥٥ ميغابايت) ويرسل إليهم دائمًا أعداد استخدام مجهولة. تلاوتك تبقى على الهاتف ما لم توافقي في نافذة Quran Lab نفسها.",
      opts: [["phone-new", "على الهاتف · يتتبّع الكلمات (جديد)"], ["phone-old", "على الهاتف · يعدّ كما كان"], ["page-old", "داخل الصفحة · كما كان"]],
      note: "يسري من المرة القادمة التي يبدأ فيها الاستماع.", starting: "جارٍ البدء…", label: "مستمع الهاتف", micDenied: "لم يُسمح بالميكروفون",
      failed: "لم يبدأ المستمع", text: "يستمع ويعدّ. يمكن إطفاء الشاشة.", stop: "إيقاف", cant: "لا يستطيع المستمع متابعة هذا الذكر — اضغطي للعدّ" },
    rec: { title: "حفظ تسجيلات جلسات الاستماع", note: "للمساعدة على تحسين الاستماع: صوت كل جلسة كما سمعه التطبيق، وما عدّه. تبقى على هذا الهاتف حتى تحفظيها أو تحذفيها.",
      none: "لا تسجيلات بعد.", some: (n, m, mb) => `${n} ${n === 1 ? "تسجيل" : "تسجيلات"} · ${m} د · ${mb} م.ب`, save: "حفظها…", del: "حذفها",
      sure: "حذف كل التسجيلات؟", saved: (n) => `حُفظ ${n} ${n === 1 ? "تسجيل" : "تسجيلات"}`, failed: "تعذّر الحفظ", on: "يُسجَّل" },
    tasbih: "المسبحة", reset: "تصفير", back: "رجوع", smaller: "تصغير الخط", bigger: "تكبير الخط", focus: "النص والعدّاد فقط", list: "كل الأذكار",
    months: ["محرّم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوّال", "ذو القعدة", "ذو الحجة"],
    hsuffix: "هـ", next: "الصلاة التالية", nextTag: "التالية", until: "بعد", adh: "الأذكار", adhDone: "تمّت ✓",
    mid: "منتصف الليل", third: "الثلث الأخير من الليل", change: "تغيير", asr1: "العصر: الجمهور", asr2: "العصر: الحنفي",
    hijri: "التاريخ الهجري", hijriAdj: ["−2", "−1", "كما يُحسب", "+1", "+2"], hijriNote: "حسب تقويم أم القرى؛ عدّليه ليوافق رؤية بلدك.",
    hijriMaghrib: "يبدأ اليوم الهجري عند المغرب", look: "المظهر", dark: "داكن", light: "فاتح",
    w: { in: "بعد %s", open: "افتحي التطبيق مرة لتظهر المواقيت", after: "بعد الصلاة", morning: "الصباح", evening: "المساء", sleep: "قبل النوم", now: "الآن", done: "تمّت",
      mid: "منتصف الليل", third: "الثلث الأخير" },
    loc: "en-GB", dateLocale: "ar-SA-u-ca-gregory-nu-latn",
  } : {
    nav: { home: "Adhkār", prayer: "Prayer", qibla: "Qibla", places: "Places", settings: "Settings" },
    names: { fajr: "Fajr", sunrise: "Sunrise", zawal: "Zawāl", dhuhr: "Dhuhr", jumuah: "Jumuʿah", asr: "ʿAṣr", maghrib: "Maghrib", isha: "ʿIshāʾ" },
    noPrayer: "no prayer", nowTag: "now",
    avoidTitle: "Times without voluntary prayer", avoid: { rise: "After sunrise", zawal: "Zawāl", set: "Before sunset" },
    avoidSrc: "Muslim 831 · minutes as estimated by Ibn ʿUthaymīn (al-Sharḥ al-Mumtiʿ)",
    pl: { guess: (c) => `Prayer times are for ${c}, guessed from your phone's time zone.`, use: "Use my location", keep: (c) => `Keep ${c}`,
      finding: "Finding you…", fail: "Couldn't get your location — set it in Settings.", done: (c) => `Prayer times are now for ${c}` },
    fo: { title: "Follow my location", off: "Off — the times are for the place set below.", asking: "Waiting for Android's location permission…",
      always: (p, ago) => `On — the times follow you, even with the app closed. Now: ${p}${ago ? ` (${ago} ago)` : ""}.`,
      while: (p) => `On while the app is open. Now: ${p}. Allow it "all the time" so the times follow you with the app closed.`,
      allow: "Allow all the time", denied: "Location not allowed — you can allow it in the phone's settings.",
      note: "Rough (cell towers and Wi-Fi). Android's place lookup (Google) gives the town its name. The place changes once you've moved a few kilometres; a place set by hand gives way when you move.",
      moved: (c) => `Prayer times now for ${c} (your location)`, min: (n) => `${n} min`, hr: (n) => `${n} h`, day: (n) => `${n} d` },
    q: { from: "from true north", facing: "You're facing the Qibla", right: (d) => `Turn right ${d}°`, left: (d) => `Turn left ${d}°`,
      dist: (km) => `The Kaʿbah is ${km} km away`, flat: "Hold your phone flat, or upright in front of you.",
      calib: "The compass needs calibrating: move your phone in a figure 8, away from metal and magnets.",
      none: (d, dir) => `This phone has no compass. Face ${d}° clockwise from north (${dir}).`,
      quiet: (d, dir) => `No reading from the phone's compass yet — trying again. Meanwhile: face ${d}° clockwise from north (${dir}).`, reading: "Reading the compass…",
      hint: "Keep the phone away from metal, magnets and earbuds.", myLoc: "My location",
      dirs: ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"], card: ["N", "E", "S", "W"] },
    ear: { models: [["v3", "Speech model: built in (v3.1)"], ["v4", "Speech model: TajweedFormer V4 · new, being tried"]],
      v4note: "V4 is Quran Lab's newer model, run by Quran Lab's own kit: it downloads the model from them once (about 55 MB) and always sends them anonymous usage counts. Your recitation stays on the phone unless you agree on Quran Lab's own sheet.",
      opts: [["phone-new", "On the phone · follows the words (new)"], ["phone-old", "On the phone · counts as before"], ["page-old", "In the page · as before"]],
      note: "Takes effect the next time listening starts.", starting: "Starting…", label: "Phone listener", micDenied: "Microphone permission denied",
      failed: "Listener didn't start", text: "Listening and counting. The screen can go off.", stop: "Stop", cant: "The listener can't follow this one — tap to count" },
    rec: { title: "Keep recordings of my listening sessions", note: "To help improve the listener: each session's audio as the app heard it, and what it counted. They stay on this phone until you save or delete them.",
      none: "No recordings yet.", some: (n, m, mb) => `${n} recording${n === 1 ? "" : "s"} · ${m} min · ${mb} MB`, save: "Save them…", del: "Delete them",
      sure: "Delete all the recordings?", saved: (n) => `Saved ${n} recording${n === 1 ? "" : "s"}`, failed: "Couldn't save them", on: "recording" },
    tasbih: "Tasbīḥ", reset: "Reset", back: "Back", smaller: "Smaller text", bigger: "Larger text", focus: "Only the text and the counter", list: "All adhkār",
    months: ["Muḥarram", "Ṣafar", "Rabīʿ al-Awwal", "Rabīʿ al-Ākhir", "Jumādā al-Ūlā", "Jumādā al-Ākhirah", "Rajab", "Shaʿbān", "Ramaḍān", "Shawwāl", "Dhū al-Qaʿdah", "Dhū al-Ḥijjah"],
    hsuffix: "AH", next: "Next prayer", nextTag: "next", until: "in", adh: "Adhkār", adhDone: "Done ✓",
    mid: "Middle of the night", third: "Last third of the night", change: "Change", asr1: "ʿAṣr: standard", asr2: "ʿAṣr: Ḥanafī",
    hijri: "Hijri date", hijriAdj: ["−2", "−1", "As calculated", "+1", "+2"], hijriNote: "Umm al-Qura calendar; adjust it to match the moonsighting where you are.",
    hijriMaghrib: "The new Hijri day begins at Maghrib", look: "Appearance", dark: "Dark", light: "Light",
    w: { in: "in %s", open: "Open Adhkār once to show the times", after: "After prayer", morning: "Morning", evening: "Evening", sleep: "Before sleep", now: "Now", done: "Done",
      mid: "Middle of the night", third: "Last third" },
    loc: "en-US", dateLocale: undefined,
  };
  const KEYS = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
  const P5 = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const ICON = {
    home: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>',
    prayer: '<svg viewBox="0 0 24 24"><path d="M4 20h16M6 20v-6.5a6 6 0 0 1 12 0V20M12 4v3.5M10.5 5.5h3M9.5 20v-3a2.5 2.5 0 0 1 5 0v3"/></svg>',
    tasbih: '<svg viewBox="0 0 24 24"><circle cx="12" cy="4.5" r="1.6"/><circle cx="17.3" cy="6.7" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/><circle cx="17.3" cy="17.3" r="1.6"/><circle cx="6.7" cy="6.7" r="1.6"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="6.7" cy="17.3" r="1.6"/><path d="M12 18.5v3"/></svg>',
    places: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3Z"/></svg>',
    settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    qibla: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.3 4.9-4.9 2.3 2.3-4.9z"/></svg>',
    reset: '<svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/></svg>',
    focus: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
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
  window.__azHijriOf = (day) => hijriOf(day, hijriAdj());                  // for the fasting reminders (daytime date)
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
  for (const t of ["home", "prayer", "qibla", "places", "settings"]) {
    const b = mk("button"); b.type = "button"; b.dataset.tab = t;
    const ic = mk("span", "ic"); ic.innerHTML = ICON[t];
    b.append(ic, mk("span", null, L.nav[t]));
    b.onclick = () => { tick(); tab(t); };
    nav.append(b);
  }
  document.body.append(nav);

  const pv = mk("section", "hidden"); pv.id = "prayerView";
  pv.innerHTML = `<div class="appLoc hidden" id="pvLoc"></div><div class="pvHead"><div class="pvHijri" id="pvHijri"></div><div class="pvGreg" id="pvGreg"></div></div>
    <div class="pvHero"><div id="pvArcBox" style="width:100%"></div><div class="pvNext" id="pvNextL"></div><div class="pvNName" id="pvNName"></div>
    <div class="pvNTime" id="pvNTime"></div><div class="pvCd" id="pvCd"></div></div>
    <div class="pvList" id="pvList"></div><div class="pvAvoid" id="pvAvoid"></div><div class="pvNight" id="pvNight"></div><button class="pvMeta" id="pvMeta" type="button"></button>`;
  $id("home").after(pv);

  const qv = mk("section", "hidden"); qv.id = "qiblaView";
  qv.innerHTML = `<div class="appLoc hidden" id="qbLoc"></div>
    <div class="qbTurn" id="qbTurn"></div>
    <div class="qbDial"><svg viewBox="-180 -180 360 360" aria-hidden="true"><g id="qbRose"></g>
      <path class="qbPointer" d="M0 -161 L-11 -179 L11 -179 Z"/><circle class="qbHub" r="5"/></svg></div>
    <div class="qbDeg"><b id="qbDeg"></b><span id="qbFrom"></span></div>
    <p class="qbHint" id="qbHint"></p>
    <button class="pvMeta" id="qbMeta" type="button"></button>`;
  pv.after(qv);

  // ---------------------------------------------------------------- Places: prayer times in cities you are not in
  const PL = AR ? {
    title: "مواقيت مدن أخرى", find: "ابحثي عن مدينة — مكة، لندن…", none: "لا توجد مدينة بهذا الاسم في القائمة.",
    empty: "أضيفي مدينة لتري مواقيتها. مكانك وتذكيراتك تبقى كما هي.", add: "إضافة", remove: "إزالة",
    nowThere: "الآن هناك", hanafi: "العصر: حنفي", diff: (h) => (h === 0 ? "نفس توقيتك" : h > 0 ? `متقدّمة ${h} س` : `متأخرة ${-h} س`),
  } : {
    title: "Prayer times elsewhere", find: "Search a city — Makkah, London…", none: "No city by that name in the list.",
    empty: "Add a city to see its prayer times. Your own place and reminders stay as they are.", add: "Add", remove: "Remove",
    nowThere: "Now there", hanafi: "ʿAṣr: Ḥanafī", diff: (h) => (h === 0 ? "same time as you" : h > 0 ? `${h}h ahead` : `${-h}h behind`),
  };
  const PKEY = "azkar.places.v1";
  const plGet = () => { try { const a = JSON.parse(localStorage.getItem(PKEY) || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
  const plSet = (a) => { try { localStorage.setItem(PKEY, JSON.stringify(a)); } catch (_) {} };
  const cityOf = (key) => (typeof CITIES !== "undefined" ? CITIES.find((c) => `${c[0]}|${c[2]}` === key) : null);
  const fold = (x) => String(x).normalize("NFD").replace(/[\u0300-\u036f\u064b-\u065f\u0670\u02bb\u02bf\u02be'ʿʾ]/g, "").replace(/[أإآ]/g, "ا").toLowerCase();
  const zparts = (tz, t) => {                 // the date and clock in that city
    const o = {}; for (const p of new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" }).formatToParts(t)) o[p.type] = p.value;
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, min: +o.minute, wd: o.weekday };
  };
  const zclock = (tz, t) => { try { return new Intl.DateTimeFormat(L.loc, { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(t); } catch (_) { return ""; } };
  function cityTimes(c, now) {               // that city's own date, its country's method; the instants are the same for everyone
    const z = zparts(c[5], now), m = methodFor(c[2]), [fa, ia] = m.pair.split("/").map(Number);
    const s = { lat: c[3], lng: c[4], fajr_angle: fa, isha_angle: ia, asr_factor: m.asr };
    const t = prayerTimes(new Date(z.y, z.m - 1, z.d), s);
    const keys = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
    let next = keys.find((k) => k !== "sunrise" && t[k] > now), nt = next ? t[next] : null;
    if (!next) { next = "fajr"; nt = prayerTimes(new Date(z.y, z.m - 1, z.d + 1), s).fajr; }
    // the night there: from Maghrib to the next Fajr (before Fajr, still last night's)
    const night = now < t.fajr ? [prayerTimes(new Date(z.y, z.m - 1, z.d - 1), s).maghrib, t.fajr] : [t.maghrib, prayerTimes(new Date(z.y, z.m - 1, z.d + 1), s).fajr];
    const span = +night[1] - +night[0], mid = new Date(+night[0] + span / 2), third = new Date(+night[0] + (2 * span) / 3);
    return { z, t, next, nt, fri: z.wd === "Fri", hanafi: m.asr === 2, mid, third, inThird: now >= third && now < night[1] };
  }
  const plv = mk("section", "hidden"); plv.id = "placesView";
  plv.innerHTML = `<h3 class="plTitle"></h3><input id="plFind" type="search" autocomplete="off" enterkeyhint="search"><div id="plHits"></div><div id="plList"></div><p class="plEmpty" id="plEmpty"></p>`;
  qv.after(plv);
  plv.querySelector(".plTitle").textContent = PL.title;
  const plFind = $id("plFind"); plFind.placeholder = PL.find;
  function plHits() {
    const box = $id("plHits"); box.innerHTML = "";
    const q = fold(plFind.value.trim()); if (!q || typeof CITIES === "undefined") return;
    const have = new Set(plGet());
    const hits = CITIES.filter((c) => fold(c[0]).split(/[\s,()-]+/).concat([fold(c[0])]).some((w) => w.startsWith(q)) || fold(c[1]).includes(q)).slice(0, 8);
    if (!hits.length) { box.append(mk("p", "plNone", PL.none)); return; }
    for (const c of hits) {
      const key = `${c[0]}|${c[2]}`, b = mk("button", "plHit"); b.type = "button";
      b.append(mk("span", null, AR ? c[1] : c[0]), mk("small", null, have.has(key) ? "✓" : `+ ${PL.add}`));
      b.onclick = () => { tick(); const a = plGet(); if (!a.includes(key)) a.unshift(key); plSet(a); plFind.value = ""; plFind.blur(); plHits(); renderPlaces(); };
      box.append(b);
    }
  }
  plFind.oninput = plHits;
  let plTimer = 0;
  function renderPlaces() {
    const list = $id("plList"), now = new Date(); list.innerHTML = "";
    const keys = plGet().filter(cityOf);
    $id("plEmpty").textContent = keys.length ? "" : PL.empty;
    for (const key of keys) {
      const c = cityOf(key), r = cityTimes(c, now), card = mk("div", "plCard"); card.dataset.key = key;
      const head = mk("div", "plHead"), nm = mk("b", "plName", AR ? c[1] : c[0]);
      const off = Math.round((Date.UTC(r.z.y, r.z.m - 1, r.z.d, r.z.h, r.z.min) - Math.floor(+now / 60000) * 60000) / 1800000) / 2 + Math.round(now.getTimezoneOffset() / 30) / 2;
      const clk = mk("span", "plClock", `${zclock(c[5], now)} · ${PL.diff(off)}`);
      const x = mk("button", "plX", "×"); x.type = "button"; x.title = PL.remove; x.setAttribute("aria-label", PL.remove);
      x.onclick = () => { tick(); plSet(plGet().filter((k) => k !== key)); renderPlaces(); };
      head.append(nm, clk, x);
      const nx = mk("div", "plNext");
      nx.append(mk("span", null, nameOf(r.next, r.fri && r.next === "dhuhr")), mk("b", null, zclock(c[5], r.nt)), mk("em", null, plIn(r.nt - now)));
      const row = mk("div", "plRow");
      for (const k of KEYS) {
        const cell = mk("div", "plCell" + (k === r.next && +r.nt === +r.t[k] ? " next" : "") + (r.t[k] <= now ? " past" : ""));
        cell.append(mk("span", null, nameOf(k, r.fri)), mk("b", null, zclock(c[5], r.t[k])));
        row.append(cell);
      }
      const nt2 = mk("div", "plNight");
      const a1 = mk("span"); a1.append(mk("em", null, L.mid), mk("b", null, zclock(c[5], r.mid)));
      const a2 = mk("span", r.inThird ? "now" : ""); a2.append(mk("em", null, L.third), mk("b", null, zclock(c[5], r.third)));
      nt2.append(a1, a2);
      card.append(head, nx, row, nt2);
      if (r.hanafi) card.append(mk("small", "plMeta", PL.hanafi));
      list.append(card);
    }
  }
  function plIn(ms) { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return AR ? `${L.until} ${h ? `${h} س ${pad2(m % 60)} د` : `${m} د`}` : `${L.until} ${h ? `${h}h ${pad2(m % 60)}m` : `${m} min`}`; }
  window.__azPlaces = { get: plGet, set: (a) => { plSet(a); renderPlaces(); }, times: (key) => { const c = cityOf(key); if (!c) return null; const r = cityTimes(c, new Date()); return { tz: c[5], next: r.next, mid: +r.mid, third: +r.third, night: [...document.querySelectorAll(`.plCard[data-key="${key}"] .plNight b`)].map((b) => b.textContent), t: Object.fromEntries(Object.entries(r.t).map(([k, v]) => [k, +v])), shown: [...document.querySelectorAll(`.plCard[data-key="${key}"] .plCell b`)].map((b) => b.textContent) }; }, clock: zclock };
  $id("pvMeta").onclick = () => { tick(); tab("settings"); setTimeout(() => { const g = $id("btnGeo"); if (g) g.scrollIntoView({ block: "center" }); }, 250); };

  let cur = "home", pvTimer = 0;
  function syncNav() {
    const modal = document.querySelector("#settingsModal.open");
    const active = modal ? "settings" : cur;
    for (const b of nav.children) b.classList.toggle("on", b.dataset.tab === active);
    html.classList.toggle("nonav", state.view !== "home");
    html.classList.toggle("insession", state.view === "session");
  }
  function closeViews() {
    if (!pv.classList.contains("hidden")) { pv.classList.add("hidden"); clearInterval(pvTimer); }
    if (!qv.classList.contains("hidden")) { qv.classList.add("hidden"); qiblaOff(); }
    if (!plv.classList.contains("hidden")) { plv.classList.add("hidden"); clearInterval(plTimer); }
    cur = "home";
  }
  function closeSettings() { const m = $id("settingsModal"); if (m && m.classList.contains("open")) m.classList.remove("open"); }
  function tab(t) {
    if (t === "settings") { if (!document.querySelector("#settingsModal.open")) openSettings(); syncNav(); return; }
    closeSettings();
    if (state.view !== "home") show("home");
    closeViews();
    if (t === "prayer") {
      $id("home").classList.add("hidden"); pv.classList.remove("hidden"); cur = "prayer";
      renderPrayer(); clearInterval(pvTimer); pvTimer = setInterval(tickPrayer, 1000);
    } else if (t === "places") {
      $id("home").classList.add("hidden"); plv.classList.remove("hidden"); cur = "places";
      renderPlaces(); clearInterval(plTimer); plTimer = setInterval(renderPlaces, 20000);
    } else if (t === "qibla") {
      $id("home").classList.add("hidden"); qv.classList.remove("hidden"); cur = "qibla";
      qiblaOn();
    } else {
      $id("home").classList.remove("hidden"); renderHome();
    }
    window.scrollTo(0, 0);
    syncNav();
  }
  window.__azTab = tab;

  // the page's own view changes (a session begins, Home from a session…) close the Prayer screen
  const show0 = window.show;
  window.show = function (v) { closeViews(); const r = show0.apply(this, arguments); syncNav(); return r; };
  new MutationObserver(syncNav).observe($id("settingsModal"), { attributes: true, attributeFilter: ["class"] });

  // the phone's Back button (or the Back swipe): what is on top first — the Tasbīḥ counter (open over any tab), a
  // dialog, Settings, the list of adhkār — then the Prayer or Qibla tab goes home; at home the app steps aside
  const back0 = window.__azBack;
  window.__azBack = () => {
    const tas = $id("tasbih");
    if (tas && !tas.classList.contains("hidden")) return back0 ? back0() : false;
    if (document.querySelector(".modal.open") || ($id("drawer") && $id("drawer").classList.contains("open"))) return back0 ? back0() : false;
    if (cur === "prayer" || cur === "qibla" || cur === "places") { tab("home"); return true; }
    return back0 ? back0() : false;
  };

  // ---------------------------------------------------------------- while listening: the notification follows along
  // (the dhikr being recited, its count, how far the session has come — a live update on the lock screen)
  function liveSend() {
    try {
      if (!state.listening || state.view !== "session" || !N || !N.listenProgress) return;
      const z = active(); if (!z) return;
      const list = itemsOf(state.period), c = countOf(z.id), fin = list.filter((x) => isDone(x)).length;
      const share = isDone(z) ? 0 : Math.min(99, Math.floor((100 * c) / Math.max(1, z.target)));
      const text = AR ? `${c} من ${z.target} · أُنجز ${fin} من ${list.length}` : `${c} of ${z.target} · ${fin} of ${list.length} done`;
      N.listenProgress(z.title, text, `${c}/${z.target}`, fin * 100 + share, list.length);
    } catch (_) {}
  }
  for (const fn of ["renderCounter", "startListening"]) {
    const f0 = window[fn];
    if (typeof f0 === "function") window[fn] = function () { const r = f0.apply(this, arguments); setTimeout(liveSend, fn === "startListening" ? 600 : 0); return r; };
  }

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

  // ---------------------------------------------------------------- app bars on the Tasbīḥ and reading screens
  function iconBtn(b, svg, label) { if (!b) return; b.className = "appIcon"; b.innerHTML = svg; b.setAttribute("aria-label", label); b.title = label; }
  {
    const back = $id("tBack");
    if (back) {
      iconBtn(back, ICON.back, L.back); back.classList.add("appBack");
      back.after(mk("b", "appTitle", L.tasbih));
      iconBtn($id("tReset"), ICON.reset, L.reset);
      const minus = $id("tMinus"); if (minus) minus.className = "appPill";
    }
    const home = $id("btnHome"), title = $id("sTitle"), count = $id("sCount");
    if (home && title && count) {
      iconBtn(home, ICON.back, L.back); home.classList.add("appBack");
      const box = mk("div", "appTitles"); home.after(box); box.append(title, count);
      const smaller = $id("btnSmaller"), bigger = $id("btnBigger");
      for (const [b, label] of [[smaller, L.smaller], [bigger, L.bigger]]) if (b) { b.className = "appIcon txt"; b.setAttribute("aria-label", label); }
      iconBtn($id("btnFocus"), ICON.focus, L.focus);
      iconBtn($id("btnList"), ICON.list, L.list);
    }
  }

  // ---------------------------------------------------------------- recordings of listening sessions (when turned on):
  // the audio exactly as the listener got it, and a log of what the app did, so the listener can be measured on the
  // owner's own recitation. The phone keeps them (Recordings.kt) until he saves them as one zip or deletes them.
  const recOn = () => pref("recSessions", false) === true;
  let rec = null;
  const recT = () => (rec ? +(rec.samples / 16000).toFixed(2) : 0);
  function recLog(type, o) { if (rec) rec.log.push(Object.assign({ t: recT(), type }, o || {})); }
  function recBegin() {
    if (rec || !recOn()) return;
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    const name = `azkar-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${AR ? "ar" : "en"}-${state.period || ""}`;
    let ok = false; try { ok = N.recBegin(name); } catch (_) {}
    if (!ok) return;
    rec = { name, samples: 0, buf: [], n: 0, flushes: 0, log: [] };
    const S = state.settings || {};
    recLog("start", { edition: AR ? "ar" : "en", period: state.period, engine: S.engine, tolerance: S.tolerance, app: (() => { try { return N.version(); } catch (_) { return ""; } })(),
      listener: local && local.native ? "phone" : "page", counting: local && local.native ? local.method : "old", started: d.toISOString() });
    recDhikr();
  }
  function recDhikr() {
    const z = typeof active === "function" ? active() : null;
    if (z) recLog("dhikr", { id: z.id, title: z.title || "", target: z.target, count: countOf(z.id), arabic: z.arabic || "", sk: z.sk || "" });
  }
  function recFlush() {
    if (!rec || !rec.n) return;
    const pcm = new Int16Array(rec.n); let o = 0;
    for (const c of rec.buf) { pcm.set(c, o); o += c.length; }
    rec.buf = []; rec.n = 0;
    const u8 = new Uint8Array(pcm.buffer); let bin = "";
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    try { N.recAudio(btoa(bin)); } catch (_) {}
    if (++rec.flushes % 15 === 0) try { N.recCheck(recJSON()); } catch (_) {}   // the log so far, every 15 s or so
  }
  const recJSON = () => JSON.stringify({ v: 1, rate: 16000, name: rec.name, log: rec.log });
  function recEnd() {
    if (!rec) return;
    recFlush(); recLog("end", { count: (() => { const z = typeof active === "function" ? active() : null; return z ? countOf(z.id) : null; })() });
    try { N.recEnd(recJSON()); } catch (_) {}
    rec = null; recRow();
  }
  window.__azRec = {
    audio(buf) {                         // 16 kHz samples, as sent to the listener
      if (!rec) recBegin();
      if (!rec) return;
      const s = new Int16Array(buf.length);
      for (let i = 0; i < buf.length; i++) { const v = Math.max(-1, Math.min(1, buf[i])); s[i] = v < 0 ? v * 32768 : v * 32767; }
      rec.buf.push(s); rec.n += s.length; rec.samples += s.length;
      if (rec.n >= 16000) recFlush();
    },
  };
  const bump0 = window.bump;
  window.bump = function (step, source) {
    const r = bump0.apply(this, arguments);
    if (rec) { const z = active(); recLog(source !== undefined ? "voice" : step > 0 ? "tap" : "undo", { step, count: z ? countOf(z.id) : null, heard: source !== undefined ? String(source || "").slice(-40) : undefined }); }
    return r;
  };
  const setActive0 = window.setActive;
  window.setActive = function () { const r = setActive0.apply(this, arguments); recDhikr(); return r; };
  const onHeard0 = window.onHeard;
  window.onHeard = function (res, z) {
    const before = state.pos, r = onHeard0.apply(this, arguments);
    if (rec && res && res.ok) {
      if (state.pos !== before) recLog("pos", { pos: state.pos });
      if (res.heard && res.heard !== rec.heard) { rec.heard = res.heard; recLog("heard", { heard: res.heard.slice(-24) }); }
    }
    return r;
  };
  const stopLocal0 = window.stopLocal;
  window.stopLocal = async function () { const r = await stopLocal0.apply(this, arguments); recEnd(); return r; };
  window.addEventListener("pagehide", recEnd);

  // Settings → Listening: the switch, and what is kept
  function recRow() {
    const box = $id("recBox"); if (!box) return;
    let sum = { count: 0, bytes: 0, minutes: 0 };
    try { sum = JSON.parse(N.recSummary()); } catch (_) {}
    const line = $id("recLine"); line.innerHTML = "";
    if (!sum.count) { line.append(document.createTextNode(L.rec.none)); return; }
    line.append(document.createTextNode(L.rec.some(sum.count, Math.max(1, Math.round(sum.minutes)), (sum.bytes / 1048576).toFixed(1)) + " · "));
    const sv = mk("button", "linkish", L.rec.save); sv.type = "button"; sv.onclick = () => { tick(); try { N.recSave(); } catch (_) {} };
    const dl = mk("button", "linkish", L.rec.del); dl.type = "button";
    dl.onclick = () => { if (!confirm(L.rec.sure)) return; try { N.recDelete(); } catch (_) {} recRow(); };
    line.append(sv, document.createTextNode(" · "), dl);
  }
  window.__azRecSaved = (n) => { window.toast && toast(n >= 0 ? L.rec.saved(n) : L.rec.failed, 3500); recRow(); };
  {
    const h = [...document.querySelectorAll("#settingsModal h4")][0], grid = h && h.nextElementSibling;
    if (grid) {
      const box = mk("div"); box.id = "recBox"; box.style.cssText = "margin:.6rem 0 .2rem";
      const lab = mk("label", "chk"), cb = mk("input"); cb.type = "checkbox"; cb.id = "sRec"; cb.checked = recOn();
      lab.append(cb, document.createTextNode(" " + L.rec.title));
      cb.onchange = () => { setPref("recSessions", cb.checked); if (!cb.checked && rec) recEnd(); };
      const note = mk("p", "faint", L.rec.note); note.style.cssText = "font-size:.75rem;margin:-.2rem 0 .3rem";
      const line = mk("p", "faint"); line.id = "recLine"; line.style.cssText = "font-size:.75rem;margin:0";
      box.append(lab, note, line); grid.after(box);
      new MutationObserver(() => { if ($id("settingsModal").classList.contains("open")) { cb.checked = recOn(); recRow(); } })
        .observe($id("settingsModal"), { attributes: true, attributeFilter: ["class"] });
    }
  }

  // ---------------------------------------------------------------- Settings → Prayer times → Follow my location
  function ago(t) {
    const m = Math.round((Date.now() - t) / 60000);
    return !t ? "" : m < 60 ? L.fo.min(Math.max(1, m)) : m < 48 * 60 ? L.fo.hr(Math.round(m / 60)) : L.fo.day(Math.round(m / 1440));
  }
  function followRow(st) {
    const cb = $id("sFollow"), line = $id("followLine"), btn = $id("followAlways");
    if (!cb || !line) return;
    if (!st) try { st = JSON.parse(N.followStatus()); } catch (_) { return; }
    cb.checked = !!st.on;
    const p = (state.settings && state.settings.place) || (st.place && st.place.place) || "";   // in the page's own language
    line.textContent = !st.on ? L.fo.off : st.perm === "none" ? L.fo.denied : st.perm === "always" ? L.fo.always(p, ago(st.seen || (st.place && st.place.t))) : L.fo.while(p);
    btn.classList.toggle("hidden", !(st.on && st.perm === "while"));
  }
  window.__azFollow = (s) => { let st = null; try { st = JSON.parse(s); } catch (_) {} followRow(st); setTimeout(() => { adoptNative(); followRow(); }, 2500); };
  {
    const h = [...document.querySelectorAll("#settingsModal h4")].find((x) => x.nextElementSibling && x.nextElementSibling.querySelector && x.nextElementSibling.querySelector("#sCity"));
    if (h && typeof N.followStatus === "function") {
      const box = mk("div"); box.id = "followBox"; box.style.cssText = "margin:.1rem 0 .6rem";
      const lab = mk("label", "chk"), cb = mk("input"); cb.type = "checkbox"; cb.id = "sFollow";
      lab.append(cb, document.createTextNode(" " + L.fo.title));
      const line = mk("p", "faint"); line.id = "followLine"; line.style.cssText = "font-size:.75rem;margin:-.2rem 0 .3rem";
      const btn = mk("button", "sm hidden", L.fo.allow); btn.type = "button"; btn.id = "followAlways";
      const note = mk("p", "faint", L.fo.note); note.style.cssText = "font-size:.72rem;margin:.3rem 0 0";
      cb.onchange = () => {
        tick();
        const r = N.follow(cb.checked);
        if (r === "asking") line.textContent = L.fo.asking; else { try { followRow(JSON.parse(r)); } catch (_) {} setTimeout(() => { adoptNative(); followRow(); }, 2500); }
      };
      btn.onclick = () => { tick(); N.followAlways(); };
      box.append(lab, line, btn, note);
      h.after(box);
      new MutationObserver(() => { if ($id("settingsModal").classList.contains("open")) followRow(); })
        .observe($id("settingsModal"), { attributes: true, attributeFilter: ["class"] });
    }
  }

  // ---------------------------------------------------------------- the phone's own listener (Ear): the phone runs the
  // model on the microphone as Android gives it to speech recognisers, and sends what it hears every 0.48 s (12 frames
  // of letter probabilities); the page's listener counts them, the new way (following the words) or as before.
  const earMode = () => `${pref("listener", "phone") === "page" ? "page" : "phone"}-${pref("counting", "new") === "old" ? "old" : "new"}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const startPage = window.startLocal, stopPage = window.stopLocal;
  async function startEar() {
    const st0 = window.__azEarStatus();
    const toPage = async () => {                       // the phone's listener can't run here: the page's own, as before
      window.__azEarOn = false; window.__azkarStartLoad && window.__azkarStartLoad();
      try { state.engine = await (await fetch("/api/engine")).json(); } catch (_) {}
      return startPage();
    };
    if (st0.error) return toPage();
    setMicUi(false, L.ear.starting);
    const me = { native: true, started: false, pending: [], inflight: false, level: 0, timer: null, queue: [], busy: false, final: null,
      method: earMode().endsWith("old") ? "old" : "new" };
    local = me;
    for (let i = 0; i < 1800; i++) {                  // it loads when the app opens (the first time, it downloads)
      const st = window.__azEarStatus(); state.engine = st; renderEngineDot();
      if (st.ready || st.error) break;
      $("micStatus").textContent = st.note || L.ear.starting;
      await sleep(1000);
      if (local !== me) return;
    }
    const st = window.__azEarStatus();
    if (!st.ready) { local = null; return toPage(); }
    const r = await (await fetch("/api/listen/start", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tolerance: Number(state.settings.tolerance) || 0.3, method: me.method, native: true, letters: st.letters }) })).json();
    if (local !== me) return;
    if (!r.ok) { local = null; setMicUi(false, L.ear.failed); return; }
    me.started = true;
    recBegin();                                       // the recording, if kept, starts with the microphone
    try { N.listening(true, PERIOD_NAME[state.period] || document.title, L.ear.text, L.ear.stop); } catch (_) {}
    let res = N.earStart(window.__azEarTest === true);
    if (res === "mic") res = await new Promise((ok) => { window.__azEarMic = (g) => ok(g ? N.earStart(false) : "denied"); });
    if (res !== "started") {
      local = null; recEnd();
      try { await fetch("/api/listen/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch (_) {}
      setMicUi(false, res === "denied" ? L.ear.micDenied : L.ear.failed);
      return;
    }
    me.ear = true;
    setMicUi(true, L.ear.label);
    const z = active(); if (z && !z.voice) $("micStatus").textContent = L.ear.cant;
  }
  async function pump(me) {
    if (me.busy) return;
    me.busy = true;
    try {
      while (me.queue.length && local === me) {
        const o = me.queue.shift(), z = active();
        $("lvl").style.width = Math.min(100, Math.round(me.level * 160)) + "%";
        try {
          const res = await (await fetch(`/api/listen/frames?id=${encodeURIComponent(z ? z.id : "")}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) })).json();
          onHeard(res, z);
        } catch (_) {}
      }
    } finally { me.busy = false; }
  }
  window.__azEar = (o) => {
    const me = local;
    if (!me || !me.native) return;
    if (o.final) { if (me.final) me.final(); return; }
    me.level = Math.max(o.lvl || 0, me.level * 0.85);
    if (o.ms) { me.ms = (me.ms || 0) + o.ms; me.chunks = (me.chunks || 0) + 1; }
    if (rec) {
      rec.samples = o.n;                              // the recording and its log on the microphone's clock
      if (o.n - (rec.checkAt || 0) >= 15 * 16000) { rec.checkAt = o.n; try { N.recCheck(recJSON()); } catch (_) {} }   // the log so far, every 15 s
    }
    me.queue.push(o);
    pump(me);
  };
  async function stopEar() {
    const me = local;
    if (me.ear) {
      const done = new Promise((ok) => { me.final = ok; setTimeout(ok, 4000); });
      try { N.earStop(); } catch (_) {}
      await done;                                     // what was said to the very end has come in
    }
    for (let i = 0; i < 100 && (me.busy || me.queue.length); i++) { pump(me); await sleep(30); }
    local = null;
    const z = active();
    try { onHeard(await (await fetch("/api/listen/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).json(), z); } catch (_) {}
    if (me.chunks) { const st = window.__azEarStatus(); recLog("perf", { chunks: me.chunks, ms: +(me.ms / me.chunks).toFixed(1), threads: st.threads, model: st.model }); }
    recEnd();
    setMicUi(false, "");
  }
  window.startLocal = function () { return window.__azEarOn ? startEar() : startPage.apply(this, arguments); };
  window.stopLocal = function () { return local && local.native ? stopEar() : stopPage.apply(this, arguments); };

  // Settings → Listening → Listener: the phone's own or the page's, and how it counts (saved with the other settings)
  {
    const sel = $id("sEngine"), lab = sel && sel.closest("label");
    if (lab && typeof N.earStatus === "function") {
      const ear = mk("select"); ear.id = "sEar";
      for (const [v, t] of L.ear.opts) ear.append(new Option(t, v));
      sel.style.display = "none"; sel.after(ear);
      const note = mk("span", "faint", L.ear.note); note.style.cssText = "font-size:.72rem;display:block;margin-top:.2rem";
      ear.after(note);
      // the microphone choice is the page's own (the phone's listener uses the phone's microphone)
      const micLab = $id("sMic") && $id("sMic").closest("label");
      const sync = () => { if (micLab) micLab.style.display = ear.value.startsWith("phone") ? "none" : ""; };
      // which speech model the phone's listener runs (when this build has Quran Lab's key): built in, or V4
      let v4 = null;
      try { if (typeof N.earModel === "function" && JSON.parse(N.earStatus()).v4) {
        v4 = mk("select"); v4.id = "sEarModel";
        for (const [v, t] of L.ear.models) v4.append(new Option(t, v));
        const n4 = mk("span", "faint", L.ear.v4note); n4.style.cssText = "font-size:.72rem;display:block;margin-top:.2rem";
        const wrap = mk("div"); wrap.id = "earModelRow"; wrap.style.marginTop = ".6rem"; wrap.append(v4, n4);
        note.after(wrap);
      } } catch (_) {}
      ear.onchange = sync;
      new MutationObserver(() => { if ($id("settingsModal").classList.contains("open")) { const m = earMode(); ear.value = [...ear.options].some((o) => o.value === m) ? m : "phone-new"; sync(); if (v4) { try { v4.value = N.earModel(); } catch (_) {} $id("earModelRow").style.display = ear.value.startsWith("phone") ? "" : "none"; } } })
        .observe($id("settingsModal"), { attributes: true, attributeFilter: ["class"] });
      $id("btnSaveSettings").addEventListener("click", async () => {
        const [li, co] = ear.value.split("-");
        const was = pref("listener", "phone");
        setPref("listener", li); setPref("counting", co);
        if (v4 && li === "phone") { try { if (N.earModel() !== v4.value) { N.earSetModel(v4.value); try { state.engine = await (await fetch("/api/engine")).json(); } catch (_) {} renderEngineDot(); pollEngine(); } } catch (_) {} }
        if (li !== was) {
          window.__azEarOn = li === "phone";
          if (li === "phone") { try { N.earPrepare(); } catch (_) { window.__azEarOn = false; } }
          else { try { N.earRelease(); } catch (_) {} window.__azkarStartLoad && window.__azkarStartLoad(); }
          try { state.engine = await (await fetch("/api/engine")).json(); } catch (_) {}
          renderEngineDot(); pollEngine();
        }
      }, true);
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

  // the three times the Prophet ﷺ forbade prayer in (ʿUqbah ibn ʿĀmir, Muslim 831): as the sun rises until it is up,
  // when it stands at its height until it passes the meridian, and as it sets. In minutes, after Ibn ʿUthaymīn
  // (al-Sharḥ al-Mumtiʿ 4/88, 4/113-4): a spear's length is 10-12 minutes, so a quarter of an hour to be safe; the
  // midday time about ten minutes before zawāl; and before sunset the same measure as after sunrise. Dhuhr here is the
  // sun's transit (zawāl) itself, and Maghrib is sunset.
  function avoidTimes(t) {
    const m = 6e4;
    return { rise: [+t.sunrise, +t.sunrise + 15 * m], zawal: [+t.dhuhr - 10 * m, +t.dhuhr], set: [+t.maghrib - 15 * m, +t.maghrib] };
  }
  function spanText(a, b) {                    // "11:37 – 11:47 AM": the AM/PM once when both share it
    const x = fmtTime(new Date(a)), y = fmtTime(new Date(b)), sx = x.split(" "), sy = y.split(" ");
    const one = sx.length > 1 && sx.length === sy.length && sx[sx.length - 1] === sy[sy.length - 1];
    return `${one ? sx.slice(0, -1).join(" ") : x} – ${y}`;
  }

  // ---------------------------------------------------------------- a place guessed from the time zone: say so, once
  function guessed() {
    const s = state.settings || {}, c = typeof cityByTz === "function" ? cityByTz() : null;
    return !!c && !pref("placeChecked", false) && Math.abs(Number(s.lat) - c[3]) < 1e-6 && Math.abs(Number(s.lng) - c[4]) < 1e-6;
  }
  function locCard(box) {
    if (!box) return;
    const show = guessed();
    box.classList.toggle("hidden", !show);
    if (!show || box.dataset.busy) return;
    box.innerHTML = "";
    const city = state.settings.place || CITY_NAME(cityByTz());
    const row = mk("div", "row");
    const use = mk("button", "pri", L.pl.use); use.type = "button";
    use.onclick = () => { tick(); locate(box); };
    const keep = mk("button", null, L.pl.keep(city)); keep.type = "button";
    keep.onclick = () => { tick(); setPref("placeChecked", true); box.classList.add("hidden"); };
    row.append(use, keep);
    box.append(mk("p", null, L.pl.guess(city)), row);
  }
  // the town's own name from Android's place lookup (Sandy Springs, Alpharetta…), or null (offline, or not the app)
  function townName(la, lo) {
    return new Promise((ok) => {
      if (!N || !N.nameTown) return ok(null);
      const id = "t" + Math.random().toString(36).slice(2), cb = (window.__azTownCb = window.__azTownCb || {});
      cb[id] = (n) => { delete cb[id]; ok(n || null); };
      setTimeout(() => cb[id] && cb[id](null), 9000);
      try { N.nameTown(la, lo, id, AR ? "ar" : "en"); } catch (_) { cb[id](null); }
    });
  }
  window.__azTown = (id, name) => { const f = window.__azTownCb && window.__azTownCb[id]; if (f) f(name); };
  window.azTownName = townName;
  function locate(box) {
    const p = box.querySelector("p"); box.dataset.busy = "1"; if (p) p.textContent = L.pl.finding;
    const fail = () => { delete box.dataset.busy; if (p) p.textContent = L.pl.fail; };
    if (!navigator.geolocation) return fail();
    // the phone's quick, rough fix first (Wi-Fi and cell towers); if it has none, the GPS
    const ask = (high) => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no,
      { enableHighAccuracy: high, timeout: high ? 25000 : 10000, maximumAge: 600000 }));
    ask(false).catch(() => ask(true)).then(async (pos) => {
      try {
        const la = pos.coords.latitude, lo = pos.coords.longitude, n = nearestCity(la, lo), was = cityByTz();
        const name = (await townName(la, lo)) || (n && n.d < 60 ? CITY_NAME(n.c) : L.q.myLoc);
        const body = { place: name, lat: +la.toFixed(4), lng: +lo.toFixed(4), located: true };
        if (n && n.d < 500 && (!was || was[2] !== n.c[2])) {            // another country: its usual method
          const m = methodFor(n.c[2]), [fa, ia] = m.pair.split("/").map(Number);
          Object.assign(body, { fajr_angle: fa, isha_angle: ia, asr_factor: m.asr });
        }
        const res = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
        if (res && res.settings) state.settings = res.settings;
        setPref("placeChecked", true); remember(); delete box.dataset.busy;
        window.azkarRemind && azkarRemind.sync(true);
        renderTimes(); refresh(); if (cur === "qibla") qiblaOn();
        window.toast && toast(L.pl.done(name), 3500);
      } catch (_) { fail(); }
    }, fail);
  }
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
    const cp = currentPrayer(now), list = $id("pvList"), av = avoidTimes(t); list.innerHTML = "";
    for (const k of ["fajr", "sunrise", "zawal", "dhuhr", "asr", "maghrib", "isha"]) {
      if (k === "zawal") {                 // the sun at its height: no voluntary prayer until it passes the meridian (Dhuhr)
        const z = av.zawal, inside = +now >= z[0] && +now < z[1];
        const row = mk("div", "pvRow zaw" + (+now >= z[1] ? " past" : "") + (inside ? " warn" : ""));
        const nm = mk("span", "n", L.names.zawal); nm.append(mk("em", null, inside ? `${L.noPrayer} · ${L.nowTag}` : L.noPrayer));
        row.append(nm, mk("span", "t", spanText(z[0], z[1])), mk("span", "adh none"));
        list.append(row); continue;
      }
      const past = t[k] <= now, row = mk("div", "pvRow" + (past ? " past" : "") + (k === cp && now >= t.fajr ? " cur" : "") + (!d.next.tomorrow && d.next.k === k ? " next" : ""));
      const nm = mk("span", "n", nameOf(k, d.fri)); nm.dataset.tag = L.nextTag;
      row.append(nm, mk("span", "t", fmtTime(t[k])));
      const b = mk("button", "adh" + (k === "sunrise" ? " none" : setDone(k) ? " done" : ""), k === "sunrise" ? "" : setDone(k) ? L.adhDone : L.adh);
      b.type = "button";
      if (k !== "sunrise") b.onclick = () => { tick(); beginSession(k); };
      row.append(b); list.append(row);
    }
    const avoid = $id("pvAvoid"); avoid.innerHTML = "";
    avoid.append(mk("h5", null, L.avoidTitle));
    const rows = mk("div", "rows");
    for (const k of ["rise", "zawal", "set"]) {
      const w = av[k], row = mk("div", +now >= w[0] && +now < w[1] ? "now" : +now >= w[1] ? "past" : "");
      row.append(mk("span", null, L.avoid[k]), mk("b", null, spanText(w[0], w[1])));
      rows.append(row);
    }
    avoid.append(rows, mk("p", null, L.avoidSrc));
    locCard($id("pvLoc"));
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

  // ---------------------------------------------------------------- the Qibla: great-circle bearing to the Kaʿbah,
  // and the phone's compass (true north) turning the dial; Android hands __azHeading about 20 readings a second
  const KAABA = [21.422487, 39.826206];
  function qiblaOf(lat, lng) {
    const p1 = lat * R, p2 = KAABA[0] * R, dl = (KAABA[1] - lng) * R;
    const b = Math.atan2(Math.sin(dl), Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl)) / R;
    return (b + 360) % 360;
  }
  const dirOf = (b) => L.q.dirs[Math.round(b / 45) % 8];
  let qb = 0, qOn = false, qShown = NaN, qAligned = false, qLast = 0, qWait = 0;
  function rose() {
    let g = `<circle class="ring" r="146"/>`;
    for (let a = 0; a < 360; a += 5) {
      const big = a % 30 === 0, r0 = big ? 131 : 139;
      g += `<line class="${big ? "tk big" : "tk"}" x1="0" y1="${-r0}" x2="0" y2="-146" transform="rotate(${a})"/>`;
    }
    L.q.card.forEach((c, i) => {
      g += `<text class="cd${i ? "" : " n"}" transform="rotate(${i * 90}) translate(0,-108)" text-anchor="middle" dominant-baseline="central">${c}</text>`;
    });
    g += `<line class="qline" x1="0" y1="0" x2="0" y2="-126" transform="rotate(${qb})"/>
      <g transform="rotate(${qb}) translate(0,-146)"><g id="qbKaaba"><circle class="kb" r="18"/>
      <rect class="cube" x="-9" y="-9" width="18" height="18" rx="2"/><rect class="band" x="-9" y="-4.5" width="18" height="3"/></g></g>`;
    $id("qbRose").innerHTML = g;
    upright(0);
  }
  // the Kaʿbah's little cube stays upright on the screen however the dial turns
  const upright = (h) => { const k = $id("qbKaaba"); if (k) k.setAttribute("transform", `rotate(${(h - qb).toFixed(1)})`); };
  function qiblaOn() {
    const S = state.settings || {}, lat = Number(S.lat) || 0, lng = Number(S.lng) || 0;
    qb = qiblaOf(lat, lng); qShown = NaN; qAligned = false; qLast = 0; qOn = true;
    rose();
    $id("qbRose").style.transform = "";
    $id("qbDeg").textContent = `${Math.round(qb)}°`;
    $id("qbFrom").textContent = `${L.q.from} · ${dirOf(qb)}`;
    const km = Math.round(kmBetween(lat, lng, KAABA[0], KAABA[1]) / 10) * 10;
    const meta = $id("qbMeta"); meta.innerHTML = "";
    meta.append(document.createTextNode([L.q.dist(km.toLocaleString(L.loc)), S.place].filter(Boolean).join(" · ") + " · "), mk("u", null, L.change));
    locCard($id("qbLoc"));
    qv.classList.remove("on", "none");
    let has = false;
    try { has = N.hasCompass(); } catch (_) {}
    if (!has) { qv.classList.add("none"); $id("qbTurn").textContent = ""; $id("qbHint").textContent = L.q.none(Math.round(qb), dirOf(qb)); return; }
    $id("qbTurn").textContent = ""; $id("qbHint").textContent = L.q.reading;
    try { N.compass(true, lat, lng); } catch (_) {}
    clearTimeout(qWait);
    // no heading yet: say so (with what the sensors report, to tell why), and start the compass again until one comes
    const again = (ms) => { qWait = setTimeout(() => {
      if (!qOn || qLast) return;
      let d = ""; try { d = N.compassDiag(); } catch (_) {}
      qv.classList.add("none");
      $id("qbHint").textContent = L.q.quiet(Math.round(qb), dirOf(qb)) + (d ? `\n(${d})` : "");
      $id("qbHint").style.whiteSpace = "pre-line";
      try { N.compass(false, 0, 0); N.compass(true, lat, lng); } catch (_) {}
      again(4000);
    }, ms); };
    again(4000);
  }
  function qiblaOff() { qOn = false; clearTimeout(qWait); try { N.compass(false, 0, 0); } catch (_) {} }
  $id("qbMeta").onclick = () => { tick(); tab("settings"); setTimeout(() => { const g = $id("btnGeo"); if (g) g.scrollIntoView({ block: "center" }); }, 250); };
  window.__azHeading = (h, calib, tilt) => {
    if (!qOn) return;
    window.__azHeadingLast = h;
    qLast = Date.now(); qv.classList.remove("none");
    // the dial turns the short way round, however many times it passes north
    qShown = isNaN(qShown) ? h : qShown + ((h - (qShown % 360) + 540) % 360) - 180;
    $id("qbRose").style.transform = `rotate(${(-qShown).toFixed(1)}deg)`;
    upright(qShown);
    const delta = ((qb - h + 540) % 360) - 180, ok = Math.abs(delta) <= 3;
    if (ok && !qAligned) { try { N.vibrate("[30,60,30]"); } catch (_) {} }
    qAligned = ok; qv.classList.toggle("on", ok);
    $id("qbTurn").textContent = ok ? L.q.facing : delta > 0 ? L.q.right(Math.round(delta)) : L.q.left(Math.round(-delta));
    $id("qbHint").textContent = tilt ? L.q.flat : calib < 2 ? L.q.calib : L.q.hint;
  };

  // ---------------------------------------------------------------- one place for both languages
  const PLACE = "azkar.app.place";
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  const placeOf = (s) => ({ place: s.place || "", lat: Number(s.lat), lng: Number(s.lng), fajr_angle: Number(s.fajr_angle), isha_angle: Number(s.isha_angle), asr_factor: Number(s.asr_factor) });
  const samePlace = (a, b) => a && b && Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4 && a.fajr_angle === b.fajr_angle && a.isha_angle === b.isha_angle && a.asr_factor === b.asr_factor;
  function remember() {
    if (state.settings && state.settings.located !== false) try { localStorage.setItem(PLACE, JSON.stringify({ ...placeOf(state.settings), t: Date.now() })); } catch (_) {}
    if (state.settings) try { N.placeSet(JSON.stringify(placeOf(state.settings))); } catch (_) {}     // the phone keeps it too (to follow the location)
  }
  // the phone moved the place (following the location, perhaps with the app closed): the page takes it, named in its
  // own language, and sets its own reminders and widgets from it
  let adopting = false;
  async function adoptNative() {
    if (adopting || !state.settings) return false;
    let p = null, on = false;
    try { const s = N.placeGet(); p = s ? JSON.parse(s) : null; on = JSON.parse(N.followStatus()).on; } catch (_) {}
    if (!p || !p.auto || !on) return false;
    const fix = { lat: Number(p.lat), lng: Number(p.lng), fajr_angle: Number(p.fajr_angle), isha_angle: Number(p.isha_angle), asr_factor: Number(p.asr_factor) };
    const same = samePlace(fix, placeOf(state.settings)), named = p.named && p.place ? String(p.place) : null;
    if (same && (!named || named === state.settings.place)) return false;
    adopting = true;
    try {
      const near = typeof nearestCity === "function" ? nearestCity(fix.lat, fix.lng) : null;
      const name = named || (near && near.d < 60 ? CITY_NAME(near.c) : L.q.myLoc);
      const res = await (await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ place: name, ...fix, located: true }) })).json();
      if (res && res.settings) {
        state.settings = res.settings; setPref("placeChecked", true); remember();
        window.azkarRemind && azkarRemind.sync(true);
        if (state.view === "home") renderHome(); else renderTimes();
        refresh(); pushWidgets(false); if (cur === "qibla") qiblaOn();
        if (!same) window.toast && toast(L.fo.moved(name), 4000);
        return true;
      }
    } catch (_) {} finally { adopting = false; }
    return false;
  }
  window.__azPlace = () => { adoptNative(); followRow(); };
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
    name = (await townName(shared.lat, shared.lng)) || name;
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) pushWidgets(false); else { refresh(); adoptNative(); } });
  setInterval(() => { if (!document.hidden) renderBar(); }, 30000);

  // ---------------------------------------------------------------- start, once the page has its state
  function start() {
    syncNav(); renderBar(); pushWidgets(false);
    adoptNative().then((moved) => moved || adoptPlace()).then(() => { renderBar(); pushWidgets(false); remember(); }).catch(() => {});
    const m = location.hash.match(/^#tab=(\w+)/);
    if (m) { history.replaceState(null, "", location.pathname + location.search); tab(m[1]); }
  }
  (function wait(n) { if (window.__azReady && state.date) start(); else if (n < 600) setTimeout(() => wait(n + 1), 50); })(0);
})();
