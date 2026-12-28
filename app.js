/* نور — قرآن + تفسير + تلاوات + أحاديث + استوديو فيديو
   كل النصوص من مصادرها (تنزيل / التفسير الميسّر / sunnah.com). لا يوجد نص مولّد آليًا. */

const AR = '٠١٢٣٤٥٦٧٨٩';
const toAr = n => String(n).replace(/\d/g, d => AR[+d]);
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

/* ---------------- data layer ---------------- */
const CACHE_NAME = 'noor-data-v1';
async function loadGz(path, label) {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('متصفحك قديم — حدّث كروم علشان البيانات تفتح');

  const decompress = async (buf) => {
    const text = await new Response(
      new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
    return JSON.parse(text);
  };

  // 1) جرّب الكاش المحلي
  let cache = null;
  try { cache = await caches.open(CACHE_NAME); } catch (e) { cache = null; }
  if (cache) {
    try {
      const hit = await cache.match(path);
      if (hit) {
        const buf = await hit.arrayBuffer();
        if (buf.byteLength > 1000) {
          try { return await decompress(buf); } catch (e) { await cache.delete(path); }
        } else { await cache.delete(path); }
      }
    } catch (e) { /* الكاش مش متاح — نكمل من الشبكة */ }
  }

  // 2) الشبكة (مع تجاهل كاش المتصفح لو الملف قديم/ناقص)
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await fetch(path, { cache: attempt === 0 ? 'default' : 'reload' });
    } catch (e) {
      continue;
    }
    if (!res || !res.ok) continue;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 1000) continue;
    try {
      const data = await decompress(buf);
      if (cache) cache.put(path, new Response(buf, { headers: { 'content-type': 'application/gzip' } })).catch(() => {});
      return data;
    } catch (e) {
      if (cache) await cache.delete(path).catch(() => {});
    }
  }
  throw new Error('تعذر تحميل ' + label + ' — اتأكد من الإنترنت واضغط «جرب تاني»');
}

/* ---------- Quran data: من API وقت الاستخدام (مفيش أي نص قرآني متشحون في الريبو) ---------- */
const QURAN_API = 'https://api.quran.com/api/v4';
const API_CACHE = 'noor-api-v1';

async function apiGet(url, label) {
  let res;
  try {
    const cache = await caches.open(API_CACHE);
    res = await cache.match(url);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      cache.put(url, res.clone()).catch(() => {});
    }
  } catch (e) {
    throw new Error('تعذر تحميل ' + label + ' من quran.com — اتأكد من الإنترنت');
  }
  return res.json();
}

let CHAPTERS = null;
const SURAH_TEXT = {};
const TAFSIR_TEXT = {};

async function getChapters() {
  if (CHAPTERS) return CHAPTERS;
  const d = await apiGet(QURAN_API + '/chapters?language=ar', 'فهرس السور');
  CHAPTERS = d.chapters.map(c => ({
    n: c.id, name: c.name_arabic, ayat: c.verses_count,
    type: c.revelation_place === 'makkah' ? 'مكية' : 'مدنية',
    basmala: !!c.bismillah_pre
  }));
  return CHAPTERS;
}

async function getSurahText(n) {
  if (SURAH_TEXT[n]) return SURAH_TEXT[n];
  const d = await apiGet(QURAN_API + '/quran/verses/uthmani?chapter_number=' + n, 'نص سورة ' + n);
  SURAH_TEXT[n] = d.verses.map(v => (v.text_uthmani || '').trim());
  return SURAH_TEXT[n];
}

function cleanText(x) {
  if (x === null || x === undefined) return '';
  let t = String(x);
  t = t.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ');
  t = t.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
       .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
       .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
       .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d));
  return t.replace(/\s+/g, ' ').trim();
}

async function getTafsirSurah(n) {
  if (TAFSIR_TEXT[n]) return TAFSIR_TEXT[n];
  const d = await apiGet(QURAN_API + '/tafsirs/16/by_chapter/' + n + '?per_page=300', 'تفسير سورة ' + n);
  const map = {};
  (d.tafsirs || []).forEach(t => { const a = +(t.verse_key || '').split(':')[1]; if (a) map[a] = cleanText(t.text); });
  TAFSIR_TEXT[n] = map;
  return map;
}

/* كل النص — للبحث بس، وبيتحمّل وقت الاستخدام مرة واحدة */
let ALL_TEXT = null;
async function getAllTexts(onProgress) {
  if (ALL_TEXT) return ALL_TEXT;
  const chs = await getChapters();
  const arr = new Array(114);
  let i = 0, done = 0;
  const worker = async () => {
    while (i < 114) {
      const k = ++i;
      arr[k - 1] = await getSurahText(k);
      done++;
      if (onProgress) onProgress(done / 114);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  const offsets = [];
  let off = 0;
  chs.forEach(c => { offsets.push(off); off += c.ayat; });
  ALL_TEXT = { surahs: chs, offsets, ayahs: [].concat(...arr) };
  return ALL_TEXT;
}

const BOOKS = [
  { key: 'bukhari',  name: 'صحيح البخاري',  short: 'البخاري',  count: 7580, note: 'الأحاديث صحيحة بمنهج الكتاب' },
  { key: 'muslim',   name: 'صحيح مسلم',     short: 'مسلم',     count: 7360, note: 'الأحاديث صحيحة بمنهج الكتاب' },
  { key: 'abudawud', name: 'سنن أبي داود',  short: 'أبو داود', count: 5272, note: 'بدرجة كل حديث عند العلماء' },
  { key: 'tirmidhi', name: 'جامع الترمذي',  short: 'الترمذي',  count: 3924, note: 'بدرجة كل حديث عند العلماء' },
  { key: 'nasai',    name: 'سنن النسائي',   short: 'النسائي',  count: 5679, note: 'بدرجة كل حديث عند العلماء' },
  { key: 'ibnmajah', name: 'سنن ابن ماجه',  short: 'ابن ماجه', count: 4338, note: 'بدرجة كل حديث عند العلماء' }
];
const bookMeta = k => BOOKS.find(b => b.key === k);

/* كاش الكتب + محمّل الأحاديث (كان ناقص — ده اللي كان بيخلي تاب الأحاديث فاضي) */
const bookCache = {};
async function getBook(key) {
  if (bookCache[key]) return bookCache[key];
  const meta = bookMeta(key) || BOOKS[0];
  const data = await loadGz('hadith-' + meta.key + '.json.gz', meta.name);
  if (!data || !Array.isArray(data.items) || !data.items.length)
    throw new Error('ملف ' + meta.name + ' مش فيه أحاديث');
  bookCache[key] = data;
  return data;
}

/* ---------------- text helpers ---------------- */
function normAr(s) {
  return (s || '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0653-\u0655]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671\u0672\u0673]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
const pad3 = n => String(n).padStart(3, '0');


/* ---------------- الاستماع للنص (TTS) ---------------- */
const TTS = {
  texts: {}, seq: 0, el: null, chunks: [], i: 0, timer: null, active: null,
  arVoice() {
    try {
      if (!window.speechSynthesis) return null;
      const vs = speechSynthesis.getVoices() || [];
      return vs.find(v => /^ar([-_]|$)/i.test(v.lang)) || null;
    } catch (e) { return null; }
  },
  stop() {
    clearTimeout(this.timer); this.timer = null;
    if (this.el) { try { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); } catch (e) {} this.el = null; }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    this.chunks = []; this.i = 0;
    if (this.active) { this.active.classList.remove('on'); this.active.textContent = this.active.dataset.label || '🔊 اسمع'; this.active = null; }
  },
  split(t, max) {
    const clean = String(t || '').replace(/\s+/g, ' ').trim();
    const parts = [];
    let cur = '';
    clean.split(/(?<=[.،؛:!؟])\s+/).forEach(sent => {
      if ((cur + ' ' + sent).trim().length <= max) { cur = (cur + ' ' + sent).trim(); return; }
      if (cur) { parts.push(cur); cur = ''; }
      let rest = sent;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(' ', max);
        if (cut < max * 0.6) cut = max;
        parts.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      cur = rest;
    });
    if (cur) parts.push(cur);
    return parts.filter(Boolean);
  },
  play(btn) {
    const text = this.texts[btn.dataset.tts];
    if (!text) return;
    const same = this.active === btn;
    this.stop();
    if (same) return;
    btn.dataset.label = btn.textContent;
    btn.textContent = '⏹ وقف';
    btn.classList.add('on');
    this.active = btn;
    const v = this.arVoice();
    if (v) {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = v; u.lang = v.lang; u.rate = 0.92;
      u.onend = () => this.stop();
      u.onerror = () => { try { speechSynthesis.cancel(); } catch (e) {} this.audioPath(text, btn); };
      speechSynthesis.speak(u);
      return;
    }
    this.audioPath(text, btn);
  },
  audioPath(text, btn) {
    this.chunks = this.split(text, 180);
    this.i = 0;
    if (!this.chunks.length) { this.stop(); return; }
    this.active = btn;
    btn.dataset.label = btn.dataset.label || btn.textContent;
    btn.textContent = '⏹ وقف';
    btn.classList.add('on');
    if (!this.el) this.el = new Audio();
    const el = this.el;
    el.onended = () => {
      this.i++;
      if (this.active !== btn) return;
      if (this.i >= this.chunks.length) { this.stop(); return; }
      this.timer = setTimeout(() => { if (this.active === btn) this.next(btn); }, 250);
    };
    el.onerror = () => { this.stop(); toast('الصوت مش راضي يشتغل — جرّب تاني'); };
    this.next(btn);
  },
  next(btn) {
    if (this.active !== btn) return;
    const q = this.chunks[this.i];
    if (!q) { this.stop(); return; }
    this.el.src = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ar&q=' + encodeURIComponent(q);
    this.el.play().catch(() => { this.stop(); toast('الصوت مش راضي يشتغل — جرّب تاني'); });
  }
};
TTS.speakText = function (text, btn) {
  const id = 'x' + (++this.seq);
  this.texts[id] = text;
  btn.dataset.tts = id;
  this.play(btn);
};
function ttsBtn() { return ''; }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tts]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  TTS.play(b);
}, true);

/* ---------------- routing ---------------- */
const VIEWS = ['home', 'mushaf', 'quran', 'surah', 'hadith', 'book', 'hadithitem', 'dua', 'studio', 'about', 'adhkar', 'qibla', 'more'];
function showView(name) {
  VIEWS.forEach(v => { const el = $('#view-' + v); if (el) el.classList.toggle('active', v === name); });
  const tab = { home: 'home', mushaf: 'mushaf', quran: 'quran', surah: 'quran', hadith: 'hadith', book: 'hadith', hadithitem: 'hadith', dua: 'dua', studio: 'studio', adhkar: 'more', qibla: 'more', more: 'more' }[name];
  $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  window.scrollTo({ top: 0 });
}
async function route() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, '')) || 'home';
  const [name, a, b] = raw.split('/');
  try {
    if (name === 'mushaf') { showView('mushaf'); initMushaf(a ? +a : 0); return; }
    if (name === 'surah') { showView('surah'); await renderSurah(+a, +b || 0); return; }
    if (name === 'book') { showView('book'); await renderBook(a); return; }
    if (name === 'hadithitem') { showView('hadithitem'); await renderHadithItem(a, +b); return; }
    if (name === 'quran') { showView('quran'); await renderQuranList(); return; }
    if (name === 'hadith') { showView('hadith'); renderBooks(); return; }
    if (name === 'dua') { showView('dua'); renderDuas(); return; }
    if (name === 'studio') { showView('studio'); initStudio(); return; }
    if (name === 'about') { showView('about'); return; }
    if (name === 'adhkar') { showView('adhkar'); renderAdhkar(); return; }
    if (name === 'qibla') { showView('qibla'); initQibla(); return; }
    if (name === 'more') { showView('more'); return; }
    showView('home'); renderHome();
  } catch (e) {
    toast(e.message || 'حصل خطأ');
    console.error(e);
  }
}
window.addEventListener('hashchange', route);

/* ---------------- home ---------------- */

/* ---------------- آية اليوم + التاريخ الهجري ---------------- */
const DAILY_LIST = [
  [2,255],[2,286],[3,139],[3,159],[3,173],[3,200],[4,86],[6,17],[7,180],[9,40],
  [9,51],[10,62],[11,88],[12,87],[13,28],[14,7],[16,97],[17,80],[18,10],[20,114],
  [21,87],[24,35],[25,74],[28,24],[29,69],[33,41],[39,53],[40,60],[49,13],[55,13],
  [57,4],[59,22],[64,11],[65,3],[66,8],[67,2],[93,5],[94,5],[103,3],[112,1]
];
function hijriToday() {
  try { return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); }
  catch (e) { return ''; }
}
function hijriParts() {
  try {
    const p = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long' }).formatToParts(new Date());
    const g = t => (p.find(x => x.type === t) || {}).value || '';
    return { day: g('day'), month: g('month') };
  } catch (e) { return { day: '', month: '' }; }
}
function drawCrescent(ctx, cx, cy, r, color, bg) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * 0.58, cy - r * 0.10, r * 0.87, 0, Math.PI * 2); ctx.fillStyle = bg || '#ffffff'; ctx.fill();
  ctx.restore();
}
function gregToday() {
  try { return new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); }
  catch (e) { return ''; }
}
function dayIndex() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / 86400000);
}
let DAILY = null;

/* ---------------- مواقيت الصلاة ---------------- */
const PRAYER_CITIES = [
  // محافظات مصر — الهيئة المصرية العامة للمساحة (method 5)
  { id:'cairo', name:'القاهرة', lat:30.0444, lon:31.2357, method:5, g:'eg' },
  { id:'giza', name:'الجيزة', lat:30.0131, lon:31.2089, method:5, g:'eg' },
  { id:'alex', name:'الإسكندرية', lat:31.2001, lon:29.9187, method:5, g:'eg' },
  { id:'qalyubia', name:'القليوبية', lat:30.4667, lon:31.1833, method:5, g:'eg' },
  { id:'sharqia', name:'الشرقية', lat:30.5877, lon:31.5020, method:5, g:'eg' },
  { id:'daqahlia', name:'الدقهلية', lat:31.0409, lon:31.3785, method:5, g:'eg' },
  { id:'gharbia', name:'الغربية', lat:30.7865, lon:31.0004, method:5, g:'eg' },
  { id:'menoufia', name:'المنوفية', lat:30.5543, lon:31.0100, method:5, g:'eg' },
  { id:'kafrelsheikh', name:'كفر الشيخ', lat:31.1107, lon:30.9388, method:5, g:'eg' },
  { id:'beheira', name:'البحيرة', lat:31.0341, lon:30.4682, method:5, g:'eg' },
  { id:'damietta', name:'دمياط', lat:31.4165, lon:31.8133, method:5, g:'eg' },
  { id:'portsaid', name:'بورسعيد', lat:31.2653, lon:32.3019, method:5, g:'eg' },
  { id:'ismailia', name:'الإسماعيلية', lat:30.6043, lon:32.2715, method:5, g:'eg' },
  { id:'suez', name:'السويس', lat:29.9668, lon:32.5498, method:5, g:'eg' },
  { id:'nsinai', name:'شمال سيناء', lat:31.1316, lon:33.7984, method:5, g:'eg' },
  { id:'ssinai', name:'جنوب سيناء', lat:28.2410, lon:33.6222, method:5, g:'eg' },
  { id:'benisuef', name:'بني سويف', lat:29.0661, lon:31.0994, method:5, g:'eg' },
  { id:'fayoum', name:'الفيوم', lat:29.3084, lon:30.8428, method:5, g:'eg' },
  { id:'minya', name:'المنيا', lat:28.1099, lon:30.7503, method:5, g:'eg' },
  { id:'asyut', name:'أسيوط', lat:27.1809, lon:31.1837, method:5, g:'eg' },
  { id:'sohag', name:'سوهاج', lat:26.5591, lon:31.6957, method:5, g:'eg' },
  { id:'qena', name:'قنا', lat:26.1551, lon:32.7160, method:5, g:'eg' },
  { id:'luxor', name:'الأقصر', lat:25.6872, lon:32.6396, method:5, g:'eg' },
  { id:'aswan', name:'أسوان', lat:24.0889, lon:32.8998, method:5, g:'eg' },
  { id:'redsea', name:'البحر الأحمر', lat:27.2579, lon:33.8116, method:5, g:'eg' },
  { id:'newvalley', name:'الوادي الجديد', lat:25.4514, lon:30.5464, method:5, g:'eg' },
  { id:'matrouh', name:'مطروح', lat:31.3543, lon:27.2373, method:5, g:'eg' },
  // السعودية — أم القرى (method 4)
  { id:'makkah', name:'مكة المكرمة', lat:21.4225, lon:39.8262, method:4, g:'sa' },
  { id:'madinah', name:'المدينة المنورة', lat:24.4672, lon:39.6111, method:4, g:'sa' },
  { id:'riyadh', name:'الرياض', lat:24.7136, lon:46.6753, method:4, g:'sa' },
  { id:'jeddah', name:'جدة', lat:21.4858, lon:39.1925, method:4, g:'sa' }
];
const PRAYER_KEYS = [['Fajr','الفجر'],['Sunrise','الشروق'],['Dhuhr','الظهر'],['Asr','العصر'],['Maghrib','المغرب'],['Isha','العشاء']];
let PRAYER = null, prayerTimer = null;
function arNum(n) { return String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[+d]); }
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function toArTime(v) {
  if (!v || v.indexOf(':') < 0) return '—';
  const pr = v.split(':'); let h = +pr[0]; const m = +pr[1];
  const ap = h < 12 ? 'ص' : 'م';
  let h12 = h % 12; if (h12 === 0) h12 = 12;
  // أرقام لاتينية عشان ٥ ما تتقريش صفر
  return pad2(h12) + ':' + pad2(m) + ' ' + ap;
}
function prayerCity() {
  let id = 'cairo';
  try { id = localStorage.getItem('noor-city') || 'cairo'; } catch (e) {}
  return PRAYER_CITIES.find(c => c.id === id) || PRAYER_CITIES[0];
}
function dstr(d) { return pad2(d.getDate()) + '-' + pad2(d.getMonth() + 1) + '-' + d.getFullYear(); }
function nextPrayer() {
  if (!PRAYER) return null;
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  for (const [k, name] of PRAYER_KEYS) {
    const v = PRAYER.t[k]; if (!v) continue;
    const p = v.split(':'); const t = (+p[0]) * 60 + (+p[1]);
    if (t > mins) return { k, name, t, v };
  }
  const v = PRAYER.t.Fajr || '05:00';
  const p = v.split(':');
  return { k: 'Fajr', name: 'الفجر', t: (+p[0]) * 60 + (+p[1]) + 1440, v, tomorrow: true };
}
function renderPrayer() {
  const grid = $('#prayer-grid');
  if (!grid || !PRAYER) return;
  const np = nextPrayer();
  grid.innerHTML = PRAYER_KEYS.map(([k, name]) => {
    const v = PRAYER.t[k] || '';
    const on = (np && np.k === k) ? ' on' : '';
    return '<div class="pr' + on + '"><b>' + name + '</b><span>' + toArTime(v) + '</span></div>';
  }).join('');
  const nextEl = $('#prayer-next');
  if (nextEl && np) {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    let left = np.t - mins; if (left < 0) left += 1440;
    const hh = Math.floor(left / 60), mm = Math.floor(left % 60), ss = Math.floor((left * 60) % 60);
    nextEl.textContent = 'الصلاة الجاية: ' + np.name + (np.tomorrow ? ' (بكرة)' : '') +
      ' — باقي ' + pad2(hh) + ':' + pad2(mm) + ':' + pad2(ss);
  }
}
async function loadPrayer() {
  const c = prayerCity();
  const sel = $('#prayer-city');
  if (sel && !sel.options.length) {
    const grp = (label, g) => '<optgroup label="' + label + '">' +
      PRAYER_CITIES.filter(x => x.g === g).map(x => '<option value="' + x.id + '">' + x.name + '</option>').join('') + '</optgroup>';
    sel.innerHTML = grp('مصر', 'eg') + grp('السعودية', 'sa');
    sel.value = c.id;
    sel.onchange = async () => {
      try { localStorage.setItem('noor-city', sel.value); } catch (e) {}
      PRAYER = null;
      await loadPrayer();
    };
  } else if (sel) sel.value = c.id;
  const today = dstr(new Date());
  const key = 'noor-prayer-' + c.id + '-' + today;
  let data = null;
  try { data = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
  if (!data) {
    try {
      const u = 'https://api.aladhan.com/v1/timings/' + today + '?latitude=' + c.lat + '&longitude=' + c.lon + '&method=' + c.method;
      const r = await fetch(u, { cache: 'no-store' });
      const j = await r.json();
      const t = j && j.data && j.data.timings;
      if (t) {
        data = {};
        PRAYER_KEYS.forEach(([k]) => { data[k] = String(t[k] || '').split(' ')[0]; });
        try { localStorage.setItem(key, JSON.stringify(data)); } catch (e) {}
      }
    } catch (e) {}
  }
  const noteEl = $('#prayer-note');
  if (!data) {
    const grid = $('#prayer-grid'); if (grid) grid.innerHTML = '';
    const nextEl = $('#prayer-next');
    if (nextEl) nextEl.textContent = 'مواقيت الصلاة مش متاحة دلوقتي — اتأكد من الإنترنت وجرب تاني';
    return;
  }
  PRAYER = { city: c, t: data };
  if (noteEl) { noteEl.hidden = true; }
  renderPrayer();
  if (prayerTimer) clearInterval(prayerTimer);
  prayerTimer = setInterval(renderPrayer, 1000);
}

async function renderDaily() {
  const hl = $('#hijri-line');
  if (hl) {
    const hj = hijriToday(), gr = gregToday();
    hl.textContent = hj ? (gr + ' • ' + hj) : gr;
    const db = $('#date-big'), ds = $('#date-sub');
    if (hl) hl.style.display = 'none';
    if (db) db.textContent = hj || gr || '';
    if (ds) ds.textContent = hj ? gr : '';
  }
  loadPrayer().catch(() => {});
  const idx = dayIndex() % DAILY_LIST.length;
  const s = DAILY_LIST[idx][0], a = DAILY_LIST[idx][1];
  try {
    const chs = await getChapters();
    const sura = chs[s - 1];
    const texts = await getSurahText(s);
    const tafMap = await getTafsirSurah(s).catch(() => ({}));
    DAILY = { s, a, name: sura.name, text: cleanText(texts[a - 1]), taf: cleanText(tafMap[a] || ''), all: texts };
    $('#daily-text').textContent = DAILY.text;
    $('#daily-taf').textContent = DAILY.taf || 'التفسير مش متاح دلوقتي — افتح السورة تشوفه.';
    $('#daily-ref').textContent = 'سورة ' + sura.name + ' — الآية ' + toAr(a);
    const dn = $('#daily-num'); if (dn) dn.textContent = toAr(a);
    $('#daily-date').textContent = gregToday();
  } catch (e) {
    $('#daily-text').textContent = 'تعذر تحميل آية اليوم — اتأكد من الإنترنت';
  }
}
let IMG_STYLE = 'clean';
let IMG_AYAHS = 1;
let IMG_BG = 'grad';
let IMG_SIZE = 'square';
const IMG_SIZES = { square: [1080,1080], portrait: [1080,1350], story: [1080,1920] };
function ayahNum(a) { return ' (' + toAr(a) + ') '; }
function joinAyahs(items) {
  const arr = items.filter(x => x && x.text);
  if (arr.length <= 1) return arr.map(x => cleanText(x.text)).join(' ');
  return arr.map(x => cleanText(x.text) + ayahNum(x.a)).join(' ').trim();
}
function cardAyahs() {
  if (!DAILY) return { text: '', from: 0, to: 0 };
  const all = DAILY.all || [];
  const want = Math.max(1, IMG_AYAHS);
  let start = DAILY.a;
  // لو الآية قريبة من آخر السورة، نرجّع البداية لورا عشان العدد المطلوب يدخل
  if (want <= all.length && start + want - 1 > all.length) start = all.length - want + 1;
  const n = Math.max(1, Math.min(want, all.length - start + 1));
  const parts = [];
  for (let i = 0; i < n; i++) parts.push({ a: start + i, text: all[start - 1 + i] || '' });
  return { text: joinAyahs(parts), from: start, to: start + n - 1 };
}
function cardRef() {
  if (!DAILY) return '';
  const ca = cardAyahs();
  const from = ca.from || DAILY.a, to = ca.to || DAILY.a;
  if (to > from) return 'سورة ' + DAILY.name + ' — الآيات ' + toAr(from) + '–' + toAr(to);
  return 'سورة ' + DAILY.name + ' — الآية ' + toAr(from);
}

async function drawCleanCard(cv) {
  const W = cv.width, H = cv.height;
  const ctx = cv.getContext('2d');
  try { await document.fonts.load('700 100px Amiri'); await document.fonts.load('400 100px Amiri'); } catch (e) {}
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const unit = W / 1080;
  const padX = W * 0.135;
  const maxW = W - padX * 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  // هلال + التاريخ الهجري
  const hp = hijriParts();
  const headText = (hp.day && hp.month) ? (hp.day + ' | ' + hp.month) : '';
  const hSize = Math.round(60 * unit);
  const hY = H * 0.135;
  const cresR = Math.round(25 * unit);
  const gap = Math.round(22 * unit);
  if (headText) {
    ctx.font = '700 ' + hSize + 'px Amiri, serif';
    const tw = ctx.measureText(headText).width;
    const totalW = tw + cresR * 2 + gap;
    const left = W / 2 - totalW / 2;
    const right = W / 2 + totalW / 2;
    ctx.fillStyle = '#111111';
    ctx.fillText(headText, left + tw / 2, hY);
    drawCrescent(ctx, right - cresR, hY - hSize * 0.05, cresR, accentHex(), '#ffffff');
  }
  // الآية + التفسير + سطر المرجع
  const top = H * 0.225;
  const refY = H * 0.9;
  const tafBottom = refY - H * 0.055;
  const avail = tafBottom - top;
  const src = cardAyahs().text || DAILY.text;
  const taf = cleanText(DAILY.taf || '');
  const refTxt = cardRef();
  const GAP_TAF = H * 0.05;
  let best = null;
  for (let size = Math.round(124 * unit); size >= Math.round(14 * unit); size -= Math.max(1, Math.round(2 * unit))) {
    ctx.font = '700 ' + size + 'px Amiri, serif';
    const lines = ayLayout(ctx, src, maxW, size, '700', 'Amiri, serif').lines.filter(l => l.some(t => /[\u0621-\u064A]/.test(t.s)));
    const lh = size * 1.85;
    const ah = lines.length * lh;
    const room = avail - ah - GAP_TAF;
    if (taf && room < 34 * unit) continue;
    let tsize = 0, tlines = [];
    if (taf) {
      for (tsize = Math.round(42 * unit); tsize >= Math.round(15 * unit); tsize -= Math.max(1, Math.round(2 * unit))) {
        ctx.font = '400 ' + tsize + 'px Amiri, serif';
        tlines = wrapLines(ctx, taf, maxW * 0.95).filter(l => /[\u0621-\u064A]/.test(l));
        if (tlines.length * tsize * 1.62 <= room) break;
      }
      const need = tlines.length * tsize * 1.62;
      if (need > room) {
        const mx = Math.max(1, Math.floor(room / (tsize * 1.62)));
        if (tlines.length > mx) {
          tlines = tlines.slice(0, mx);
          tlines[mx - 1] = tlines[mx - 1].replace(/\s+\S*$/, '') + '…';
        }
      }
    }
    best = { size, lines, lh, ah, tsize, tlines };
    if (!taf || (tlines.length * tsize * 1.62 <= room && tsize >= Math.round(26 * unit))) break;
  }
  if (!best) best = { size: Math.round(40 * unit), lines: [], lh: 0, ah: 0, tsize: 0, tlines: [] };
  const tafH = best.tlines.length ? best.tlines.length * best.tsize * 1.62 : 0;
  const blockH = best.ah + (tafH ? GAP_TAF + tafH : 0);
  const y0 = top + Math.max(0, (avail - blockH) / 2);
  ctx.fillStyle = '#0d0d0d';
  ctx.font = '700 ' + best.size + 'px Amiri, serif';
  best.lines.forEach((ln, i) => ayDrawLine(ctx, ln, W / 2, y0 + best.lh * (i + 0.5), best.size, accentHex(), '#0d0d0d', '700', 'Amiri, serif'));
  if (best.tlines.length) {
    const ty = y0 + best.ah + GAP_TAF;
    ctx.strokeStyle = accentRgb('.55');
    ctx.lineWidth = Math.max(2, Math.round(3 * unit));
    ctx.beginPath();
    ctx.moveTo(W / 2 - W * 0.085, ty - GAP_TAF * 0.45);
    ctx.lineTo(W / 2 + W * 0.085, ty - GAP_TAF * 0.45);
    ctx.stroke();
    ctx.fillStyle = '#3a3a3a';
    ctx.font = '400 ' + best.tsize + 'px Amiri, serif';
    best.tlines.forEach((ln, i) => ctx.fillText(ln, W / 2, ty + best.tsize * 1.62 * (i + 0.5)));
  }
  ctx.fillStyle = accentHex();
  ctx.font = '700 ' + Math.round(40 * unit) + 'px Amiri, serif';
  ctx.fillText(refTxt, W / 2, refY);
  ctx.fillStyle = '#8a8a8a';
  ctx.font = Math.round(23 * unit) + 'px CairoUI, sans-serif';
  ctx.fillText('النص من quran.com • التفسير الميسّر', W / 2, H * 0.958);
}

async function drawDailyImage(cv, bgId) {
  if (IMG_STYLE === 'clean') return drawCleanCard(cv);
  if (IMG_STYLE === 'frame') bgId = 'grad';
  const W = cv.width, H = cv.height;
  const ctx = cv.getContext('2d');
  try { await document.fonts.load('700 100px Amiri'); await document.fonts.load('400 100px Amiri'); } catch (e) {}
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  let photo = null;
  if (bgId && bgId !== 'grad' && bgId !== 'none') photo = await loadPhoto(bgId);
  if (photo && photo.naturalWidth) {
    const sc = Math.max(W / photo.naturalWidth, H / photo.naturalHeight);
    const dw = photo.naturalWidth * sc, dh = photo.naturalHeight * sc;
    ctx.drawImage(photo, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const og = ctx.createLinearGradient(0, 0, 0, H);
    og.addColorStop(0, 'rgba(2,8,6,.50)');
    og.addColorStop(.5, 'rgba(2,8,6,.58)');
    og.addColorStop(1, 'rgba(2,8,6,.66)');
    ctx.fillStyle = og; ctx.fillRect(0, 0, W, H);
  } else if (bgId === 'none') {
    ctx.fillStyle = '#08120e'; ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#05130e'); g.addColorStop(1, '#14402f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, W * 0.9);
    rg.addColorStop(0, 'rgba(47,143,107,.28)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  }
  const inset = W * 0.045;
  ctx.strokeStyle = accentRgb('.55'); ctx.lineWidth = Math.max(2, W * 0.0028);
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, W * 0.026); ctx.stroke(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  const maxW = W - inset * 2 - W * 0.075;
  const headerY = H * 0.078;
  const creditY = H - H * 0.053;
  const contentTop = H * 0.125;
  const contentBottom = creditY - H * 0.04;
  const wrap = (txt, size, weight) => {
    ctx.font = weight + ' ' + size + 'px Amiri, serif';
    return wrapLines(ctx, txt, maxW).filter(l => /[\u0621-\u064A]/.test(l));
  };
  const wrapAy = (txt, size, weight) => {
    ctx.font = weight + ' ' + size + 'px Amiri, serif';
    return ayLayout(ctx, txt, maxW, size, weight, 'Amiri, serif').lines.filter(l => l.some(t => /[\u0621-\u064A]/.test(t.s)));
  };
  const unit = W / 1080;
  const TAF_MIN = H * 0.16;
  const REF_GAP = H * 0.07;
  const ca = cardAyahs();
  const artText = ca.text || DAILY.text;
  let asize = Math.round(104 * unit), alines = [];
  for (; asize >= Math.round(12 * unit); asize -= Math.max(1, Math.round(2 * unit))) {
    alines = wrapAy(artText, asize, 700);
    const h = alines.length * asize * 1.62;
    if (contentTop + h + REF_GAP + TAF_MIN <= contentBottom) break;
  }
  const alh = asize * 1.62;
  const ah = alines.length * alh;
  const refY = contentTop + ah + REF_GAP * 0.52;
  const tafTop = contentTop + ah + REF_GAP + H * 0.012;
  const tafAvail = contentBottom - tafTop;
  let tsize = Math.round(40 * unit), tlines = [];
  if (DAILY.taf && tafAvail > 40 * unit) {
    for (; tsize >= Math.round(13 * unit); tsize -= Math.max(1, Math.round(2 * unit))) {
      tlines = wrap(DAILY.taf, tsize, 400);
      if (tlines.length * tsize * 1.55 <= tafAvail) break;
    }
    const maxLines = Math.max(1, Math.floor(tafAvail / (tsize * 1.55)));
    if (tlines.length > maxLines) {
      tlines = tlines.slice(0, maxLines);
      tlines[maxLines - 1] = tlines[maxLines - 1].replace(/\s+\S*$/, '') + '…';
    }
  }
  // سكريم متدرّج خلف بلوك النص — الأولوية للقراءة
  const scrimTop = H * 0.032;
  const scrimBottom = (tlines.length ? (tafTop + tlines.length * tsize * 1.55) : (refY + asize * 0.6)) + H * 0.03;
  const scrimX = inset * 0.55;
  const sg = ctx.createLinearGradient(0, scrimTop, 0, scrimBottom);
  sg.addColorStop(0, 'rgba(2,7,5,.40)');
  sg.addColorStop(.30, 'rgba(2,7,5,.66)');
  sg.addColorStop(.78, 'rgba(2,7,5,.70)');
  sg.addColorStop(1, 'rgba(2,7,5,.44)');
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 55 * unit;
  ctx.fillStyle = sg;
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(scrimX, scrimTop, W - scrimX * 2, scrimBottom - scrimTop, W * 0.03); ctx.fill(); }
  else ctx.fillRect(scrimX, scrimTop, W - scrimX * 2, scrimBottom - scrimTop);
  ctx.restore();

  ctx.fillStyle = accentRgb('.95');
  ctx.font = '700 ' + Math.round(34 * unit) + 'px Amiri, serif';
  ctx.fillText('نور • آية اليوم', W / 2, headerY);
  ctx.fillStyle = '#f8f4e7';
  ctx.font = '700 ' + asize + 'px Amiri, serif';
  ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 14 * unit;
  alines.forEach((ln, i) => ayDrawLine(ctx, ln, W / 2, contentTop + alh * (i + 0.5), asize, accentRgb('.95'), '#f8f4e7', '700', 'Amiri, serif'));
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
  ctx.fillStyle = accentRgb('.95');
  ctx.font = '700 ' + Math.round(34 * unit) + 'px Amiri, serif';
  ctx.fillText(cardRef(), W / 2, refY);
  if (tlines.length) {
    ctx.fillStyle = 'rgba(240,236,224,.94)';
    ctx.font = '400 ' + tsize + 'px Amiri, serif';
    tlines.forEach((ln, i) => ctx.fillText(ln, W / 2, tafTop + tsize * 1.55 * (i + 0.5)));
  }
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.font = Math.round(24 * unit) + 'px CairoUI, sans-serif';
  ctx.fillText('النص من quran.com • التفسير الميسّر', W / 2, creditY);
}

function imgBgList() {
  return [{ id: 'grad', name: 'أخضر متدرج' }, { id: 'none', name: 'بدون' }]
    .concat(PHOTO_DEFS.map(p => ({ id: p.id, name: p.name, thumb: p.thumb })));
}

function renderImgSwatches() {
  const box = $('#img-bgs');
  if (!box) return;
  box.innerHTML = imgBgList().map(b => {
    const on = IMG_BG === b.id ? ' on' : '';
    if (b.thumb) return '<button class="sw ph' + on + '" data-imgbg="' + b.id + '" title="' + b.name + '"><img src="' + b.thumb + '" alt="' + b.name + '"><i>' + b.name + '</i></button>';
    if (b.id === 'none') return '<button class="sw none' + on + '" data-imgbg="none" title="بدون">⊘<i>بدون</i></button>';
    return '<button class="sw' + on + '" data-imgbg="grad" title="' + b.name + '" style="background:linear-gradient(135deg,#05130e,#14402f)"><i>أخضر</i></button>';
  }).join('');
  box.onclick = async (e) => {
    const b = e.target.closest('[data-imgbg]'); if (!b) return;
    IMG_BG = b.dataset.imgbg;
    renderImgSwatches();
    if (DAILY) await drawPreview();
  };
}

function renderImgStyles() {
  const box = $('#img-styles');
  if (!box) return;
  IMG_STYLE = 'clean';
  const opts = [['clean', 'أبيض نضيف']];
  box.innerHTML = opts.map(o => '<button class="seg-btn' + (IMG_STYLE === o[0] ? ' active' : '') + '" data-imgstyle="' + o[0] + '">' + o[1] + '</button>').join('');
  box.onclick = async (e) => {
    const b = e.target.closest('[data-imgstyle]'); if (!b) return;
    IMG_STYLE = b.dataset.imgstyle;
    if (IMG_STYLE === 'frame') IMG_BG = 'grad';
    renderImgStyles();
    const wrap = $('#img-bg-wrap'); if (wrap) wrap.hidden = IMG_STYLE !== 'art';
    if (DAILY) await drawPreview();
  };
}

function maxAyahs() {
  const all = (DAILY && DAILY.all) || [];
  return Math.max(1, all.length - (DAILY ? DAILY.a : 1) + 1);
}
function renderImgAyahs() {
  const inp = $('#img-ayahcount');
  if (!inp) return;
  inp.max = maxAyahs();
  inp.value = IMG_AYAHS;
  inp.oninput = async () => {
    let v = parseInt(inp.value, 10);
    if (!isFinite(v) || v < 1) v = 1;
    const mx = maxAyahs();
    if (v > mx) { v = mx; inp.value = mx; }
    IMG_AYAHS = v;
    if (DAILY) await drawPreview();
  };
}

async function openImgSheet() {
  IMG_STYLE = 'clean';
  const sBox = $('#img-styles'), sLab = sBox && sBox.previousElementSibling;
  if (sBox) sBox.hidden = true;
  if (sLab && sLab.tagName === 'P') sLab.hidden = true;
  if (!DAILY) { toast('لسه بيحمّل'); return; }
  IMG_AYAHS = 1;
  $('#img-sheet').hidden = false;
  renderImgStyles();
  renderImgAyahs();
  const wrap = $('#img-bg-wrap'); if (wrap) wrap.hidden = IMG_STYLE !== 'art';
  renderImgSwatches();
  renderImgSizes();
  renderImgAyahs();
  await drawPreview();
}
function renderImgSizes() {
  const box = $('#img-sizes');
  if (!box) return;
  const opts = [['square', 'مربع ١٠٨٠×١٠٨٠'], ['portrait', 'طولي ١٠٨٠×١٣٥٠'], ['story', 'ستوري ١٠٨٠×١٩٢٠']];
  box.innerHTML = opts.map(o => '<button class="seg-btn' + (IMG_SIZE === o[0] ? ' active' : '') + '" data-imgsize="' + o[0] + '">' + o[1] + '</button>').join('');
  box.onclick = async (e) => {
    const b = e.target.closest('[data-imgsize]'); if (!b) return;
    IMG_SIZE = b.dataset.imgsize;
    renderImgSizes();
    await drawPreview();
  };
}
async function drawPreview() {
  const pv = $('#img-preview');
  if (!pv) return;
  const sz = IMG_SIZES[IMG_SIZE] || IMG_SIZES.portrait;
  pv.width = 540; pv.height = Math.round(540 * sz[1] / sz[0]);
  await drawDailyImage(pv, IMG_BG);
}

async function dailyBlob() {
  const cv = document.createElement('canvas');
  const sz = IMG_SIZES[IMG_SIZE] || IMG_SIZES.portrait;
  cv.width = sz[0]; cv.height = sz[1];
  await drawDailyImage(cv, IMG_BG);
  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  return { blob, name: 'آية-اليوم-' + DAILY.s + '-' + DAILY.a + '.png' };
}

async function downloadDaily() {
  if (!DAILY) return;
  const { blob, name } = await dailyBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  const note = $('#img-note');
  if (note) { note.hidden = false; note.textContent = 'اتحفظت في التنزيلات باسم ' + name; }
  toast('الصورة نزلت');
}

async function shareDaily() {
  if (!DAILY) return;
  const { blob, name } = await dailyBlob();
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'آية اليوم' }); return; } catch (e) {}
  }
  await downloadDaily();
}

async function renderHome() {
  const chs = await getChapters();
  const pick = async () => {
    const c = chs[Math.floor(Math.random() * chs.length)];
    const texts = await getSurahText(c.n);
    const a = 1 + Math.floor(Math.random() * texts.length);
    return { s: c.n, name: c.name, a, t: texts[a - 1] };
  };
  const show = async (x) => {
    try {
      const v = await x;
      $('#random-ayah').textContent = v.t;
      $('#random-ref').innerHTML = 'سورة ' + esc(v.name) + ' — الآية ' + toAr(v.a) +
        ' • <a href="#surah/' + v.s + '/' + v.a + '" style="color:var(--gold)">افتح السورة</a>';
    } catch (e) { toast(e.message); }
  };
  if ($('#random-ayah')) {
    show(pick());
    $('#btn-random').onclick = () => show(pick());
  }
  renderDaily();
  const di = $('#daily-img'); if (di) di.onclick = openImgSheet;
  const ic = $('#img-close'); if (ic) ic.onclick = () => { $('#img-sheet').hidden = true; };
  const idl = $('#img-dl'); if (idl) idl.onclick = downloadDaily;
  const ish = $('#img-share'); if (ish) ish.onclick = shareDaily;
  const ds = $('#daily-sound');
  if (ds) ds.onclick = () => {
    if (!DAILY) return;
    if (Player.state === 'playing') { Player.stop(); ds.classList.remove('on'); return; }
    Player.play(DAILY.s, DAILY.a, 0, DAILY.a);
    ds.classList.add('on');
  };
  const dop = $('#daily-open');
  if (dop) dop.onclick = () => { if (DAILY) location.hash = '#surah/' + DAILY.s + '/' + DAILY.a; };
}

/* ---------------- quran ---------------- */
async function renderQuranList() {
  const chs = await getChapters();
  const input = $('#quran-search');
  const list = $('#surah-list');
  const results = $('#ayah-results');
  const drawList = (filter = '') => {
    const f = normAr(filter);
    const rows = chs.filter(s => !f || normAr(s.name).includes(f) || String(s.n) === filter.trim());
    list.innerHTML = rows.map(s =>
      '<a class="item" href="#surah/' + s.n + '">' +
        '<span class="num">' + toAr(s.n) + '</span>' +
        '<span class="grow"><span class="ttl">سورة ' + esc(s.name) + '</span>' +
        '<span class="sub">' + s.type + ' • ' + toAr(s.ayat) + ' آية</span></span>' +
        '<span class="chev">›</span></a>').join('') || '<div class="note">مفيش سورة بالاسم ده</div>';
  };
  drawList(input.value);
  input.oninput = () => { drawList(input.value); results.innerHTML = ''; };
  const doSearch = async () => {
    const term = normAr(input.value);
    if (term.length < 3) { toast('اكتب ٣ حروف على الأقل للبحث في الآيات'); return; }
    results.innerHTML = '<div class="note">بنزّل النص كامل أول مرة (مرة واحدة بس)…</div>';
    const q = await getAllTexts(p => { results.innerHTML = '<div class="note">بنزّل النص كامل… ' + Math.round(p * 100) + '%</div>'; });
    const hits = [];
    for (let i = 0; i < q.ayahs.length; i++) {
      if (normAr(q.ayahs[i]).includes(term)) {
        let s = 0; while (s < 113 && q.offsets[s + 1] <= i) s++;
        hits.push({ s: s + 1, a: i - q.offsets[s] + 1, t: q.ayahs[i] });
        if (hits.length >= 200) break;
      }
    }
    results.scrollIntoView({ block: 'start' });
    results.innerHTML = '<div class="panel-head" style="margin:14px 0 6px"><b>نتايج البحث في الآيات (' +
      toAr(hits.length) + (hits.length >= 200 ? '+' : '') + ')</b></div>' +
      (hits.length ? hits.map(h =>
        '<a class="item" href="#surah/' + h.s + '/' + h.a + '">' +
          '<span class="grow"><span class="ttl" style="font-family:Amiri,serif;font-size:1.1rem;line-height:1.9">' + esc(h.t) + '</span>' +
          '<span class="sub">سورة ' + esc(q.surahs[h.s - 1].name) + ' — الآية ' + toAr(h.a) + '</span></span></a>').join('')
        : '<div class="note">مفيش نتيجة</div>');
  };
  $('#btn-qsearch').onclick = doSearch;
  input.onkeydown = e => { if (e.key === 'Enter') doSearch(); };
}

const ayahAudio = (s, a, rec) => {
  const r = reciterById(rec);
  return r.mq ? (r.dir + pad3(s) + '.mp3') : (r.dir + pad3(s) + pad3(a) + '.mp3');
};

async function downloadAudio(url, filename) {
  toast('بينزل الملف…');
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error();
    const b = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    toast('اتحمّلت في التنزيلات: ' + filename, 3200);
  } catch { toast('تعذر التحميل'); }
}

async function renderSurah(n, focus) {
  const chs = await getChapters();
  const s = chs[n - 1];
  if (!s) { location.hash = '#quran'; return; }
  const texts = await getSurahText(n);
  $('#surah-title').textContent = 'سورة ' + s.name;
  $('#surah-sub').textContent = s.type + ' • ' + toAr(s.ayat) + ' آية • ترتيبها ' + toAr(n);
  const box = $('#ayah-list');
  box.innerHTML = Array.from({ length: s.ayat }, (_, i) => {
    const a = i + 1;
    const raw = texts[i];
    const body = raw;
    return '<div class="ayah" id="ayah-' + a + '" data-a="' + a + '">' +
      '<div class="txt">' + esc(body) + '</div>' +
      '<div class="bar">' +
        '<span class="n">' + toAr(a) + '</span>' +
        '<button class="chip" data-play="' + a + '">🔊 ترتيل</button>' +
        '<button class="chip" data-taf="' + a + '">التفسير</button>' +
        '<button class="chip" data-dl="' + a + '">تحميل</button>' +
        '<button class="chip" data-vid="' + a + '">فيديو</button>' +
      '</div>' +
      '<div class="taf" id="taf-' + a + '"></div></div>';
  }).join('');

  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const card = b.closest('.ayah'); const a = +card.dataset.a;
    if (b.dataset.play) Player.play(n, a);
    if (b.dataset.dl) downloadAudio(ayahAudio(n, a), 'تلاوة-' + s.name + '-' + a + '.mp3');
    if (b.dataset.vid) {
      studio.kind = 'ayah'; studio.ayah = { surah: n, from: a, to: a };
      saveStudio(); location.hash = '#studio';
    }
    if (b.dataset.taf) {
      const t = card.querySelector('.taf');
      if (card.classList.contains('open')) { card.classList.remove('open'); b.classList.remove('on'); return; }
      b.classList.add('on');
      if (!t.textContent) {
        t.textContent = 'بتحميل التفسير…';
        try {
          const map = await getTafsirSurah(n);
          const tf = map[a] || '';
          t.textContent = tf || 'لا يوجد تفسير لهذه الآية في المصدر.';
          if (tf) t.insertAdjacentHTML('beforeend', ttsBtn(tf, 'اسمع التفسير'));
        } catch (err) { t.textContent = err.message; }
      }
      card.classList.add('open');
    }
  };

  let allOn = false;
  $('#surah-tafsir-all').onclick = async () => {
    allOn = !allOn;
    if (allOn) {
      try {
        const map = await getTafsirSurah(n);
        $$('#ayah-list .ayah').forEach(card => {
          const a = +card.dataset.a;
          card.querySelector('.taf').textContent = map[a] || 'لا يوجد تفسير لهذه الآية في المصدر.';
          card.classList.add('open');
          card.querySelector('[data-taf]').classList.add('on');
        });
        toast('التفسير ظاهر لكل الآيات');
      } catch (e) { toast(e.message); }
    } else {
      $$('#ayah-list .ayah').forEach(card => { card.classList.remove('open'); card.querySelector('[data-taf]').classList.remove('on'); });
    }
  };
  const fr = $('#full-reciter');
  if (fr) {
    if (!fr.options.length) fr.innerHTML = RECITERS.map(r => '<option value="' + r.id + '">' + r.name + '</option>').join('');
    fr.value = String(Player.reciter);
    fr.onchange = () => { Player.reciter = +fr.value; };
    $('#full-play').onclick = () => {
      Player.reciter = +fr.value;
      if (Player.state === 'playing') { Player.stop(); $('#full-play').textContent = '▶ شغّل'; return; }
      Player.play(n, 1, 0, 0, () => { $('#full-play').textContent = '▶ شغّل'; });
      $('#full-play').textContent = '⏸ إيقاف';
    };
  }
  $('#surah-back').onclick = () => (location.hash = '#quran');
  $('#pb-toggle').onclick = () => { if (Player.state === 'playing') Player.pause(); else Player.resume(); };
  $('#pb-stop').onclick = () => Player.stop();
  const playBtn = $('#surah-play');
  if (playBtn) playBtn.onclick = () => Player.play(n, focus || 1);
  if (focus) setTimeout(() => { const el = $('#ayah-' + focus); if (el) el.scrollIntoView({ block: 'center' }); }, 60);
}


const FULL_RECITERS = [
  { name: 'خالد الجليل', dir: 'https://cdn.mp3quran.net/audio/khalid-jalil/r1/' },
  { name: 'عبدالله الموسى', dir: 'https://cdn.mp3quran.net/audio/abdullah-mousa/r1/' },
  { name: 'بدر التركي', dir: 'https://cdn.mp3quran.net/audio/badr-turki/r1/' }
];
let fullAudio = null;

/* ================= المصحف (وضع القراءة بالصفحات) ================= */
const JUZ_PAGES = [1,22,42,62,82,102,121,142,162,182,201,222,242,262,282,302,322,342,362,382,402,422,442,462,482,502,522,542,562,582];
const MUSHAF = { page: 1, sNum: 1, mode: 'surah', scope: 'surah', verses: [], follow: false, sel: null, marks: [] };

function loadMarks() { try { MUSHAF.marks = JSON.parse(localStorage.getItem('noor-marks') || '[]'); } catch (e) { MUSHAF.marks = []; } }
function saveMarks() { try { localStorage.setItem('noor-marks', JSON.stringify(MUSHAF.marks)); } catch (e) {} }

async function getPage(n) {
  const d = await apiGet(QURAN_API + '/verses/by_page/' + n + '?fields=text_uthmani&per_page=300', 'صفحة ' + n);
  return d.verses || [];
}

function markMushMode(m) {
  MUSHAF.mode = m;
  const box = $('#mush-mode');
  if (box) $$('#mush-mode [data-mushmode]').forEach(b => b.classList.toggle('active', b.dataset.mushmode === m));
  const sl = document.querySelector('.mush-slider'); if (sl) sl.style.display = m === 'page' ? '' : 'none';
  const jz = $('#mush-juz'); if (jz) jz.style.display = m === 'page' ? '' : 'none';
}
/* السورة كاملة في صفحة واحدة بنفس شكل الكارت (دواير ذهبية) */
async function renderSurahMushaf(sNum) {
  const n = Math.min(114, Math.max(1, +sNum || 1));
  MUSHAF.sNum = n; MUSHAF.page = 0;
  const chs = await getChapters();
  const s = chs[n - 1] || { name: '', ayat: 0 };
  const body = $('#mushaf-body');
  body.innerHTML = '<div class="note">بنحمّل السورة…</div>';
  $('#mush-title').textContent = 'سورة ' + s.name;
  $('#mush-sub').textContent = (s.type || '') + ' • ' + toAr(s.ayat || 0) + ' آية';
  const ss = $('#mush-surah'); if (ss) ss.value = String(n);
  let texts;
  try { texts = await getSurahText(n); } catch (e) { body.innerHTML = '<div class="note">' + esc(e.message) + '</div>'; return; }
  MUSHAF.verses = texts.map((t, i) => ({ verse_key: n + ':' + (i + 1), verse_number: i + 1, text_uthmani: t }));
  let html = '<div class="mush-sura">سورة ' + esc(s.name) + '</div>';
  if (s.basmala && n !== 1 && n !== 9) html += '<div class="mush-bas">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>';
  html += '<div class="mush-text">';
  texts.forEach((t, i) => {
    html += '<span class="mush-ayah" data-k="' + n + ':' + (i + 1) + '">' + esc(t) +
            ' <span class="mush-num">' + toAr(i + 1) + '</span></span> ';
  });
  html += '</div>';
  body.innerHTML = html;
  $('#mushaf-tafsir').hidden = true;
  window.scrollTo({ top: 0 });
}
async function setMushMode(m, arg) {
  markMushMode(m);
  if (m === 'surah') await renderSurahMushaf(arg || MUSHAF.sNum || 1);
  else await renderMushaf(arg || MUSHAF.page || 1);
}

async function renderMushaf(pageNum) {
  const page = Math.min(604, Math.max(1, +pageNum || 1));
  MUSHAF.page = page;
  const chs = await getChapters();
  const body = $('#mushaf-body');
  body.innerHTML = '<div class="note">بنحمّل الصفحة…</div>';
  let verses;
  try { verses = await getPage(page); } catch (e) { body.innerHTML = '<div class="note">' + esc(e.message) + '</div>'; return; }
  MUSHAF.verses = verses;
  const first = verses[0] || { verse_key: '1:1', verse_number: 1, juz_number: 1 };
  const sNum = +(first.verse_key || '1:1').split(':')[0];
  const sura = chs[sNum - 1] || { name: '' };
  $('#mush-title').textContent = 'سورة ' + sura.name;
  $('#mush-sub').textContent = 'صفحة ' + toAr(page) + ' • الجزء ' + toAr(first.juz_number || 1);
  $('#mush-page-num').textContent = toAr(page);
  $('#mush-range').value = page;
  $('#mush-juz').value = String(first.juz_number || 1);
  $('#mush-surah').value = String(sNum);

  let html = '<div class="mush-text">';
  let lastSura = 0;
  verses.forEach(v => {
    const [s, a] = v.verse_key.split(':').map(Number);
    if (s !== lastSura) {
      const sm = chs[s - 1] || { name: '' };
      html += '</div><div class="mush-sura">سورة ' + esc(sm.name) + '</div>';
      if (sm.basmala && a === 1) html += '<div class="mush-bas">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</div>';
      html += '<div class="mush-text">';
      lastSura = s;
    }
    html += '<span class="mush-ayah" data-k="' + v.verse_key + '">' + esc(v.text_uthmani) +
            ' <span class="mush-num">' + toAr(a) + '</span> </span> ';
  });
  html += '</div>';
  body.innerHTML = html;
  $('#mushaf-tafsir').hidden = true;
  window.scrollTo({ top: 0 });

  if (MUSHAF.follow && verses.length) {
    const k = verses[0].verse_key;
    setTimeout(() => playFromKey(k, true), 300);
  }
}

function markPlaying(key) {
  $$('.mush-ayah.on').forEach(e => e.classList.remove('on'));
  const el = document.querySelector('.mush-ayah[data-k="' + key + '"]');
  if (el) {
    el.classList.add('on');
    const r = el.getBoundingClientRect();
    if (r.top < 90 || r.bottom > innerHeight - 120) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

async function openMushTafsir(key) {
  MUSHAF.sel = key;
  const [s, a] = key.split(':').map(Number);
  const chs = await getChapters();
  $('#mush-taf-title').textContent = 'سورة ' + (chs[s - 1] || {}).name + ' — الآية ' + toAr(a);
  const box = $('#mushaf-tafsir');
  box.hidden = false;
  $('#mush-taf-text').textContent = 'بنحمّل التفسير…';
  try {
    const map = await getTafsirSurah(s);
    const tfm = map[a] || '';
    $('#mush-taf-text').textContent = tfm || 'لا يوجد تفسير لهذه الآية في المصدر.';
    const tafBox = $('#mush-taf-text').parentNode;
    const oldBtn = tafBox && tafBox.querySelector('[data-tts]');
    if (oldBtn) oldBtn.remove();
    if (tfm && tafBox) tafBox.insertAdjacentHTML('beforeend', ttsBtn(tfm, 'اسمع التفسير'));
  } catch (e) { $('#mush-taf-text').textContent = e.message; }
  const marked = MUSHAF.marks.some(m => m.key === key);
  $('#mush-mark-add').textContent = marked ? 'شيل العلامة' : 'حط علامة';
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function toggleMark() {
  if (!MUSHAF.sel) return;
  const i = MUSHAF.marks.findIndex(m => m.key === MUSHAF.sel);
  if (i >= 0) { MUSHAF.marks.splice(i, 1); toast('اتشالت العلامة'); }
  else {
    MUSHAF.marks.unshift({ key: MUSHAF.sel, page: MUSHAF.page, at: Date.now() });
    toast('اتحطت علامة على ' + MUSHAF.sel);
  }
  saveMarks();
  $('#mush-mark-add').textContent = i >= 0 ? 'حط علامة' : 'شيل العلامة';
}

function showMarks() {
  if (!MUSHAF.marks.length) { toast('مفيش علامات لسه — دوس على آية وحط علامة'); return; }
  const body = $('#mushaf-body');
  body.innerHTML = '<div class="panel"><div class="panel-head"><b>العلامات</b></div>' +
    MUSHAF.marks.map(m => '<a class="item" href="#mushaf/' + m.page + '"><span class="num">' + toAr(m.page) + '</span>' +
      '<span class="grow"><span class="ttl">' + esc(m.key) + '</span><span class="sub">صفحة ' + toAr(m.page) + '</span></span></a>').join('') +
    '</div>';
}

function mushRecName() {
  const el = $('#mush-rec-name');
  if (el) el.textContent = reciterById(Player.reciter).name;
}
function setMushPlayBtn(playing) {
  const b = $('#mush-play-btn');
  if (b) b.textContent = playing ? '❚❚ وقف' : '▶ اسمع';
}
function mushScopeOf() { return MUSHAF.scope || 'surah'; }
function markScopeUI() {
  $$('#mush-scope [data-scope]').forEach(b => b.classList.toggle('active', b.dataset.scope === mushScopeOf()));
}
/* نطاق التلاوة: آية / الصفحة / السورة — من الآية المختارة لآخر نطاقها */
function mushRange(key) {
  const [s, a] = key.split(':').map(Number);
  if (mushScopeOf() === 'ayah') return { from: a, to: a };
  const nums = MUSHAF.verses
    .filter(v => +v.verse_key.split(':')[0] === s)
    .map(v => +v.verse_key.split(':')[1])
    .filter(n => n >= a);
  return { from: a, to: nums.length ? Math.max.apply(null, nums) : a };
}
function openRecSheet() {
  const box = $('#rec-grid');
  if (!box) return;
  box.innerHTML = RECITERS.map(r =>
    '<button class="pick-item' + (r.id === Player.reciter ? ' on' : '') + '" data-rec="' + r.id + '">' +
    '<b>' + esc(r.name) + '</b><span class="muted small">' + (r.mq ? 'سورة كاملة' : 'آية بآية') + '</span></button>').join('');
  $('#rec-sheet').hidden = false;
  $$('#rec-grid [data-rec]').forEach(b => {
    b.onclick = () => {
      Player.reciter = +b.dataset.rec;
      try { syncReciterSelects(); } catch (e) {}
      mushRecName();
      $('#rec-sheet').hidden = true;
      toast('القارئ: ' + reciterById(Player.reciter).name);
    };
  });
}
function initMushPlay() {
  const rb = $('#mush-rec-btn');
  if (rb) rb.onclick = openRecSheet;
  const rc = $('#rec-close');
  if (rc) rc.onclick = () => { $('#rec-sheet').hidden = true; };
  const pb = $('#mush-play-btn');
  if (pb) pb.onclick = () => {
    if (Player.state === 'playing') { Player.stop(); setMushPlayBtn(false); return; }
    const k = MUSHAF.sel || (MUSHAF.verses[0] && MUSHAF.verses[0].verse_key);
    if (!k) { toast('مفيش آيات'); return; }
    playFromKey(k, MUSHAF.mode === 'page');
  };
  $$('#mush-scope [data-scope]').forEach(b => {
    b.onclick = () => {
      MUSHAF.scope = b.dataset.scope;
      markScopeUI();
      const nm = { ayah: 'آية واحدة', page: 'الصفحة', surah: 'السورة' };
      toast('التلاوة: ' + (nm[MUSHAF.scope] || ''));
    };
  });
  markScopeUI();
  mushRecName();
}

async function playFromKey(key, follow) {
  const [s, a] = key.split(':').map(Number);
  const r = mushRange(key);
  MUSHAF.follow = !!follow;
  MUSHAF.sel = key;
  $$('.mush-ayah.sel').forEach(x => x.classList.remove('sel'));
  const selEl = document.querySelector('.mush-ayah[data-k="' + key + '"]');
  if (selEl) selEl.classList.add('sel');
  await Player.play(s, a, 0, r.to, () => {
    setMushPlayBtn(false);
    if (MUSHAF.follow && MUSHAF.mode === 'page' && MUSHAF.page < 604) { location.hash = '#mushaf/' + (MUSHAF.page + 1); }
  }, k => markPlaying(s + ':' + k));
  setMushPlayBtn(Player.state === 'playing');
}

function initMushaf(page) {
  loadMarks();
  try { initMushPlay(); } catch (e) {}
  MUSHAF.mode = page ? 'page' : (MUSHAF.mode || 'surah');
  markMushMode(MUSHAF.mode);
  getChapters().then(chs => {
    const ss = $('#mush-surah');
    ss.innerHTML = chs.map(c => '<option value="' + c.n + '">' + toAr(c.n) + '. ' + c.name + '</option>').join('');
    const jz = $('#mush-juz');
    jz.innerHTML = JUZ_PAGES.map((p, i) => '<option value="' + (i + 1) + '">الجزء ' + toAr(i + 1) + '</option>').join('');
  });
  $('#mush-range').oninput = (e) => { location.hash = '#mushaf/' + e.target.value; };
  $('#mush-prev').onclick = () => {
    if (MUSHAF.mode === 'surah') { if (MUSHAF.sNum > 1) renderSurahMushaf(MUSHAF.sNum - 1); }
    else if (MUSHAF.page > 1) location.hash = '#mushaf/' + (MUSHAF.page - 1);
  };
  $('#mush-next').onclick = () => {
    if (MUSHAF.mode === 'surah') { if (MUSHAF.sNum < 114) renderSurahMushaf(MUSHAF.sNum + 1); }
    else if (MUSHAF.page < 604) location.hash = '#mushaf/' + (MUSHAF.page + 1);
  };
  const modeBox = $('#mush-mode');
  if (modeBox) modeBox.onclick = (e) => {
    const b = e.target.closest('[data-mushmode]');
    if (!b || b.dataset.mushmode === MUSHAF.mode) return;
    setMushMode(b.dataset.mushmode);
  };
  $('#mush-juz').onchange = (e) => { const j = +e.target.value; location.hash = '#mushaf/' + JUZ_PAGES[j - 1]; };
  $('#mush-surah').onchange = async (e) => {
    const s = +e.target.value;
    if (MUSHAF.mode === 'surah') { renderSurahMushaf(s); return; }
    try {
      const d = await apiGet(QURAN_API + '/verses/by_key/' + s + ':1?fields=page_number', 'بداية السورة');
      location.hash = '#mushaf/' + d.verse.page_number;
    } catch (err) { toast(err.message); }
  };
  $('#mush-marks').onclick = showMarks;
  $('#mush-taf-close').onclick = () => { $('#mushaf-tafsir').hidden = true; };
  $('#mush-mark-add').onclick = toggleMark;
  $('#mush-play-here').onclick = () => { if (MUSHAF.sel) playFromKey(MUSHAF.sel, false); };

  const body = $('#mushaf-body');
  body.onclick = (e) => {
    const el = e.target.closest('.mush-ayah');
    if (!el) return;
    playFromKey(el.dataset.k, MUSHAF.mode === 'page');
  };
  const tf = $('#mush-taf-btn');
  if (tf) tf.onclick = () => {
    const k = MUSHAF.sel || (MUSHAF.verses[0] && MUSHAF.verses[0].verse_key);
    if (k) openMushTafsir(k); else toast('دوس على آية الأول');
  };
  let x0 = null, y0 = null;
  body.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  body.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (MUSHAF.mode === 'surah') {
        if (dx < 0 && MUSHAF.sNum < 114) renderSurahMushaf(MUSHAF.sNum + 1);
        if (dx > 0 && MUSHAF.sNum > 1) renderSurahMushaf(MUSHAF.sNum - 1);
      } else {
        if (dx < 0 && MUSHAF.page < 604) location.hash = '#mushaf/' + (MUSHAF.page + 1);
        if (dx > 0 && MUSHAF.page > 1) location.hash = '#mushaf/' + (MUSHAF.page - 1);
      }
    }
    x0 = null;
  }, { passive: true });
  if (MUSHAF.mode === 'page') renderMushaf(page || 1);
  else renderSurahMushaf(MUSHAF.sNum || 1);
}

/* ---------------- hadith ---------------- */
function renderBooks() {
  $('#book-list').innerHTML = BOOKS.map(b =>
    '<a class="item" href="#book/' + b.key + '">' +
      '<span class="num">' + (b.key === 'bukhari' || b.key === 'muslim' ? '✓' : '•') + '</span>' +
      '<span class="grow"><span class="ttl">' + b.name + '</span>' +
      '<span class="sub">' + toAr(b.count) + ' حديث • ' + b.note + '</span></span>' +
      '<span class="chev">›</span></a>').join('');
}

let bookState = { key: null, page: 1, q: '', chapter: 0 };

async function renderBook(key) {
  let b;
  try {
    b = await getBook(key);
  } catch (e) {
    $('#book-title').textContent = 'الأحاديث';
    $('#book-sub').textContent = '';
    $('#hadith-list').innerHTML = '<div class="note">تعذر تحميل الأحاديث — ' + esc(e.message || '') +
      '<br><button class="btn ghost" id="hadith-retry" style="margin-top:8px">جرب تاني</button></div>';
    const rb = document.querySelector('#hadith-retry');
    if (rb) rb.onclick = () => { delete bookCache[key]; renderBook(key); };
    toast(e.message || 'تعذر تحميل الأحاديث', 4000);
    return;
  }
  bookState = { key, page: 1, q: '', chapter: 0 };
  $('#book-title').textContent = b.name;
  $('#book-sub').textContent = b.author + ' • ' + toAr(b.items.length) + ' حديث متاح';
  const sel = $('#chapter-filter');
  sel.innerHTML = '<option value="0">كل الكتب</option>' +
    b.chapters.map((c, i) => c ? '<option value="' + i + '">' + esc(c) + '</option>' : '').join('');
  $('#hadith-search').value = '';
  $('#book-back').onclick = () => (location.hash = '#hadith');
  drawHadithList();
  $('#hadith-search').oninput = (e) => { bookState.q = e.target.value; bookState.page = 1; drawHadithList(); };
  sel.onchange = (e) => { bookState.chapter = +e.target.value; bookState.page = 1; drawHadithList(); };
  $('#hadith-more').onclick = () => { bookState.page++; drawHadithList(); };
}

function gradeLine(grades) {
  return (grades || []).map(g => g[0] + (g[1] ? ' — ' + g[1] : '')).join(' · ');
}
function gradeClass(g) {
  const t = (g || '').trim();
  if (/^(صحيح|حسن)/.test(t)) return 'ok';
  if (/^(ضعيف|منكر|شاذ|موضوع|باطل)/.test(t) || t.includes('ضعيف')) return 'bad';
  return 'mid';
}

function drawHadithList() {
  const b = bookCache[bookState.key];
  if (!b) return;
  const q = normAr(bookState.q);
  let items = b.items;
  if (bookState.chapter) items = items.filter(h => h.b === bookState.chapter);
  if (q) items = items.filter(h => normAr(h.t).includes(q));
  const per = 25;
  const slice = items.slice(0, bookState.page * per);
  $('#hadith-list').innerHTML = slice.map(h =>
    '<a class="item hitem" href="#hadithitem/' + bookState.key + '/' + h.n + '">' +
      '<span class="num">' + toAr(h.n) + '</span>' +
      '<span class="grow"><span class="sub">' + esc(b.chapters[h.b] || b.name) + '</span>' +
      '<span class="txt">' + esc(h.t) + '</span></span>' + ttsBtn(h.t, '') + '</a>').join('') || '<div class="note">مفيش نتايج</div>';
  const more = $('#hadith-more');
  more.hidden = items.length <= slice.length;
  more.textContent = 'المزيد (' + toAr(items.length - slice.length) + ' حديث)';
}

let currentHadith = null;
const HADITH_LESSONS = {
  bukhari:  { book: 'شرح صحيح البخاري', sheikh: 'الشيخ ابن عثيمين', id: 'Sahih_Bukhari_alothaymeen' },
  muslim:   { book: 'شرح صحيح مسلم', sheikh: 'الشيخ ابن عثيمين', id: 'Sahih_Muslim_alothaymeen' },
  abudawud: { book: 'شرح سنن أبي داود', sheikh: 'الشيخ عبد المحسن العباد', id: 'Sharh_Sunan_Abee-Daawood' },
  tirmidhi: { book: 'شرح سنن الترمذي', sheikh: 'الشيخ عبد الكريم الخضير', id: 'Sharh_Sunan_Al-Tirmidhi' },
  nasai:    { book: 'شرح سنن النسائي', sheikh: 'الشيخ عبد المحسن العباد', id: 'Sharh_Sunan_an-Nasai_1' },
  ibnmajah: { book: 'شرح سنن ابن ماجه', sheikh: 'الشيخ عبد المحسن العباد', id: '096_20210806' }
};
async function renderHadithItem(key, num) {
  const b = await getBook(key);
  const h = b.items.find(x => x.n === num);
  if (!h) { location.hash = '#book/' + key; return; }
  currentHadith = { key, h, b };
  $('#hi-title').textContent = b.name + ' — حديث ' + toAr(h.n);
  $('#hi-sub').textContent = b.chapters[h.b] || b.name;
  $('#hi-text').textContent = h.t;
  $('#hi-grades').innerHTML = (h.g || []).map(g =>
    '<span class="grade ' + gradeClass(g[0]) + '">' + esc(g[0]) + (g[1] ? ' — ' + esc(g[1]) : '') + '</span>').join('');
  $('#hi-source').textContent = 'المصدر: ' + b.name + ' — رقم ' + toAr(h.n) + ' (النص والدرجة منقولين من sunnah.com)';
  $('#hi-back').onclick = () => history.back();
  $('#hi-video').onclick = () => {
    studio.kind = 'hadith'; studio.hadith = { key, num };
    saveStudio(); location.hash = '#studio';
  };
  const les = HADITH_LESSONS[key];
  const lwrap = $('#hi-lesson-wrap'), lbtn = $('#hi-lesson');
  if (lwrap && lbtn) {
    if (les) {
      lbtn.href = 'https://archive.org/details/' + les.id;
      lbtn.textContent = '📖 افتح الدرس — ' + les.book + ' (' + les.sheikh + ')';
      lwrap.hidden = false;
    } else { lwrap.hidden = true; lbtn.removeAttribute('href'); }
  }
  $('#hi-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(h.t + '\n\n[' + b.name + ' — ' + toAr(h.n) + ']'); toast('اتنسخ'); }
    catch { toast('مش قادر أنسخ'); }
  };
}

/* ================= STUDIO ================= */
const RECITERS = [
  { id: 7,  name: 'مشاري العفاسي', dir: 'https://verses.quran.com/Alafasy/mp3/' },
  { id: 2,  name: 'عبد الباسط عبد الصمد (مرتل)', dir: 'https://verses.quran.com/AbdulBaset/Murattal/mp3/' },
  { id: 1,  name: 'عبد الباسط عبد الصمد (مجوّد)', dir: 'https://verses.quran.com/AbdulBaset/Mujawwad/mp3/' },
  { id: 6,  name: 'محمود خليل الحصري', dir: 'https://mirrors.quranicaudio.com/everyayah/Husary_64kbps/' },
  { id: 9,  name: 'محمد صديق المنشاوي (مرتل)', dir: 'https://verses.quran.com/Minshawi/Murattal/mp3/' },
  { id: 12, name: 'الحصري (المعلّم)', dir: 'https://mirrors.quranicaudio.com/everyayah/Husary_Muallim_128kbps/' },
  { id: 1020, name: 'خالد الجليل', dir: 'https://cdn.mp3quran.net/audio/khalid-jalil/r1/', mq: 20 },
  { id: 1243, name: 'عبدالله الموسى', dir: 'https://cdn.mp3quran.net/audio/abdullah-mousa/r1/', mq: 243 },
  { id: 1254, name: 'بدر التركي', dir: 'https://cdn.mp3quran.net/audio/badr-turki/r1/', mq: 254 },
  { id: 1054, name: 'عبدالرحمن السديس', dir: 'https://cdn.mp3quran.net/audio/abdulrahman-sudais/r1/', mq: 54 },
  { id: 1092, name: 'ياسر الدوسري', dir: 'https://cdn.mp3quran.net/audio/yasser-dosari/r1/', mq: 92 }
];

const TIMINGS = new Map();
async function getAyahTimings(mqId, surah) {
  const key = mqId + ':' + surah;
  if (TIMINGS.has(key)) return TIMINGS.get(key);
  const r = await fetch('https://api.mp3quran.net/v4/recitations/' + mqId + '/surahs/' + surah + '/ayah-timings');
  if (!r.ok) throw new Error('توقيتات القارئ مش متاحة (' + r.status + ')');
  const j = await r.json();
  const data = j.data || {};
  const list = data.ayahs || [];
  const map = {};
  list.forEach(row => { if (row && row.length >= 3) map[row[0]] = { start: row[1] / 1000, end: row[2] / 1000 }; });
  const out = { map, complete: !!data.complete };
  TIMINGS.set(key, out);
  return out;
}
const reciterById = (id) => RECITERS.find(r => r.id === +id) || RECITERS[0];
/* ترتيب القرّاء اللي بنجربهم لو القارئ المختار مش عنده توقيتات كاملة للسورة */
/* كل قارئ لازم يشتغل: لو مفيش توقيتات آية-بآية بنقسّم مدة السورة على الآيات تقريبًا */
async function timingsSafe(rec, surah) {
  if (!rec || !rec.mq) return null;
  try { return await getAyahTimings(rec.mq, surah); } catch (e) { return null; }
}
function audioDuration(url) {
  return new Promise(res => {
    const a = new Audio();
    a.preload = 'metadata';
    let done = false;
    const fin = (v) => { if (!done) { done = true; res(v); } };
    a.onloadedmetadata = () => fin(isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => fin(0);
    setTimeout(() => fin(0), 12000);
    a.src = url;
  });
}
/* توقيت تقريبي: بنوزّع مدة التلاوة على الآيات بنسبة طول نص كل آية */
async function estimateTimings(url, surah, ayatCount) {
  const dur = await audioDuration(url);
  if (!dur) return null;
  let texts = null;
  try { texts = await getSurahText(surah); } catch (e) { texts = null; }
  const n = Math.max(1, ayatCount || (texts ? texts.length : 0));
  const w = [];
  for (let i = 1; i <= n; i++) {
    const t = texts && texts[i - 1] ? cleanText(texts[i - 1]) : '';
    w.push(Math.max(8, t.length || 20));
  }
  const total = w.reduce((a, b) => a + b, 0) || 1;
  const map = {};
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const st = (acc / total) * dur;
    acc += w[i];
    map[i + 1] = { start: st, end: (acc / total) * dur };
  }
  return map;
}
function syncReciterSelects() {
  try { const fr = $('#full-reciter'); if (fr) fr.value = String(Player.reciter); } catch (e) {}
  try { const st = $('#st-reciter'); if (st) st.value = String(studio.reciter); } catch (e) {}
}
const PHOTOS = {};
const PHOTO_DEFS = [
  { id: 'p1', name: 'قبة مسجد', file: 'bg/bg-p1.jpg', thumb: 'bg/bg-p1.jpg',
    credit: 'Bibi-Khanym Mosque interior, Samarkand — Petar Milošević، رخصة CC BY-SA 4.0، Wikimedia Commons' },
  { id: 'p3', name: 'محراب وزخرفة', file: 'bg/bg-p3.jpg', thumb: 'bg/bg-p3.jpg',
    credit: 'Détails du Mihrab — IssamBarhoumi، رخصة CC BY-SA 4.0، Wikimedia Commons' },
  { id: 'p6', name: 'سقف مسجد', file: 'bg/mosque-ceiling.jpg', thumb: 'bg/mosque-ceiling.jpg',
    credit: 'Blue Mosque ceiling tiles — Bjørn Christian Tørrissen، رخصة CC BY-SA 3.0، Wikimedia Commons' },
  { id: 'p9', name: 'سماء وغروب', file: 'bg/p9.jpg', thumb: 'bg/p9.jpg',
    credit: 'Südliche Fröttmaninger Heide — Flocci Nivis، رخصة CC BY 4.0، Wikimedia Commons' },
  { id: 'p10', name: 'بحر وسماء', file: 'bg/p10.jpg', thumb: 'bg/p10.jpg',
    credit: 'Cliffs of Moher — Cmccullough، رخصة CC BY-SA 3.0، Wikimedia Commons' },
  { id: 'p11', name: 'ليل ونجوم', file: 'bg/p11.jpg', thumb: 'bg/p11.jpg',
    credit: 'Star trails — Speifensender، رخصة CC BY-SA 3.0، Wikimedia Commons' },
  { id: 'pq', name: 'صفحة مصحف', file: 'bg/bg-pq.jpg', thumb: 'bg/bg-pq.jpg',
    credit: 'A Manuscript of Five Sections of a Qur\'an — The Metropolitan Museum of Art، ملكية عامة CC0' }
];
const VIDEO_DEFS = [
  { id: 'v_waves', name: 'بحر وأمواج', file: 'bg/waves.mp4', thumb: 'bg/vid-waves.jpg',
    credit: 'Ocean surface waves — Wikimedia Commons، CC0' },
  { id: 'v_clouds', name: 'سما وسحاب', file: 'bg/clouds.mp4', thumb: 'bg/vid-clouds.jpg',
    credit: 'Clouds and blue sky — Mixkit، رخصة Mixkit المجانية' },
  { id: 'v_stars', name: 'نجوم', file: 'bg/stars.mp4', thumb: 'bg/vid-stars.jpg',
    credit: 'Milky Way at night — Mixkit، رخصة Mixkit المجانية' },
  { id: 'v_rain', name: 'مطر', file: 'bg/rain.mp4', thumb: 'bg/vid-rain.jpg',
    credit: 'Rain drops falling on water — Mixkit، رخصة Mixkit المجانية' },
  { id: 'v_desert', name: 'صحرا', file: 'bg/desert.mp4', thumb: 'bg/vid-desert.jpg',
    credit: 'Dunes in the Sahara desert — Mixkit، رخصة Mixkit المجانية' },
  { id: 'v_sunset', name: 'غروب', file: 'bg/sunset.mp4', thumb: 'bg/vid-sunset.jpg',
    credit: 'Sunset seen from the sea — Mixkit، رخصة Mixkit المجانية' }
];
const VIDEOS = {};
const videoById = (id) => VIDEO_DEFS.find(v => v.id === id);
function loadVideo(id) {
  if (!videoById(id)) return Promise.resolve(null);
  const have = VIDEOS[id];
  if (have) {
    if (have.readyState >= 2) return Promise.resolve(have);
    return new Promise(res => {
      have.addEventListener('canplay', () => res(have), { once: true });
      have.addEventListener('error', () => res(null), { once: true });
    });
  }
  const def = videoById(id);
  return new Promise(res => {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.src = def.file;
    VIDEOS[id] = v;
    v.addEventListener('canplay', () => res(v), { once: true });
    v.addEventListener('error', () => res(null), { once: true });
    v.load();
  });
}
const BGS = [
  { id: 'none', name: 'بدون خلفية' }
].concat(PHOTO_DEFS.map(p => ({ id: p.id, name: p.name, img: p.file, thumb: p.thumb, credit: p.credit })))
  .concat(VIDEO_DEFS.map(v => ({ id: v.id, name: v.name, thumb: v.thumb, vid: true, credit: v.credit }))).concat([
  { id: 'g1', name: 'أخضر ليلي', c1: '#05130e', c2: '#14402f', glow: '#2f8f6b' },
  { id: 'g2', name: 'كحلي', c1: '#060c18', c2: '#152b47', glow: '#3d6ea8' },
  { id: 'g3', name: 'ذهبي داكن', c1: '#150f04', c2: '#3a2a0e', glow: '#c9a227' },
  { id: 'g4', name: 'أخضر زيتي', c1: '#0b1410', c2: '#1e3527', glow: '#5d8a63' },
  { id: 'g5', name: 'بنفسجي هادي', c1: '#120b1c', c2: '#2b1c3d', glow: '#7a5aa8' },
  { id: 'g6', name: 'أسود', c1: '#000000', c2: '#1a1a1a', glow: '#8a8a8a' }
]);
function loadPhoto(id) {
  if (PHOTOS[id]) return Promise.resolve(PHOTOS[id]);
  const def = PHOTO_DEFS.find(p => p.id === id);
  if (!def) return Promise.resolve(null);
  return new Promise(res => {
    const img = new Image();
    img.onload = () => { PHOTOS[id] = img; res(img); };
    img.onerror = () => res(null);
    img.src = def.file;
  });
}
function bgPool() { return BGS.filter(b => b.id !== 'none').map(b => b.id); }
function assignBgs(segs) {
  const pool = bgPool();
  const rot = studio.rotate !== false && segs.length > 1;
  segs.forEach((s, i) => { s.bg = rot ? pool[i % pool.length] : studio.bg; });
}
function firstBg() {
  // شاشة واحدة بقت لكل الآيات، فاختيار المستخدم للخلفية هو اللي يظهر
  return studio.bg;
}
async function preloadJobBgs(job) {
  const ids = [];
  job.segs.forEach(s => { if (s.bg && s.bg !== 'none' && !PHOTOS[s.bg] && !videoById(s.bg)) ids.push(s.bg); });
  await Promise.all([...new Set(ids)].map(loadPhoto));
  const vids = [...new Set(job.segs.map(s => s.bg).filter(id => videoById(id)))];
  await Promise.all(vids.map(async id => { const v = await loadVideo(id); if (v) { try { await v.play(); } catch (e) {} } }));
}

let studio = {
  kind: 'ayah', size: 'v', reciter: 9, bg: 'p1', img: null, rotate: true,
  font: 'amiri', fontSize: 0, ayahScale: 100, tafsirScale: 100, footer: '', showTafsir: true, ayahCount: 3,
  ayah: { surah: 1, from: 1, to: 1 }, hadith: { key: 'bukhari', num: 1 }, dua: { id: 'd1' }
};
let bgImage = null;
let exportFile = null;

function saveStudio() {
  const copy = Object.assign({}, studio, { img: null });
  try { localStorage.setItem('noor-studio', JSON.stringify(copy)); } catch (e) {}
}
function loadStudio() {
  try {
    const s = JSON.parse(localStorage.getItem('noor-studio') || '{}');
    studio = Object.assign(studio, s, { img: null });
  } catch (e) {}
}
const dims = () => studio.size === 'v' ? { W: 1080, H: 1920 } : { W: 1080, H: 1080 };
const fam = () => studio.font === 'amiri' ? 'Amiri, serif' : '"Noto Naskh Arabic","Traditional Arabic",serif';

function layoutBox(W, H) {
  const isV = H > W;
  return {
    margin: W * 0.10,
    maxW: W * 0.80,
    topTitleY: H * (isV ? 0.115 : 0.135),
    textTop: H * (isV ? 0.19 : 0.25),
    textBottom: H * (isV ? 0.78 : 0.77),
    refY: H * (isV ? 0.845 : 0.865),
    footerY: H * (isV ? 0.90 : 0.92)
  };
}
function wrapLines(ctx, text, maxW) {
  const out = [];
  const paras = String(text).split(/\n+/);
  for (const para of paras) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (ctx.measureText(t).width <= maxW || !cur) cur = t;
      else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
  }
  return out;
}
/* ---- أرقام الآيات: شكل مزخرف صغير (دايرة ذهبية) بدل (١) ---- */
function ayTokenize(text) {
  const out = [];
  const src = String(text || '');
  const re = /\(([\u0660-\u0669]{1,3})\)/g;
  let last = 0, m;
  while ((m = re.exec(src))) {
    const before = src.slice(last, m.index).trim();
    if (before) before.split(/\s+/).forEach(w => out.push({ k: 'w', s: w }));
    out.push({ k: 'n', s: m[1] });
    last = m.index + m[0].length;
  }
  const rest = src.slice(last).trim();
  if (rest) rest.split(/\s+/).forEach(w => out.push({ k: 'w', s: w }));
  return out;
}
function ayLayout(ctx, text, maxW, size, weight, famStr) {
  const toks = ayTokenize(text);
  const gap = size * 0.22;
  const space = ctx.measureText(' ').width;
  const prevFont = ctx.font;
  const numFont = (weight || '700') + ' ' + Math.round(size * 0.46) + 'px ' + (famStr || 'Amiri, serif');
  toks.forEach(tk => {
    if (tk.k === 'n') {
      ctx.font = numFont;
      const nw = ctx.measureText(tk.s).width;
      ctx.font = prevFont;
      tk.bw = Math.max(size * 0.68, nw + size * 0.26);
      tk.w = tk.bw + gap * 2;
    } else {
      ctx.font = prevFont;
      tk.w = ctx.measureText(tk.s).width;
    }
  });
  const widthOf = arr => arr.reduce((a, t, i) => a + t.w + (i ? space : 0), 0);
  const lines = [];
  let cur = [];
  for (const tk of toks) {
    if (!cur.length) { cur = [tk]; continue; }
    if (widthOf(cur) + space + tk.w <= maxW) { cur.push(tk); continue; }
    /* الرقم ميتسابش لوحده في أول سطر: بننزّل الكلمة اللي قبله معاه */
    if (tk.k === 'n' && cur.length > 1) {
      const moved = cur.pop();
      lines.push(cur);
      cur = [moved, tk];
    } else {
      lines.push(cur);
      cur = [tk];
    }
  }
  if (cur.length) lines.push(cur);
  /* كل سطر: الكلام المتواصل يتّرسم مرة واحدة (عشان ترتيب الحروف يطلع مظبوط)، والرقم لوحده */
  const out = lines.map(l => {
    const parts = [];
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      const str = buf.join(' ');
      parts.push({ k: 's', s: str, w: ctx.measureText(str).width });
      buf = [];
    };
    l.forEach(tk => {
      if (tk.k === 'n') { flush(); parts.push({ k: 'n', s: tk.s, bw: tk.bw, w: tk.w }); }
      else buf.push(tk.s);
    });
    flush();
    return parts;
  });
  return { lines: out, gap, space };
}
function ayDrawLine(ctx, line, cx, y, size, gold, txtColor, weight, famStr) {
  if (!line || !line.length) return;
  const F = famStr || 'Amiri, serif';
  const pA = ctx.textAlign, pD = ctx.direction, pF = ctx.fillStyle, pFont = ctx.font;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = (weight || '700') + ' ' + size + 'px ' + F;
  /* السطر كله يتّرسم مرة واحدة عشان ترتيب الكلمات والتشكيل يطلع مظبوط زي المصحف */
  /* الأرقام بنحط حواليها مسافة زيادة عشان الدايرة تلاقي مكانها */
  const parts = line.map(p => p.k === 'n' ? (' ' + p.s + ' ') : p.s);
  const str = parts.join(' ');
  const totalW = ctx.measureText(str).width;
  const right = cx + totalW / 2;
  ctx.fillStyle = txtColor;
  ctx.fillText(str, right, y);
  /* بعدين الدواير حوالين أرقام الآيات في مكانها */
  let prefix = '';
  const badges = [];
  for (let i = 0; i < parts.length; i++) {
    const before = prefix + (i ? ' ' : '');
    if (line[i].k === 'n') {
      const xr = right - ctx.measureText(before + ' ').width;
      const xl = right - ctx.measureText(before + ' ' + line[i].s).width;
      badges.push({ s: line[i].s, xr: xr, xl: xl });
    }
    prefix = before + parts[i];
  }
  const r0 = size * 0.31;
  badges.forEach(b => {
    const dw = Math.max(1, b.xr - b.xl);
    const bw = Math.max(size * 0.62, dw + size * 0.32);
    const cyy = y - size * 0.02;
    const cxx = (b.xr + b.xl) / 2;
    ctx.save();
    ctx.beginPath();
    if (bw > size * 0.70 && ctx.roundRect) ctx.roundRect(cxx - bw / 2, cyy - r0, bw, r0 * 2, r0);
    else ctx.arc(cxx, cyy, r0, 0, Math.PI * 2);
    ctx.fillStyle = accentRgb('.16');
    ctx.fill();
    ctx.lineWidth = Math.max(1.1, size * 0.026);
    ctx.strokeStyle = gold;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = gold;
    ctx.textAlign = 'center';
    ctx.font = (weight || '700') + ' ' + Math.round(size * 0.44) + 'px ' + F;
    ctx.fillText(b.s, cxx, cyy + size * 0.015);
    ctx.textAlign = 'right';
  });
  ctx.textAlign = pA; ctx.direction = pD; ctx.fillStyle = pF; ctx.font = pFont;
}
function fitText(ctx, text, L, startSize, minSize) {
  for (let s = startSize; s >= minSize; s -= 4) {
    ctx.font = '700 ' + s + 'px ' + fam();
    const lay = ayLayout(ctx, text, L.maxW, s, '700', fam());
    const lines = lay.lines;
    const lh = s * 2.45;
    if (lines.length * lh <= (L.textBottom - L.textTop)) return { size: s, lines, lh };
  }
  return null;
}
function paginate(ctx, text, L, size) {
  ctx.font = '700 ' + size + 'px ' + fam();
  const lh = size * 2.45;
  const per = Math.max(1, Math.floor((L.textBottom - L.textTop) / lh));
  const lines = ayLayout(ctx, text, L.maxW, size, '700', fam()).lines;
  const pages = [];
  for (let i = 0; i < lines.length; i += per) pages.push(lines.slice(i, i + per));
  return { size, lh, pages };
}

function drawBg(ctx, W, H, bgId) {
  const id = bgId || studio.bg || 'g1';
  if (id === 'none') {
    ctx.fillStyle = '#040706'; ctx.fillRect(0, 0, W, H);
    const ng = ctx.createRadialGradient(W / 2, H * 0.32, 0, W / 2, H * 0.32, Math.max(W, H) * 0.75);
    ng.addColorStop(0, 'rgba(47,143,107,.16)'); ng.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ng; ctx.fillRect(0, 0, W, H);
    return;
  }
  const vd = VIDEOS[id];
  if (vd && vd.readyState >= 2) {
    const vw = vd.videoWidth || 1280, vh = vd.videoHeight || 720;
    const s2 = Math.max(W / vw, H / vh);
    ctx.drawImage(vd, (W - vw * s2) / 2, (H - vh * s2) / 2, vw * s2, vh * s2);
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(0,0,0,.66)');
    vg.addColorStop(.45, 'rgba(0,0,0,.48)');
    vg.addColorStop(1, 'rgba(0,0,0,.74)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    return;
  }
  const ph = PHOTOS[id];
  if (ph && ph.complete && ph.naturalWidth) {
    const s = Math.max(W / ph.naturalWidth, H / ph.naturalHeight);
    const dw = ph.naturalWidth * s, dh = ph.naturalHeight * s;
    ctx.drawImage(ph, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const pg = ctx.createLinearGradient(0, 0, 0, H);
    pg.addColorStop(0, 'rgba(0,0,0,.66)');
    pg.addColorStop(.45, 'rgba(0,0,0,.48)');
    pg.addColorStop(1, 'rgba(0,0,0,.74)');
    ctx.fillStyle = pg; ctx.fillRect(0, 0, W, H);
    return;
  }
  if (bgImage) {
    const s = Math.max(W / bgImage.width, H / bgImage.height);
    const dw = bgImage.width * s, dh = bgImage.height * s;
    ctx.drawImage(bgImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,.72)');
    g.addColorStop(.45, 'rgba(0,0,0,.55)');
    g.addColorStop(1, 'rgba(0,0,0,.78)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    return;
  }
  const bg = BGS.find(b => b.id === id);
  if (!bg || !bg.c1) { ctx.fillStyle = '#08120e'; ctx.fillRect(0, 0, W, H); return; }
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, bg.c1); g.addColorStop(1, bg.c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, Math.max(W, H) * 0.7);
  rg.addColorStop(0, bg.glow + '40');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
}

function drawFrame(ctx, W, H) {
  const inset = W * 0.035, r = W * 0.02;
  ctx.save();
  ctx.strokeStyle = accentRgb('.45');
  ctx.lineWidth = Math.max(2, W * 0.0035);
  ctx.beginPath();
  const x = inset, y = inset, w = W - inset * 2, h = H - inset * 2;
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.stroke();
  ctx.restore();
}

function drawPage(ctx, W, H, page, progress, fade) {
  const L = layoutBox(W, H);
  if (fade && fade.from && fade.from !== page.seg.bg) {
    drawBg(ctx, W, H, fade.from);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, fade.alpha));
    drawBg(ctx, W, H, page.seg.bg);
    ctx.restore();
  } else {
    drawBg(ctx, W, H, page.seg.bg);
  }
  drawFrame(ctx, W, H);
  if (page.seg.credit) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = accentRgb('.95');
    ctx.font = '700 ' + Math.round(W * 0.045) + 'px ' + fam();
    ctx.fillText(page.seg.creditTitle || 'شكرًا للمشاهدة', W / 2, H * 0.42);
    ctx.fillStyle = '#f4efe2';
    ctx.font = '700 ' + Math.round(W * 0.032) + 'px ' + fam();
    ctx.fillText(page.seg.creditBody || '', W / 2, H * 0.50);
    if (page.seg.creditSub) {
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.font = Math.round(W * 0.026) + 'px CairoUI, sans-serif';
      ctx.fillText(page.seg.creditSub, W / 2, H * 0.56);
    }
    return;
  }

  const titleSize = Math.round(W * 0.036);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = accentRgb('.95');
  ctx.font = '700 ' + titleSize + 'px ' + fam();
  ctx.fillText(page.seg.top || '', W / 2, L.topTitleY);
  const tw = ctx.measureText(page.seg.top || '').width;
  ctx.strokeStyle = accentRgb('.35');
  ctx.lineWidth = Math.max(1.5, W * 0.002);
  const lineY = L.topTitleY, gap = W * 0.03, len = W * 0.10;
  ctx.beginPath();
  ctx.moveTo(W / 2 - tw / 2 - gap, lineY); ctx.lineTo(W / 2 - tw / 2 - gap - len, lineY);
  ctx.moveTo(W / 2 + tw / 2 + gap, lineY); ctx.lineTo(W / 2 + tw / 2 + gap + len, lineY);
  ctx.stroke();

  const lh = page.lh, size = page.size;
  const blockH = page.lines.length * lh;
  const startY = L.textTop + ((L.textBottom - L.textTop) - blockH) / 2 + lh / 2;
  ctx.font = '700 ' + size + 'px ' + fam();
  ctx.direction = 'rtl';
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = size * 0.18;
  ctx.shadowOffsetY = size * 0.04;
  if (page.seg.basmala && page.part === 1) {
    const bs = Math.round(size * 0.58);
    const by = startY - lh * 0.72;
    if (by > L.textTop - lh * 0.35) {
      ctx.font = '700 ' + bs + 'px ' + fam();
      ctx.fillStyle = accentRgb('.95');
      ctx.fillText(page.seg.basmala, W / 2, by);
      ctx.font = '700 ' + size + 'px ' + fam();
    }
  }
  ctx.fillStyle = '#f8f4e7';
  page.lines.forEach((ln, i) => ayDrawLine(ctx, ln, W / 2, startY + i * lh, size, accentRgb('.95'), '#f8f4e7', '700', fam()));
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  if (page.seg.tafsir && studio.showTafsir && page.part === 1) {
    const ts = Math.max(10, Math.round(size * 0.62 * (+studio.tafsirScale || 100) / 100));
    ctx.font = '700 ' + ts + 'px ' + fam();
    ctx.fillStyle = 'rgba(244,240,228,.95)';
    ctx.shadowColor = 'rgba(0,0,0,.75)';
    ctx.shadowBlur = ts * 0.35;
    const tLines = wrapLines(ctx, cleanText(page.seg.tafsir), L.maxW);
    const endY = startY + (page.lines.length - 1) * lh;
    const tafStart = endY + lh * 0.62;
    const room = Math.max(0, Math.floor((L.refY - ts * 0.9 - tafStart) / (ts * 1.55)));
    let take = tLines.slice(0, Math.min(3, room));
    if (tLines.length > take.length && take.length) {
      let last = take[take.length - 1];
      while (last.length > 2 && ctx.measureText(last + '…').width > L.maxW) last = last.slice(0, -1);
      take[take.length - 1] = last.replace(/\s+\S*$/, '') + '…';
    }
    take.forEach((ln, i) => ctx.fillText(ln, W / 2, tafStart + i * ts * 1.55));
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0;
  }
  const refSize = Math.round(W * 0.032);
  ctx.font = '700 ' + refSize + 'px ' + fam();
  ctx.fillStyle = accentRgb('.95');
  ctx.fillText(page.seg.ref || '', W / 2, L.refY);

  if (page.seg.grade) {
    ctx.font = Math.round(W * 0.026) + 'px ' + fam();
    ctx.fillStyle = 'rgba(240,236,220,.75)';
    ctx.fillText(page.seg.grade, W / 2, L.refY + W * 0.055);
  }
  if (studio.footer) {
    ctx.font = Math.round(W * 0.026) + 'px CairoUI, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillText(studio.footer, W / 2, L.footerY + W * 0.02);
  }
  if (page.parts > 1) {
    ctx.font = Math.round(W * 0.022) + 'px CairoUI, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.fillText(toAr(page.part) + ' / ' + toAr(page.parts), W / 2, L.textTop - W * 0.035);
  }
  if (!page.seg.credit) {
    ctx.font = Math.round(W * 0.019) + 'px CairoUI, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.42)';
    ctx.fillText(page.seg.creditLine || '', W / 2, H - H * 0.032);
  }
  const bw = (W - W * 0.035 * 2) * Math.max(0, Math.min(1, progress || 0));
  ctx.fillStyle = accentRgb('.9');
  ctx.fillRect(W - W * 0.035 - bw, H - H * 0.022, bw, Math.max(2, H * 0.0035));
}

/* ---- audio ---- */
let actx = null;
async function ensureAudio() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') await actx.resume();
  return actx;
}
async function fetchDecode(url, ac) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('تعذر تحميل التلاوة من quran.com');
  const ab = await r.arrayBuffer();
  return await new Promise((res, rej) => ac.decodeAudioData(ab, res, rej));
}

/* قص السكوت من أول وآخر الملف علشان التلاوة تبقى متواصلة بدون فواصل */
function trimBuffer(ac, buf) {
  const chs = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  const n = buf.length, sr = buf.sampleRate, th = 0.004;
  const loud = (i) => { for (let c = 0; c < chs.length; c++) if (Math.abs(chs[c][i]) > th) return true; return false; };
  let s = 0, e = n - 1;
  while (s < n - 1 && !loud(s)) s++;
  while (e > s && !loud(e)) e--;
  s = Math.max(0, s - Math.round(sr * 0.015));
  e = Math.min(n, e + Math.round(sr * 0.03));
  if (e - s < sr * 0.25) return buf;
  const out = ac.createBuffer(buf.numberOfChannels, e - s, sr);
  for (let c = 0; c < chs.length; c++) out.getChannelData(c).set(chs[c].subarray(s, e));
  return out;
}

const bufferCache = new Map();
async function loadAyahBuffer(ac, url) {
  if (bufferCache.has(url)) return bufferCache.get(url);
  const raw = await fetchDecode(url, ac);
  const b = trimBuffer(ac, raw);
  bufferCache.set(url, b);
  if (bufferCache.size > 8) bufferCache.delete(bufferCache.keys().next().value);
  return b;
}

/* مشغّل متواصل (gapless) لسورة كاملة من آية معينة */
const Player = {
  ac: null, surah: 1, state: 'idle', sources: [], timeline: [], timer: null, pos: null,
  reciter: 9,
  async init() { if (!this.ac) this.ac = await ensureAudio(); return this.ac; },
  clearSources() {
    this.sources.forEach(s => { try { s.stop(); } catch (e) {} });
    this.sources = [];
    if (this.el) { try { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); } catch (e) {} this.el = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  },
  stop() { this.clearSources(); this.state = 'idle'; this.pos = null; this.bar(false); this.mark(0); },
  pause() {
    if (this.state !== 'playing') return;
    if (this.el) {
      const t = this.el.currentTime;
      const e = this.timeline.find(x => t >= x.start && t < x.end);
      if (e) this.pos = { ayah: e.ayah, offset: Math.max(0, t - e.start) };
      this.clearSources(); this.state = 'paused'; this.bar(true); return;
    }
    const now = this.ac.currentTime;
    const e = this.timeline.find(x => now >= x.start && now < x.end);
    if (e) this.pos = { ayah: e.ayah, offset: Math.max(0, now - e.start) };
    this.clearSources(); this.state = 'paused'; this.bar(true);
  },
  resume() { if (this.pos) this.play(this.surah, this.pos.ayah, this.pos.offset); },
  async play(surah, fromAyah, offset, toAyah, onDone, onAyah) {
    await this.init();
    const rec = reciterById(this.reciter);
    if (rec.mq) return this.playFull(surah, fromAyah, offset, toAyah, onDone, onAyah, rec);
    this.clearSources();
    const chs = await getChapters();
    const s = chs[surah - 1];
    this.surah = surah; this.state = 'playing'; this.pos = null;
    this.timeline = [];
    this.bar(true);
    const ac = this.ac, self = this;
    let t = ac.currentTime + 0.15;
    const off0 = Math.max(0, offset || 0);
    (async () => {
      const lastA = Math.min(s.ayat, +toAyah || s.ayat);
      for (let a = fromAyah; a <= lastA; a++) {
        if (self.state !== 'playing' || self.surah !== surah) return;
        let buf;
        try { buf = await loadAyahBuffer(ac, ayahAudio(surah, a, self.reciter)); }
        catch (e) { toast('تعذر تحميل التلاوة — اتأكد من الإنترنت'); return; }
        if (self.state !== 'playing' || self.surah !== surah) return;
        const off = (a === fromAyah) ? Math.min(off0, Math.max(0, buf.duration - 0.15)) : 0;
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.connect(ac.destination);
        const when = Math.max(t, ac.currentTime + 0.06);
        src.start(when, off);
        self.sources.push(src);
        const dur = buf.duration - off;
        self.timeline.push({ ayah: a, start: when, end: when + dur });
        t = when + dur;
      }
    })();
    this.timer = setInterval(() => {
      const now = ac.currentTime;
      const e = self.timeline.find(x => now >= x.start && now < x.end);
      if (e) { self.mark(e.ayah); if (onAyah) onAyah(e.ayah); }
      const last = self.timeline[self.timeline.length - 1];
      if (last && now > last.end + 0.2 && self.state === 'playing') { self.stop(); if (onDone) onDone(); }
      else self.bar(true);
    }, 250);
  },
  /* قارئ عنده ملف سورة كامل + توقيتات آية-آية (بلا فراغ بين الآيات) */
  async playFull(surah, fromAyah, offset, toAyah, onDone, onAyah, rec) {
    this.clearSources();
    const chs = await getChapters();
    const s = chs[surah - 1];
    this.surah = surah; this.state = 'playing'; this.pos = null; this.timeline = []; this.bar(true);
    const url = rec.dir + pad3(surah) + '.mp3';
    const t = await timingsSafe(rec, surah);
    let tm = t && t.complete ? t.map : null;
    let approx = false;
    if (!tm || !tm[fromAyah]) {
      tm = await estimateTimings(url, surah, s.ayat);
      approx = !!tm;
      if (tm) toast('توقيتات ' + rec.name + ' مش متاحة — التزامن تقريبي');
    }
    const first = tm ? tm[fromAyah] : null;
    const el = new Audio(url);
    el.preload = 'auto';
    el.currentTime = (first ? first.start : 0) + Math.max(0, offset || 0);
    this.el = el;
    const lastA = Math.min(s.ayat, +toAyah || s.ayat);
    if (tm) for (let a = fromAyah; a <= lastA; a++) {
      const r = tm[a];
      if (!r) continue;
      this.timeline.push({ ayah: a, start: r.start, end: r.end });
    }
    const self = this;
    try { await el.play(); } catch (e) { toast('تعذر تشغيل التلاوة — اتأكد من الإنترنت'); this.state = 'idle'; return; }
    el.onended = () => { self.stop(); if (onDone) onDone(); };
    this.timer = setInterval(() => {
      const now = el.currentTime;
      const e = self.timeline.find(x => now >= x.start && now < x.end);
      if (e) { self.mark(e.ayah); if (onAyah) onAyah(e.ayah); }
      const last = self.timeline[self.timeline.length - 1];
      if (last && now > last.end + 0.4 && self.state === 'playing') { self.stop(); if (onDone) onDone(); }
      else self.bar(true);
    }, 250);
  },
  mark(a) {
    $$('.ayah.playing').forEach(el => el.classList.remove('playing'));
    if (!a) return;
    const el = $('#ayah-' + a);
    if (el) {
      el.classList.add('playing');
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > innerHeight - 140) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  },
  bar(show) {
    const bar = $('#player-bar');
    if (!bar) return;
    bar.hidden = !show;
    const name = CHAPTERS ? CHAPTERS[this.surah - 1].name : '';
    const cur = this.timeline.find(x => this.ac && this.ac.currentTime >= x.start && this.ac.currentTime < x.end);
    const a = this.state === 'paused' && this.pos ? this.pos.ayah : (cur ? cur.ayah : this.timeline.length ? this.timeline[this.timeline.length - 1].ayah : 1);
    $('#pb-label').textContent = 'سورة ' + name + ' — آية ' + toAr(a) + (this.state === 'paused' ? ' (متوقف)' : '');
    $('#pb-toggle').textContent = this.state === 'paused' ? '▶ واصل' : '⏸ إيقاف';
  }
};


/* ---------------- ابتهالات وأدعية ---------------- */
const DUAS = [
  { id: 'd1', kind: 'quran', s: 'سورة البقرة — الآية ٢٠١',
    t: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ' },
  { id: 'd2', kind: 'quran', s: 'سورة طه — الآيات ٢٥–٢٨',
    t: 'رَبِّ اشْرَحْ لِي صَدْرِي وَيَسِّرْ لِي أَمْرِي وَاحْلُلْ عُقْدَةً مِنْ لِسَانِي يَفْقَهُوا قَوْلِي' },
  { id: 'd3', kind: 'quran', s: 'سورة آل عمران — الآية ٨',
    t: 'رَبَّنَا لَا تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِنْ لَدُنْكَ رَحْمَةً إِنَّكَ أَنْتَ الْوَهَّابُ' },
  { id: 'd4', kind: 'quran', s: 'سورة آل عمران — الآية ١٧٣',
    t: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ' },
  { id: 'd5', kind: 'quran', s: 'سورة إبراهيم — الآية ٤٠',
    t: 'رَبِّ اجْعَلْنِي مُقِيمَ الصَّلَاةِ وَمِنْ ذُرِّيَّتِي رَبَّنَا وَتَقَبَّلْ دُعَاءِ' },
  { id: 'd6', kind: 'quran', s: 'سورة الفرقان — الآية ٧٤',
    t: 'رَبَّنَا هَبْ لَنَا مِنْ أَزْوَاجِنَا وَذُرِّيَّاتِنَا قُرَّةَ أَعْيُنٍ وَاجْعَلْنَا لِلْمُتَّقِينَ إِمَامًا' },
  { id: 'd7', kind: 'quran', s: 'سورة طه — الآية ١١٤',
    t: 'رَبِّ زِدْنِي عِلْمًا' },
  { id: 'd8', kind: 'sunnah', s: 'صحيح مسلم — ٢٧٢١',
    t: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْهُدَى وَالتُّقَى وَالْعَفَافَ وَالْغِنَى' },
  { id: 'd9', kind: 'sunnah', s: 'سنن أبي داود — ١٥٢٢ (صححه الألباني)',
    t: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ' },
  { id: 'd10', kind: 'sunnah', s: 'صحيح البخاري — ٦٣٦٩',
    t: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَأَعُوذُ بِكَ مِنَ الْعَجْزِ وَالْكَسَلِ، وَأَعُوذُ بِكَ مِنَ الْجُبْنِ وَالْبُخْلِ، وَأَعُوذُ بِكَ مِنْ غَلَبَةِ الدَّيْنِ وَقَهْرِ الرِّجَالِ' },
  { id: 'd11', kind: 'sunnah', s: 'سنن الترمذي — ٢١٤٠ (صححه الألباني)',
    t: 'اللَّهُمَّ يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ' },
  { id: 'd12', kind: 'sunnah', s: 'صحيح البخاري — ٦٤٠٣، وصحيح مسلم — ٢٦٩١',
    t: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ' },
  { id: 'd13', kind: 'sunnah', s: 'سنن ابن ماجه — ٩٢٥ (صححه الألباني)',
    t: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا' }
];

const IBTIHAL_AUDIO = [
  { t: "الشيخ محمد عمران ابتهال ياعين جودى بالدموع روائع مدارس التلاوة", g: "محمد عمران", d: 384, u: "https://archive.org/download/moharram1965_gmail_032/001%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%8A%D8%A7%D8%B9%D9%8A%D9%86%20%D8%AC%D9%88%D8%AF%D9%89%20%D8%A8%D8%A7%D9%84%D8%AF%D9%85%D9%88%D8%B9%20%D8%B1%D9%88%D8%A7%D8%A6%D8%B9%20%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد الهلباوى ابتهال رمضان هل هلالة كل عام وانتم بخير-- احمد عبده ومدارس التلاوة", g: "محمد الهلباوى", d: 271, u: "https://archive.org/download/moharram1965_gmail_032/002%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%87%D9%84%D8%A8%D8%A7%D9%88%D9%89%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%B1%D9%85%D8%B6%D8%A7%D9%86%20%D9%87%D9%84%20%D9%87%D9%84%D8%A7%D9%84%D8%A9%20%D9%83%D9%84%20%D8%B9%D8%A7%D9%85%20%D9%88%D8%A7%D9%86%D8%AA%D9%85%20%D8%A8%D8%AE%D9%8A%D8%B1--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ محمد الهلباوى ابتهال با لمصطفى بلغ مقاصدنا --احمد عبده", g: "الشيخ محمد", d: 211, u: "https://archive.org/download/moharram1965_gmail_032/003%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%87%D9%84%D8%A8%D8%A7%D9%88%D9%89%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%A8%D8%A7%20%D9%84%D9%85%D8%B5%D8%B7%D9%81%D9%89%20%D8%A8%D9%84%D8%BA%20%D9%85%D9%82%D8%A7%D8%B5%D8%AF%D9%86%D8%A7%20--%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ محمد الهلباوى ابتهال ادم الصلاة على الحبيب-- احمد عبده ومدارس التلاوة", g: "الشيخ محمد", d: 727, u: "https://archive.org/download/moharram1965_gmail_032/004%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%87%D9%84%D8%A8%D8%A7%D9%88%D9%89%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%A7%D8%AF%D9%85%20%D8%A7%D9%84%D8%B5%D9%84%D8%A7%D8%A9%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D8%AD%D8%A8%D9%8A%D8%A8--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ محمد الهلبا وى -- يا غاديا نحو الحبيب عساك -- احمد عبده ومدارس التلاوة", g: "الشيخ محمد", d: 338, u: "https://archive.org/download/moharram1965_gmail_032/005%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%87%D9%84%D8%A8%D8%A7%20%D9%88%D9%89%20--%20%D9%8A%D8%A7%20%D8%BA%D8%A7%D8%AF%D9%8A%D8%A7%20%D9%86%D8%AD%D9%88%20%D8%A7%D9%84%D8%AD%D8%A8%D9%8A%D8%A8%20%D8%B9%D8%B3%D8%A7%D9%83%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عمران ابتهالات نادرة روائع احمد عبده ومدارس التلاوة", g: "محمد عمران", d: 383, u: "https://archive.org/download/moharram1965_gmail_032/006%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D9%86%D8%A7%D8%AF%D8%B1%D8%A9%20%D8%B1%D9%88%D8%A7%D8%A6%D8%B9%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى -- ادم الصلاة على الحبيب -- احمد عبده ومدارس التلاوة", g: "سيد النقشبندى", d: 1810, u: "https://archive.org/download/moharram1965_gmail_032/007%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20--%20%D8%A7%D8%AF%D9%85%20%D8%A7%D9%84%D8%B5%D9%84%D8%A7%D8%A9%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D8%AD%D8%A8%D9%8A%D8%A8%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار-- يا ال طه لنا فى حيكم قمر-- احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 762, u: "https://archive.org/download/moharram1965_gmail_032/008%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1--%20%D9%8A%D8%A7%20%D8%A7%D9%84%20%D8%B7%D9%87%20%D9%84%D9%86%D8%A7%20%D9%81%D9%89%20%D8%AD%D9%8A%D9%83%D9%85%20%D9%82%D9%85%D8%B1--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ محمد عمران النفس تبكى على الدنيا -- احمد عبده ومدارس التلاوة", g: "الشيخ محمد", d: 405, u: "https://archive.org/download/moharram1965_gmail_032/009%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D8%A7%D9%84%D9%86%D9%81%D8%B3%20%D8%AA%D8%A8%D9%83%D9%89%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D8%AF%D9%86%D9%8A%D8%A7%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ سيد النقشبندى مهجتى-- احمد عبده ومدارس التلاوة", g: "الشيخ سيد", d: 120, u: "https://archive.org/download/moharram1965_gmail_032/010%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D9%85%D9%87%D8%AC%D8%AA%D9%89--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ سيد النقشبندى عز النفس  -- احمد عبده ومدارس التلاوة", g: "الشيخ سيد", d: 279, u: "https://archive.org/download/moharram1965_gmail_032/011%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%B9%D8%B2%20%D8%A7%D9%84%D9%86%D9%81%D8%B3%20%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى سيدى يا رسول الله يا خير خلق الله -- احمد عبده ومدارس التلاوة", g: "سيد النقشبندى", d: 369, u: "https://archive.org/download/moharram1965_gmail_032/012%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%B3%D9%8A%D8%AF%D9%89%20%D9%8A%D8%A7%20%D8%B1%D8%B3%D9%88%D9%84%20%D8%A7%D9%84%D9%84%D9%87%20%D9%8A%D8%A7%20%D8%AE%D9%8A%D8%B1%20%D8%AE%D9%84%D9%82%20%D8%A7%D9%84%D9%84%D9%87%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى اشرق الكون بالهدى-- احمد عبده ومدارس التلاوة", g: "سيد النقشبندى", d: 488, u: "https://archive.org/download/moharram1965_gmail_032/013%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%A7%D8%B4%D8%B1%D9%82%20%D8%A7%D9%84%D9%83%D9%88%D9%86%20%D8%A8%D8%A7%D9%84%D9%87%D8%AF%D9%89--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محرز سليمان -- جلّ من طرّز الياسمين فوق خدّيك بالجلّنار-- احمد عبده ومداس التلاوة", g: "محرز سليمان", d: 381, u: "https://archive.org/download/moharram1965_gmail_032/014%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D8%B1%D8%B2%20%D8%B3%D9%84%D9%8A%D9%85%D8%A7%D9%86%20--%20%D8%AC%D9%84%D9%91%20%D9%85%D9%86%20%D8%B7%D8%B1%D9%91%D8%B2%20%D8%A7%D9%84%D9%8A%D8%A7%D8%B3%D9%85%D9%8A%D9%86%20%D9%81%D9%88%D9%82%20%D8%AE%D8%AF%D9%91%D9%8A%D9%83%20%D8%A8%D8%A7%D9%84%D8%AC%D9%84%D9%91%D9%86%D8%A7%D8%B1--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصر الدين طوبار فيديو نادر -- احمد عبده ومدارس التلاوة", g: "الشيخ نصر", d: 221, u: "https://archive.org/download/moharram1965_gmail_032/015%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%81%D9%8A%D8%AF%D9%8A%D9%88%20%D9%86%D8%A7%D8%AF%D8%B1%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصرالدين طوبار-- يا من -- احمد عبده ومدارس التلاوة", g: "الشيخ نصرالدين", d: 196, u: "https://archive.org/download/moharram1965_gmail_032/016%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1--%20%D9%8A%D8%A7%20%D9%85%D9%86%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ طة الفشنى -- ما شممت الورد --- احمد عبده ومدارس التلاوة", g: "طة الفشنى", d: 237, u: "https://archive.org/download/moharram1965_gmail_032/017%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B7%D8%A9%20%D8%A7%D9%84%D9%81%D8%B4%D9%86%D9%89%20--%20%D9%85%D8%A7%20%D8%B4%D9%85%D9%85%D8%AA%20%D8%A7%D9%84%D9%88%D8%B1%D8%AF%20---%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عبد القادر ابو سريع ابتهال فجر رمضان7 8 2011 -- احمد عبده ومدارس التلاوة", g: "محمد عبد", d: 1008, u: "https://archive.org/download/moharram1965_gmail_032/018%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%20%D8%A7%D9%84%D9%82%D8%A7%D8%AF%D8%B1%20%D8%A7%D8%A8%D9%88%20%D8%B3%D8%B1%D9%8A%D8%B9%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%81%D8%AC%D8%B1%20%D8%B1%D9%85%D8%B6%D8%A7%D9%867%208%202011%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "اذاعة القران الكريم  اسماء الله الحسنى -- احمد عبده ومدارس التلاوة", g: "", d: 273, u: "https://archive.org/download/moharram1965_gmail_032/019%20-%20%D8%A7%D8%B0%D8%A7%D8%B9%D8%A9%20%D8%A7%D9%84%D9%82%D8%B1%D8%A7%D9%86%20%D8%A7%D9%84%D9%83%D8%B1%D9%8A%D9%85%20%20%D8%A7%D8%B3%D9%85%D8%A7%D8%A1%20%D8%A7%D9%84%D9%84%D9%87%20%D8%A7%D9%84%D8%AD%D8%B3%D9%86%D9%89%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار انا العبد المقر-- احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 82, u: "https://archive.org/download/moharram1965_gmail_032/020%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D8%A7%D9%86%D8%A7%20%D8%A7%D9%84%D8%B9%D8%A8%D8%AF%20%D8%A7%D9%84%D9%85%D9%82%D8%B1--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار يا عالم السر-- احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 428, u: "https://archive.org/download/moharram1965_gmail_032/021%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%8A%D8%A7%20%D8%B9%D8%A7%D9%84%D9%85%20%D8%A7%D9%84%D8%B3%D8%B1--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصر الدين طوبار يا من احس بة -- احمد عبده ومدارس التلاوة", g: "الشيخ نصر", d: 341, u: "https://archive.org/download/moharram1965_gmail_032/022%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%8A%D8%A7%20%D9%85%D9%86%20%D8%A7%D8%AD%D8%B3%20%D8%A8%D8%A9%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصر الدين طوبار من غير ربى يستجيب -- احمد عبده ومدارس التلاوة", g: "الشيخ نصر", d: 414, u: "https://archive.org/download/moharram1965_gmail_032/023%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%85%D9%86%20%D8%BA%D9%8A%D8%B1%20%D8%B1%D8%A8%D9%89%20%D9%8A%D8%B3%D8%AA%D8%AC%D9%8A%D8%A8%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصر الدين طوبار يا ايها الانسان من سواك  -- احمد عبده ومدارس التلاوة", g: "الشيخ نصر", d: 1162, u: "https://archive.org/download/moharram1965_gmail_032/024%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%8A%D8%A7%20%D8%A7%D9%8A%D9%87%D8%A7%20%D8%A7%D9%84%D8%A7%D9%86%D8%B3%D8%A7%D9%86%20%D9%85%D9%86%20%D8%B3%D9%88%D8%A7%D9%83%20%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "المبتهل الشيخ نصر الدين طوبار هى بنت من -- احمد عبده ومدارس التلاوة", g: "الشيخ نصر", d: 1400, u: "https://archive.org/download/moharram1965_gmail_032/025%20-%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%87%D9%89%20%D8%A8%D9%86%D8%AA%20%D9%85%D9%86%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار سبحانك يا غفار الذنوب -- احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 264, u: "https://archive.org/download/moharram1965_gmail_032/026%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D8%B3%D8%A8%D8%AD%D8%A7%D9%86%D9%83%20%D9%8A%D8%A7%20%D8%BA%D9%81%D8%A7%D8%B1%20%D8%A7%D9%84%D8%B0%D9%86%D9%88%D8%A8%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عمران -طة صلاة الله منى -- احمد عبده ومدارس التلاوة", g: "محمد عمران", d: 140, u: "https://archive.org/download/moharram1965_gmail_032/027%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20-%D8%B7%D8%A9%20%D8%B5%D9%84%D8%A7%D8%A9%20%D8%A7%D9%84%D9%84%D9%87%20%D9%85%D9%86%D9%89%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "احمد عبده  ومدارس التلاوة  رحلتى الى الحبيب المصطفى صل الله علية وسلم ----(12-5-2014)---", g: "", d: 283, u: "https://archive.org/download/moharram1965_gmail_032/028%20-%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9%20%20%D8%B1%D8%AD%D9%84%D8%AA%D9%89%20%D8%A7%D9%84%D9%89%20%D8%A7%D9%84%D8%AD%D8%A8%D9%8A%D8%A8%20%D8%A7%D9%84%D9%85%D8%B5%D8%B7%D9%81%D9%89%20%D8%B5%D9%84%20%D8%A7%D9%84%D9%84%D9%87%20%D8%B9%D9%84%D9%8A%D8%A9%20%D9%88%D8%B3%D9%84%D9%85%20----%2812-5-2014%29---.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى ابتهال رحب الناس بالاسلام  احمد عبده ومدارس التلاوة", g: "سيد النقشبندى", d: 214, u: "https://archive.org/download/moharram1965_gmail_032/029%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%B1%D8%AD%D8%A8%20%D8%A7%D9%84%D9%86%D8%A7%D8%B3%20%D8%A8%D8%A7%D9%84%D8%A7%D8%B3%D9%84%D8%A7%D9%85%20%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عمران من روائع الابتهالات -- احمد عبده ومدارس التلاوة", g: "محمد عمران", d: 381, u: "https://archive.org/download/moharram1965_gmail_032/030%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D9%85%D9%86%20%D8%B1%D9%88%D8%A7%D8%A6%D8%B9%20%D8%A7%D9%84%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "اذان فضيلة الشيخ محمد عمران رحمة الله -- احمد عبده ومدارس التلاوة", g: "محمد عمران", d: 180, u: "https://archive.org/download/moharram1965_gmail_032/031%20-%20%D8%A7%D8%B0%D8%A7%D9%86%20%D9%81%D8%B6%D9%8A%D9%84%D8%A9%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D8%B1%D8%AD%D9%85%D8%A9%20%D8%A7%D9%84%D9%84%D9%87%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "تكبيرات العيد من اذاعة القران الكريم احمدعبده كل عام وانتم بخير -- احمد عبده ومدارس التلاوة", g: "", d: 10041, u: "https://archive.org/download/moharram1965_gmail_032/032%20-%20%D8%AA%D9%83%D8%A8%D9%8A%D8%B1%D8%A7%D8%AA%20%D8%A7%D9%84%D8%B9%D9%8A%D8%AF%20%D9%85%D9%86%20%D8%A7%D8%B0%D8%A7%D8%B9%D8%A9%20%D8%A7%D9%84%D9%82%D8%B1%D8%A7%D9%86%20%D8%A7%D9%84%D9%83%D8%B1%D9%8A%D9%85%20%D8%A7%D8%AD%D9%85%D8%AF%D8%B9%D8%A8%D8%AF%D9%87%20%D9%83%D9%84%20%D8%B9%D8%A7%D9%85%20%D9%88%D8%A7%D9%86%D8%AA%D9%85%20%D8%A8%D8%AE%D9%8A%D8%B1%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار يا ليلة القدر --احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 3170, u: "https://archive.org/download/moharram1965_gmail_032/033%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%8A%D8%A7%20%D9%84%D9%8A%D9%84%D8%A9%20%D8%A7%D9%84%D9%82%D8%AF%D8%B1%20--%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى--يا منزل الذكر فى ليلة القدر احمدعبده ومدارس التلاوة", g: "سيد النقشبندى", d: 178, u: "https://archive.org/download/moharram1965_gmail_032/034%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89--%D9%8A%D8%A7%20%D9%85%D9%86%D8%B2%D9%84%20%D8%A7%D9%84%D8%B0%D9%83%D8%B1%20%D9%81%D9%89%20%D9%84%D9%8A%D9%84%D8%A9%20%D8%A7%D9%84%D9%82%D8%AF%D8%B1%20%D8%A7%D8%AD%D9%85%D8%AF%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار-- لا اله الا الله -- احمد عبدة و مدارس التلاوة", g: "نصر الدين", d: 477, u: "https://archive.org/download/moharram1965_gmail_032/035%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1--%20%D9%84%D8%A7%20%D8%A7%D9%84%D9%87%20%D8%A7%D9%84%D8%A7%20%D8%A7%D9%84%D9%84%D9%87%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D8%A9%20%D9%88%20%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ سيد النقشبندى الهى وانت مجيب الرجاء -- احمد عبدة و مدارس التلاوة", g: "سيد النقشبندى", d: 213, u: "https://archive.org/download/moharram1965_gmail_032/036%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%A7%D9%84%D9%87%D9%89%20%D9%88%D8%A7%D9%86%D8%AA%20%D9%85%D8%AC%D9%8A%D8%A8%20%D8%A7%D9%84%D8%B1%D8%AC%D8%A7%D8%A1%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D8%A9%20%D9%88%20%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عمران يا عين جودى باالدموع روائع  -- مدارس التلاوة", g: "محمد عمران", d: 455, u: "https://archive.org/download/moharram1965_gmail_032/037%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D9%8A%D8%A7%20%D8%B9%D9%8A%D9%86%20%D8%AC%D9%88%D8%AF%D9%89%20%D8%A8%D8%A7%D8%A7%D9%84%D8%AF%D9%85%D9%88%D8%B9%20%D8%B1%D9%88%D8%A7%D8%A6%D8%B9%20%20--%20%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ محمد عمران --بجلال ذاتك أنت العليم بنا -- احمد عبده ومدارس التلاوة", g: "محمد عمران", d: 2376, u: "https://archive.org/download/moharram1965_gmail_032/038%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20--%D8%A8%D8%AC%D9%84%D8%A7%D9%84%20%D8%B0%D8%A7%D8%AA%D9%83%20%D8%A3%D9%86%D8%AA%20%D8%A7%D9%84%D8%B9%D9%84%D9%8A%D9%85%20%D8%A8%D9%86%D8%A7%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار --رباة -- احمد عبدة و مدارس التلاوة", g: "نصر الدين", d: 349, u: "https://archive.org/download/moharram1965_gmail_032/039%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20--%D8%B1%D8%A8%D8%A7%D8%A9%20--%20%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D8%A9%20%D9%88%20%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "الشيخ نصر الدين طوبار-- يارب عدت الى رحابك --احمد عبده ومدارس التلاوة", g: "نصر الدين", d: 460, u: "https://archive.org/download/moharram1965_gmail_032/040%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1--%20%D9%8A%D8%A7%D8%B1%D8%A8%20%D8%B9%D8%AF%D8%AA%20%D8%A7%D9%84%D9%89%20%D8%B1%D8%AD%D8%A7%D8%A8%D9%83%20--%D8%A7%D8%AD%D9%85%D8%AF%20%D8%B9%D8%A8%D8%AF%D9%87%20%D9%88%D9%85%D8%AF%D8%A7%D8%B1%D8%B3%20%D8%A7%D9%84%D8%AA%D9%84%D8%A7%D9%88%D8%A9.mp3", lic: 'none', item: 'moharram1965_gmail_032' },
  { t: "فى الليل يارب وفى الأسحار  الشيخ محمد عمران  جودة عالية HD", g: "محمد عمران", d: 225, u: "https://archive.org/download/20230916_20230916_0318/001%20%20-%20%D9%81%D9%89%20%D8%A7%D9%84%D9%84%D9%8A%D9%84%20%D9%8A%D8%A7%D8%B1%D8%A8%20%D9%88%D9%81%D9%89%20%D8%A7%D9%84%D8%A3%D8%B3%D8%AD%D8%A7%D8%B1%20%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%20%D8%AC%D9%88%D8%AF%D8%A9%20%D8%B9%D8%A7%D9%84%D9%8A%D8%A9%20HD.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "002  ابتهالات الشيخ محمد عمران من أروع ما يكون", g: "محمد عمران", d: 3622, u: "https://archive.org/download/20230916_20230916_0318/002%20%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D9%85%D9%86%20%D8%A3%D8%B1%D9%88%D8%B9%20%D9%85%D8%A7%20%D9%8A%D9%83%D9%88%D9%86.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "003  الشيخ محمد عمران  ابتهالات نادرة جدًا  من أحد مساجد بورسعيد 1987 _. حصريًا", g: "محمد عمران", d: 1270, u: "https://archive.org/download/20230916_20230916_0318/003%20%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D9%86%D8%A7%D8%AF%D8%B1%D8%A9%20%D8%AC%D8%AF%D9%8B%D8%A7%20%20%D9%85%D9%86%20%D8%A3%D8%AD%D8%AF%20%D9%85%D8%B3%D8%A7%D8%AC%D8%AF%20%D8%A8%D9%88%D8%B1%D8%B3%D8%B9%D9%8A%D8%AF%201987%20_.%20%D8%AD%D8%B5%D8%B1%D9%8A%D9%8B%D8%A7.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "004  ساعة من اجمل و اروع ابتهالات اذاعة القرآن الكريم - الشيخ محمد عمران - جودة عالية", g: "محمد عمران", d: 3010, u: "https://archive.org/download/20230916_20230916_0318/004%20%20%D8%B3%D8%A7%D8%B9%D8%A9%20%D9%85%D9%86%20%D8%A7%D8%AC%D9%85%D9%84%20%D9%88%20%D8%A7%D8%B1%D9%88%D8%B9%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D8%A7%D8%B0%D8%A7%D8%B9%D8%A9%20%D8%A7%D9%84%D9%82%D8%B1%D8%A2%D9%86%20%D8%A7%D9%84%D9%83%D8%B1%D9%8A%D9%85%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20-%20%D8%AC%D9%88%D8%AF%D8%A9%20%D8%B9%D8%A7%D9%84%D9%8A%D8%A9.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "005  سبحان من عنت الوجوة لوجهه - الشيخ محمد عمران - فيديو نادر عام 1993", g: "محمد عمران", d: 229, u: "https://archive.org/download/20230916_20230916_0318/005%20%20%D8%B3%D8%A8%D8%AD%D8%A7%D9%86%20%D9%85%D9%86%20%D8%B9%D9%86%D8%AA%20%D8%A7%D9%84%D9%88%D8%AC%D9%88%D8%A9%20%D9%84%D9%88%D8%AC%D9%87%D9%87%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20-%20%D9%81%D9%8A%D8%AF%D9%8A%D9%88%20%D9%86%D8%A7%D8%AF%D8%B1%20%D8%B9%D8%A7%D9%85%201993.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "006  فكم لله من لطف خفيٍّ إبتهال للشيخ محمد عمران", g: "", d: 262, u: "https://archive.org/download/20230916_20230916_0318/006%20%20%D9%81%D9%83%D9%85%20%D9%84%D9%84%D9%87%20%D9%85%D9%86%20%D9%84%D8%B7%D9%81%20%D8%AE%D9%81%D9%8A%D9%91%D9%8D%20%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "007  مناجاة وتضرع وتبتُل من الشيخ محمد عمران  ابتهالات الفجر  جودة عالية HD", g: "محمد عمران", d: 1052, u: "https://archive.org/download/20230916_20230916_0318/007%20%20%D9%85%D9%86%D8%A7%D8%AC%D8%A7%D8%A9%20%D9%88%D8%AA%D8%B6%D8%B1%D8%B9%20%D9%88%D8%AA%D8%A8%D8%AA%D9%8F%D9%84%20%D9%85%D9%86%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D8%A7%D9%84%D9%81%D8%AC%D8%B1%20%20%D8%AC%D9%88%D8%AF%D8%A9%20%D8%B9%D8%A7%D9%84%D9%8A%D8%A9%20HD.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "008  يا سلام على النوادر  فيديو للشيخ محمد عمران ابتهال نادر ياسيد الكونين عام 1993 روائع ونوادر", g: "", d: 545, u: "https://archive.org/download/20230916_20230916_0318/008%20%20%D9%8A%D8%A7%20%D8%B3%D9%84%D8%A7%D9%85%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D9%86%D9%88%D8%A7%D8%AF%D8%B1%20%20%D9%81%D9%8A%D8%AF%D9%8A%D9%88%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B9%D9%85%D8%B1%D8%A7%D9%86%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%86%D8%A7%D8%AF%D8%B1%20%D9%8A%D8%A7%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%83%D9%88%D9%86%D9%8A%D9%86%20%D8%B9%D8%A7%D9%85%201993%20%D8%B1%D9%88%D8%A7%D8%A6%D8%B9%20%D9%88%D9%86%D9%88%D8%A7%D8%AF%D8%B1.mp3", lic: 'cc', item: '20230916_20230916_0318' },
  { t: "(الشيخ سيد النقشبندى (لما بدا في الأفق نور محمد-59962575", g: "سيد النقشبندى", d: 633, u: "https://archive.org/download/54696850/%28%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%28%D9%84%D9%85%D8%A7%20%D8%A8%D8%AF%D8%A7%20%D9%81%D9%8A%20%D8%A7%D9%84%D8%A3%D9%81%D9%82%20%D9%86%D9%88%D8%B1%20%D9%85%D8%AD%D9%85%D8%AF-59962575.mp3", lic: 'none', item: '54696850' },
  { t: "(تواشيح(النّقْشبندي و محمد صدّيق المنشاوي-108664835", g: "", d: 195, u: "https://archive.org/download/54696850/%28%D8%AA%D9%88%D8%A7%D8%B4%D9%8A%D8%AD%28%D8%A7%D9%84%D9%86%D9%91%D9%82%D9%92%D8%B4%D8%A8%D9%86%D8%AF%D9%8A%20%D9%88%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B5%D8%AF%D9%91%D9%8A%D9%82%20%D8%A7%D9%84%D9%85%D9%86%D8%B4%D8%A7%D9%88%D9%8A-108664835.mp3", lic: 'none', item: '54696850' },
  { t: "Elahe تواشيح النقشبندي بدون ايقاع-91315433", g: "", d: 236, u: "https://archive.org/download/54696850/Elahe%20%D8%AA%D9%88%D8%A7%D8%B4%D9%8A%D8%AD%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A%20%D8%A8%D8%AF%D9%88%D9%86%20%D8%A7%D9%8A%D9%82%D8%A7%D8%B9-91315433.mp3", lic: 'none', item: '54696850' },
  { t: "Fajr Ramadan-Naqshabandi Ft. Trio Joubran-102050280", g: "", d: 256, u: "https://archive.org/download/54696850/Fajr%20Ramadan-Naqshabandi%20Ft.%20Trio%20Joubran-102050280.mp3", lic: 'none', item: '54696850' },
  { t: "Nasr Al-Din Tobar _ The Whale and The Spider   ابتهال الحوت والعنكبوت للشيخ نصر الدين طوبار رائع جدا-53710609", g: "", d: 1735, u: "https://archive.org/download/54696850/Nasr%20Al-Din%20Tobar%20_%20The%20Whale%20and%20The%20Spider%20%20%20%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%A7%D9%84%D8%AD%D9%88%D8%AA%20%D9%88%D8%A7%D9%84%D8%B9%D9%86%D9%83%D8%A8%D9%88%D8%AA%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D8%B1%D8%A7%D8%A6%D8%B9%20%D8%AC%D8%AF%D8%A7-53710609.mp3", lic: 'none', item: '54696850' },
  { t: "Sounds from الخميس night-608063268", g: "", d: 235, u: "https://archive.org/download/54696850/Sounds%20from%20%D8%A7%D9%84%D8%AE%D9%85%D9%8A%D8%B3%20night-608063268.mp3", lic: 'none', item: '54696850' },
  { t: "Ya Imam ar-Rusli  _  يا إمام الرسل يا سندي-78892861", g: "", d: 406, u: "https://archive.org/download/54696850/Ya%20Imam%20ar-Rusli%20%20_%20%20%D9%8A%D8%A7%20%D8%A5%D9%85%D8%A7%D9%85%20%D8%A7%D9%84%D8%B1%D8%B3%D9%84%20%D9%8A%D8%A7%20%D8%B3%D9%86%D8%AF%D9%8A-78892861.mp3", lic: 'none', item: '54696850' },
  { t: "Ya Rabbi Inn 'azhumat Dhunubi يا ربّ إن عظمت ذنوبي - Dahshan-971310880", g: "", d: 488, u: "https://archive.org/download/54696850/Ya%20Rabbi%20Inn%20%27azhumat%20Dhunubi%20%D9%8A%D8%A7%20%D8%B1%D8%A8%D9%91%20%D8%A5%D9%86%20%D8%B9%D8%B8%D9%85%D8%AA%20%D8%B0%D9%86%D9%88%D8%A8%D9%8A%20-%20Dahshan-971310880.mp3", lic: 'none', item: '54696850' },
  { t: "^^ مدح النبي بالجامع الأزهر الشريف - يا إمام الرسل-60068031", g: "", d: 265, u: "https://archive.org/download/54696850/%5E%5E%20%D9%85%D8%AF%D8%AD%20%D8%A7%D9%84%D9%86%D8%A8%D9%8A%20%D8%A8%D8%A7%D9%84%D8%AC%D8%A7%D9%85%D8%B9%20%D8%A7%D9%84%D8%A3%D8%B2%D9%87%D8%B1%20%D8%A7%D9%84%D8%B4%D8%B1%D9%8A%D9%81%20-%20%D9%8A%D8%A7%20%D8%A5%D9%85%D8%A7%D9%85%20%D8%A7%D9%84%D8%B1%D8%B3%D9%84-60068031.mp3", lic: 'none', item: '54696850' },
  { t: "_ - -رائعة إبتهال الفجر للمبتهل الشيخ نصر الدين طوبار - كاملة - YouTube-195402914", g: "نصر الدين", d: 2824, u: "https://archive.org/download/54696850/_%20-%20-%D8%B1%D8%A7%D8%A6%D8%B9%D8%A9%20%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%A7%D9%84%D9%81%D8%AC%D8%B1%20%D9%84%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20-%20%D9%83%D8%A7%D9%85%D9%84%D8%A9%20-%20YouTube-195402914.mp3", lic: 'none', item: '54696850' },
  { t: "_ تلاوة رائعة ومميزة  بمقام ناهوند - من سورة الرحمن - الشيخ محمد صديق المنشاوي-117460385", g: "محمد صديق", d: 468, u: "https://archive.org/download/54696850/_%20%D8%AA%D9%84%D8%A7%D9%88%D8%A9%20%D8%B1%D8%A7%D8%A6%D8%B9%D8%A9%20%D9%88%D9%85%D9%85%D9%8A%D8%B2%D8%A9%20%20%D8%A8%D9%85%D9%82%D8%A7%D9%85%20%D9%86%D8%A7%D9%87%D9%88%D9%86%D8%AF%20-%20%D9%85%D9%86%20%D8%B3%D9%88%D8%B1%D8%A9%20%D8%A7%D9%84%D8%B1%D8%AD%D9%85%D9%86%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%B5%D8%AF%D9%8A%D9%82%20%D8%A7%D9%84%D9%85%D9%86%D8%B4%D8%A7%D9%88%D9%8A-117460385.mp3", lic: 'none', item: '54696850' },
  { t: "أبتهال الشيخ نصر الدين طوبار ' أثناء حرب أكتوبر 1973'-187611299", g: "نصر الدين", d: 268, u: "https://archive.org/download/54696850/%D8%A3%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%27%20%D8%A3%D8%AB%D9%86%D8%A7%D8%A1%20%D8%AD%D8%B1%D8%A8%20%D8%A3%D9%83%D8%AA%D9%88%D8%A8%D8%B1%201973%27-187611299.mp3", lic: 'none', item: '54696850' },
  { t: "أبتهال نادر للشيخ نصر الدين طوبار مابين منبره والقبر قف ادبا-177985081", g: "", d: 913, u: "https://archive.org/download/54696850/%D8%A3%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%86%D8%A7%D8%AF%D8%B1%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D9%85%D8%A7%D8%A8%D9%8A%D9%86%20%D9%85%D9%86%D8%A8%D8%B1%D9%87%20%D9%88%D8%A7%D9%84%D9%82%D8%A8%D8%B1%20%D9%82%D9%81%20%D8%A7%D8%AF%D8%A8%D8%A7-177985081.mp3", lic: 'none', item: '54696850' },
  { t: "أجمل تواشيح النقشبندي-177790608", g: "", d: 1401, u: "https://archive.org/download/54696850/%D8%A3%D8%AC%D9%85%D9%84%20%D8%AA%D9%88%D8%A7%D8%B4%D9%8A%D8%AD%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-177790608.mp3", lic: 'none', item: '54696850' },
  { t: "أدم الصلاة على الحبيب - الشيخ سيد النقشبندي-61876578", g: "سيد النقشبندي", d: 407, u: "https://archive.org/download/54696850/%D8%A3%D8%AF%D9%85%20%D8%A7%D9%84%D8%B5%D9%84%D8%A7%D8%A9%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D8%AD%D8%A8%D9%8A%D8%A8%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-61876578.mp3", lic: 'none', item: '54696850' },
  { t: "أسماء الله الحسنى - الشيخ سيد النقشبندي-55752784", g: "سيد النقشبندي", d: 176, u: "https://archive.org/download/54696850/%D8%A3%D8%B3%D9%85%D8%A7%D8%A1%20%D8%A7%D9%84%D9%84%D9%87%20%D8%A7%D9%84%D8%AD%D8%B3%D9%86%D9%89%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-55752784.mp3", lic: 'none', item: '54696850' },
  { t: "أسماء الله الحسنى - مختلف - الشيخ سيد النقشبندي-62560835", g: "سيد النقشبندي", d: 176, u: "https://archive.org/download/54696850/%D8%A3%D8%B3%D9%85%D8%A7%D8%A1%20%D8%A7%D9%84%D9%84%D9%87%20%D8%A7%D9%84%D8%AD%D8%B3%D9%86%D9%89%20-%20%D9%85%D8%AE%D8%AA%D9%84%D9%81%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-62560835.mp3", lic: 'none', item: '54696850' },
  { t: "أسماء الله الحسنى -بصوت الشيخ محمد الفيومى وبطانته-99911489", g: "محمد الفيومى", d: 176, u: "https://archive.org/download/54696850/%D8%A3%D8%B3%D9%85%D8%A7%D8%A1%20%D8%A7%D9%84%D9%84%D9%87%20%D8%A7%D9%84%D8%AD%D8%B3%D9%86%D9%89%20-%D8%A8%D8%B5%D9%88%D8%AA%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%81%D9%8A%D9%88%D9%85%D9%89%20%D9%88%D8%A8%D8%B7%D8%A7%D9%86%D8%AA%D9%87-99911489.mp3", lic: 'none', item: '54696850' },
  { t: "أعظم توشيح على الإطلاق - يا أيها المختار - الشيخ طه الفشني-180855559", g: "طه الفشني", d: 2098, u: "https://archive.org/download/54696850/%D8%A3%D8%B9%D8%B8%D9%85%20%D8%AA%D9%88%D8%B4%D9%8A%D8%AD%20%D8%B9%D9%84%D9%89%20%D8%A7%D9%84%D8%A5%D8%B7%D9%84%D8%A7%D9%82%20-%20%D9%8A%D8%A7%20%D8%A3%D9%8A%D9%87%D8%A7%20%D8%A7%D9%84%D9%85%D8%AE%D8%AA%D8%A7%D8%B1%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B7%D9%87%20%D8%A7%D9%84%D9%81%D8%B4%D9%86%D9%8A-180855559.mp3", lic: 'none', item: '54696850' },
  { t: "أغيب و ذو اللطائف النقشبندي-46296367", g: "", d: 194, u: "https://archive.org/download/54696850/%D8%A3%D8%BA%D9%8A%D8%A8%20%D9%88%20%D8%B0%D9%88%20%D8%A7%D9%84%D9%84%D8%B7%D8%A7%D8%A6%D9%81%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-46296367.mp3", lic: 'none', item: '54696850' },
  { t: "أغيب وذو اللطائف لا يغيب - سيد النقشبندي-86208336", g: "", d: 194, u: "https://archive.org/download/54696850/%D8%A3%D8%BA%D9%8A%D8%A8%20%D9%88%D8%B0%D9%88%20%D8%A7%D9%84%D9%84%D8%B7%D8%A7%D8%A6%D9%81%20%D9%84%D8%A7%20%D9%8A%D8%BA%D9%8A%D8%A8%20-%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-86208336.mp3", lic: 'none', item: '54696850' },
  { t: "أغيبُ _ تواشيح النقشبندى-227182314", g: "", d: 196, u: "https://archive.org/download/54696850/%D8%A3%D8%BA%D9%8A%D8%A8%D9%8F%20_%20%D8%AA%D9%88%D8%A7%D8%B4%D9%8A%D8%AD%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89-227182314.mp3", lic: 'none', item: '54696850' },
  { t: "أقولُ أُمَّتِى - الشيخ سيِّد النقشبندى-133412180", g: "سيِّد النقشبندى", d: 427, u: "https://archive.org/download/54696850/%D8%A3%D9%82%D9%88%D9%84%D9%8F%20%D8%A3%D9%8F%D9%85%D9%91%D9%8E%D8%AA%D9%90%D9%89%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D9%91%D9%90%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89-133412180.mp3", lic: 'none', item: '54696850' },
  { t: "أمدح المُكمّل - الشيخ محمد الفيومي-321444568", g: "محمد الفيومي", d: 449, u: "https://archive.org/download/54696850/%D8%A3%D9%85%D8%AF%D8%AD%20%D8%A7%D9%84%D9%85%D9%8F%D9%83%D9%85%D9%91%D9%84%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%81%D9%8A%D9%88%D9%85%D9%8A-321444568.mp3", lic: 'none', item: '54696850' },
  { t: "أنا راضي - نصر الدين طوبار-130329301", g: "", d: 620, u: "https://archive.org/download/54696850/%D8%A3%D9%86%D8%A7%20%D8%B1%D8%A7%D8%B6%D9%8A%20-%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1-130329301.mp3", lic: 'none', item: '54696850' },
  { t: "أنتَ أنتَ الحِمَى وأنتَ الأمَانُ  - الشيخ سيد النقشبندي-103912025", g: "سيد النقشبندي", d: 171, u: "https://archive.org/download/54696850/%D8%A3%D9%86%D8%AA%D9%8E%20%D8%A3%D9%86%D8%AA%D9%8E%20%D8%A7%D9%84%D8%AD%D9%90%D9%85%D9%8E%D9%89%20%D9%88%D8%A3%D9%86%D8%AA%D9%8E%20%D8%A7%D9%84%D8%A3%D9%85%D9%8E%D8%A7%D9%86%D9%8F%20%20-%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-103912025.mp3", lic: 'none', item: '54696850' },
  { t: "أهيم على طريق الشوق وجدا -سيد النقشبندي-144309454", g: "", d: 308, u: "https://archive.org/download/54696850/%D8%A3%D9%87%D9%8A%D9%85%20%D8%B9%D9%84%D9%89%20%D8%B7%D8%B1%D9%8A%D9%82%20%D8%A7%D9%84%D8%B4%D9%88%D9%82%20%D9%88%D8%AC%D8%AF%D8%A7%20-%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-144309454.mp3", lic: 'none', item: '54696850' },
  { t: "أيها الناس ...سيد النقشبندى-19510366", g: "", d: 227, u: "https://archive.org/download/54696850/%D8%A3%D9%8A%D9%87%D8%A7%20%D8%A7%D9%84%D9%86%D8%A7%D8%B3%20...%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89-19510366.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال  - الليل اقبل والوجود سكون  -))) ‎-68588622", g: "", d: 315, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%20-%20%D8%A7%D9%84%D9%84%D9%8A%D9%84%20%D8%A7%D9%82%D8%A8%D9%84%20%D9%88%D8%A7%D9%84%D9%88%D8%AC%D9%88%D8%AF%20%D8%B3%D9%83%D9%88%D9%86%20%20-%29%29%29%20%E2%80%8E-68588622.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال -- إلهى يا سميع و يا بصير -- محمد الفيومى-341728851", g: "", d: 435, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20--%20%D8%A5%D9%84%D9%87%D9%89%20%D9%8A%D8%A7%20%D8%B3%D9%85%D9%8A%D8%B9%20%D9%88%20%D9%8A%D8%A7%20%D8%A8%D8%B5%D9%8A%D8%B1%20--%20%D9%85%D8%AD%D9%85%D8%AF%20%D8%A7%D9%84%D9%81%D9%8A%D9%88%D9%85%D9%89-341728851.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال دعاء الفجر - نصر الدين طوبار - كامل (جزء 2 ) Low-138768940", g: "", d: 1390, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%AF%D8%B9%D8%A7%D8%A1%20%D8%A7%D9%84%D9%81%D8%AC%D8%B1%20-%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20-%20%D9%83%D8%A7%D9%85%D9%84%20%28%D8%AC%D8%B2%D8%A1%202%20%29%20Low-138768940.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال رائع جداً لسيد المداحين و شيخ المبتهلين -  سيد النقشبندى رحمة الله-14108992", g: "ين", d: 3428, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%B1%D8%A7%D8%A6%D8%B9%20%D8%AC%D8%AF%D8%A7%D9%8B%20%D9%84%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%85%D8%AF%D8%A7%D8%AD%D9%8A%D9%86%20%D9%88%20%D8%B4%D9%8A%D8%AE%20%D8%A7%D9%84%D9%85%D8%A8%D8%AA%D9%87%D9%84%D9%8A%D9%86%20-%20%20%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89%20%D8%B1%D8%AD%D9%85%D8%A9%20%D8%A7%D9%84%D9%84%D9%87-14108992.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال سبحـان ربي العظيم - للشيخ نصـر الدين طوبـار-91907018", g: "", d: 475, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D8%B3%D8%A8%D8%AD%D9%80%D8%A7%D9%86%20%D8%B1%D8%A8%D9%8A%20%D8%A7%D9%84%D8%B9%D8%B8%D9%8A%D9%85%20-%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D9%80%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D9%80%D8%A7%D8%B1-91907018.mp3", lic: 'none', item: '54696850' },
  { t: "إبتهال قصدت باب الرجا-73466763", g: "", d: 196, u: "https://archive.org/download/54696850/%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%D9%82%D8%B5%D8%AF%D8%AA%20%D8%A8%D8%A7%D8%A8%20%D8%A7%D9%84%D8%B1%D8%AC%D8%A7-73466763.mp3", lic: 'none', item: '54696850' },
  { t: "إلهى ....سيد النقشبندى-19510041", g: "", d: 235, u: "https://archive.org/download/54696850/%D8%A5%D9%84%D9%87%D9%89%20....%D8%B3%D9%8A%D8%AF%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%89-19510041.mp3", lic: 'none', item: '54696850' },
  { t: "إلهي _ إبتهالات النقشبندي-54127934", g: "", d: 235, u: "https://archive.org/download/54696850/%D8%A5%D9%84%D9%87%D9%8A%20_%20%D8%A5%D8%A8%D8%AA%D9%87%D8%A7%D9%84%D8%A7%D8%AA%20%D8%A7%D9%84%D9%86%D9%82%D8%B4%D8%A8%D9%86%D8%AF%D9%8A-54127934.mp3", lic: 'none', item: '54696850' },
  { t: "إلى نُورِهِ سُبحـانَهُ أَتَوَسَّلُ.. الشيخ طه الفشنى-91630882", g: "طه الفشنى", d: 1775, u: "https://archive.org/download/54696850/%D8%A5%D9%84%D9%89%20%D9%86%D9%8F%D9%88%D8%B1%D9%90%D9%87%D9%90%20%D8%B3%D9%8F%D8%A8%D8%AD%D9%80%D8%A7%D9%86%D9%8E%D9%87%D9%8F%20%D8%A3%D9%8E%D8%AA%D9%8E%D9%88%D9%8E%D8%B3%D9%8E%D9%91%D9%84%D9%8F..%20%D8%A7%D9%84%D8%B4%D9%8A%D8%AE%20%D8%B7%D9%87%20%D8%A7%D9%84%D9%81%D8%B4%D9%86%D9%89-91630882.mp3", lic: 'none', item: '54696850' },
  { t: "ابتهال ' سبحانك يا غافر الذنوب ' نصر الدين طوبار روووعة-134421332", g: "", d: 295, u: "https://archive.org/download/54696850/%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%27%20%D8%B3%D8%A8%D8%AD%D8%A7%D9%86%D9%83%20%D9%8A%D8%A7%20%D8%BA%D8%A7%D9%81%D8%B1%20%D8%A7%D9%84%D8%B0%D9%86%D9%88%D8%A8%20%27%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1%20%D8%B1%D9%88%D9%88%D9%88%D8%B9%D8%A9-134421332.mp3", lic: 'none', item: '54696850' },
  { t: "ابتهال ' ما بين زمزم والحطيم ' للشيخ نصر الدين طوبار-169458147", g: "", d: 311, u: "https://archive.org/download/54696850/%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%27%20%D9%85%D8%A7%20%D8%A8%D9%8A%D9%86%20%D8%B2%D9%85%D8%B2%D9%85%20%D9%88%D8%A7%D9%84%D8%AD%D8%B7%D9%8A%D9%85%20%27%20%D9%84%D9%84%D8%B4%D9%8A%D8%AE%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1-169458147.mp3", lic: 'none', item: '54696850' },
  { t: "ابتهال 'حِين يُهدي الصبحُ إشراقَ سناهْ ' _ نصر الدين طوبار-78602667", g: "", d: 302, u: "https://archive.org/download/54696850/%D8%A7%D8%A8%D8%AA%D9%87%D8%A7%D9%84%20%27%D8%AD%D9%90%D9%8A%D9%86%20%D9%8A%D9%8F%D9%87%D8%AF%D9%8A%20%D8%A7%D9%84%D8%B5%D8%A8%D8%AD%D9%8F%20%D8%A5%D8%B4%D8%B1%D8%A7%D9%82%D9%8E%20%D8%B3%D9%86%D8%A7%D9%87%D9%92%20%27%20_%20%D9%86%D8%B5%D8%B1%20%D8%A7%D9%84%D8%AF%D9%8A%D9%86%20%D8%B7%D9%88%D8%A8%D8%A7%D8%B1-78602667.mp3", lic: 'none', item: '54696850' }
];

function renderIbtihalAudio() {
  const cc = $('#audio-cc-list'), op = $('#audio-open-list');
  const row = (e, clear) =>
    '<article class="dua-card audio">' +
      '<div class="rt">' + esc(e.t) + '</div>' +
      (e.g ? '<div class="rg">' + esc(e.g) + '</div>' : '') +
      '<div class="ds">' + fmtDur(e.d) + ' • ' + (clear ? 'ترخيص واضح: ملكية عامة (CC PD) • ' : 'بدون ترخيص صريح • ') +
        'أرشيف الإنترنت: ' + e.item + '</div>' +
      '<audio controls preload="none" src="' + e.u + '"></audio>' +
      '<div class="row"><button class="btn primary grow" data-ibt="' + e.u + '">اعمل فيديو بالابتهال ده</button>' +
      '<a class="btn ghost" target="_blank" rel="noopener" href="https://archive.org/details/' + e.item + '">المصدر</a></div>' +
    '</article>';
  if (cc) cc.innerHTML = IBTIHAL_AUDIO.filter(e => e.lic === 'cc').map(e => row(e, true)).join('') || '<p class="muted small">مفيش عناصر بترخيص واضح.</p>';
  if (op) op.innerHTML = IBTIHAL_AUDIO.filter(e => e.lic !== 'cc').map(e => row(e, false)).join('');
  const box = $('#view-dua');
  if (box && !box.dataset.bound) {
    box.dataset.bound = '1';
    box.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ibt]'); if (!b) return;
      const e = IBTIHAL_AUDIO.find(x => x.u === b.dataset.ibt);
      if (!e) return;
      studio.kind = 'ibtihal';
      studio.ibtihal = { u: e.u, t: e.t, g: e.g, item: e.item };
      saveStudio();
      location.hash = '#studio';
    });
  }
}

const RADIO_IBTIHALAT = [
  { id: '99693609-0fac-45bd-a1f4-2777d0fd98d3', t: "ابتهال رب الحجيج للمبتهل محمد علي جابين", g: "المبتهل محمد علي جابين", d: '2026-04-29', s: 78 },
  { id: '969995be-68b6-4f02-9cfd-74482bce9fae', t: "المبتهل محمد علي جابين ابتهال يا راحلين إلى منى", g: "المبتهل محمد علي جابين", d: '2026-04-29', s: 147 },
  { id: '7780c818-180c-4b29-9c3f-6275c4e90874', t: "الشيخ محمد علي جابين ابتهال قد أتيت ملبياً", g: "الشيخ محمد علي جابين", d: '2026-04-29', s: 150 },
  { id: 'd29da2e8-1018-485f-940c-194a9e87e582', t: "ابتهال وأذان الفجر بصوت الشيخ/ إبراهيم الاسكندرانى", g: "", d: '2025-04-08', s: 1438 },
  { id: 'bdd7cf60-e51e-466b-b7e7-3b13690c149a', t: "ابتهال وأذان الفجر بصوت الشيخ/محمدي عمار", g: "", d: '2025-04-08', s: 1011 },
  { id: 'e93c6741-4eea-44fe-a9e5-151bb74ff3e3', t: "ابتهال وأذان الفجر بصوت الشيخ/ محمد الطوخي", g: "", d: '2025-04-13', s: 1184 },
  { id: 'e94740e6-039c-4f4d-8e29-a3e8180348b7', t: "ابتهال وأذان الفجر بصوت الشيخ/  إبراهيم الاسكندراني", g: "", d: '2025-04-08', s: 946 },
  { id: '9e19953e-9c8e-4743-a3c4-dce7d895478f', t: "ابتهال وأذان الفجر بصوت الشيخ/  محمد عمران", g: "", d: '2025-04-08', s: 1053 },
  { id: '80cc5a93-5a01-4180-9706-dd44a23d3f06', t: "ابتهال وأذان الفجر بصوت الشيخ/  محمد الطوخى", g: "", d: '2025-04-08', s: 971 },
  { id: '363d09c1-9af6-40c6-a6c0-18fdfa47a528', t: "ابتهال وأذان الفجر بصوت الشيخ/  محمد الطوخى", g: "", d: '2025-04-08', s: 1102 },
  { id: '30a9837e-cce0-44a6-836f-5861deb3ae90', t: "ابتهال وأذان الفجر بصوت الشيخ/محمد الطوخى", g: "", d: '2025-04-08', s: 916 },
  { id: 'bb120900-ceea-4884-ab7f-cef122ebe0a4', t: "ابتهال الفجر بصوت الشيخ/ إسماعيل السمكري", g: "", d: '2025-04-08', s: 1037 },
  { id: '921b6311-2df2-40f3-990d-559a75f08e2a', t: "ابتهال وأذان الفجر بصوت الشيخ/ سيد عطية ندا", g: "", d: '2025-04-08', s: 1291 },
  { id: '18c28cc3-dfc3-4448-94a5-0f6ca237eff3', t: "ابتهال (ذكرى تحن لها القلوب) للشيخ/إبراهيم الاسكندرانى", g: "", d: '2025-04-08', s: 382 },
  { id: 'ce07f17d-4253-4dce-ae90-5612d1449262', t: "تواشيح (نسب شريف) للشيخ /سيد عطيه ندا", g: "", d: '2025-04-08', s: 729 },
  { id: 'b7ed4a64-5f64-499b-bacf-3adf122662c5', t: "تواشيح(هتف الطير) -النادرة- للشيخ /على محمود وبطانته", g: "", d: '2025-04-08', s: 867 },
  { id: '80fa5ceb-bf58-47ab-9565-bc1e2fcae5ca', t: "تواشيح (ياأيها المختار) للشيخ/ سيد عطية ندا وبطانته", g: "", d: '2025-04-08', s: 935 },
  { id: '881fcd24-891f-4979-96a1-b27a772a8a52', t: "تواشيح(ياأشرف الخلق والأنام) للشيخ /محمد الطوخى وبطانته", g: "", d: '2025-04-08', s: 636 },
  { id: '4b3deb7e-b70e-477f-bbd7-f04df3efcede', t: "تواشيح (نور النبى ) للشيخ/ إبراهيم الإسكندراني وبطانته", g: "", d: '2025-04-08', s: 974 },
  { id: '5bba4a0f-e173-4dce-9cce-cca4cf523acd', t: "تواشيح( ترنح يا شجر الطير) للشيخ /طه الفشني وبطانته", g: "", d: '2025-04-20', s: 976 },
  { id: 'b7097520-722a-485e-8778-334c899cd77e', t: "تواشيح (الله زاد محمدا تعظيما )للشيخ /محمد الطوخي وبطانتها", g: "", d: '2025-04-08', s: 965 },
  { id: '29827c37-febc-48ea-8c0a-74902d17f19a', t: "تواشيح( يا رسول الله يا رمز السلام )للشيخ/ محمد الفيومي وبطانته", g: "", d: '2025-04-08', s: 899 },
  { id: '7eccc9a3-7286-440e-8756-0b7a67f5c946', t: "إبتهال (لا إله إلا الله وحده )للشيخ /نصر الدين طوبار", g: "", d: '2025-04-08', s: 832 },
  { id: '15819150-90c7-4761-a020-bf3f44a986a3', t: "ابتهال وأذان الفجر للشيخ /محمد عمران", g: "", d: '2025-04-08', s: 1218 },
  { id: 'aa34a4ec-edee-4e49-875b-5e783e1058ad', t: "ابتهال وأذان الفجر للشيخ /عبد الرازق الجندالى", g: "", d: '2025-04-08', s: 1054 },
  { id: '74665880-0867-41a0-8b30-bdf7cd0e7072', t: "ابتهال وأذان الفجر للشيخ/نصر الدين طوبار", g: "", d: '2025-04-08', s: 1097 },
  { id: '02c2b477-c2fc-47b8-bb8b-bba78f16b89f', t: "ابتهال( وافى ربيع ) للشيخ/سيد النقشبندى", g: "", d: '2025-04-08', s: 725 },
  { id: '61f8665b-828a-4b8d-9982-4d47dfd54a6e', t: "ابتهال (الى نوره سبحانه أتوسل) للشيخ/سيد محمد حسن", g: "", d: '2025-04-08', s: 877 },
  { id: 'bfbac903-b049-406c-b532-848e1ccd5460', t: "تواشيح (يا فرحة البيد من للخير ناداها)للشيخ/ سيد عطية ندا", g: "مادة مقرؤه", d: '2025-04-08', s: 780 }
];

function fmtDur(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return toAr(m) + ':' + (s < 10 ? '٠' + toAr(s) : toAr(s));
}

function renderRadioIbtihalat() {
  const box = $('#radio-list');
  if (!box) return;
  box.innerHTML = RADIO_IBTIHALAT.map(e =>
    '<article class="dua-card radio">' +
      '<div class="rt">' + esc(e.t) + '</div>' +
      (e.g ? '<div class="rg">' + esc(e.g) + '</div>' : '') +
      '<div class="ds">' + fmtDur(e.s) + ' • ' + e.d + ' • إذاعة القرآن الكريم — وزارة الأوقاف المصرية</div>' +
      '<div class="row"><a class="btn ghost grow" target="_blank" rel="noopener" href="https://misrquran.gov.eg/episodedetails/' + e.id + '">اسمعه على الإذاعة</a></div>' +
    '</article>').join('');
}

function renderDuas() {
  const box = $('#dua-list');
  if (!box) return;
  box.innerHTML = DUAS.map(d =>
    '<article class="dua-card">' +
      '<div class="dt">' + esc(d.t) + '</div>' +
      '<div class="ds">' + (d.kind === 'quran' ? 'من القرآن — ' : 'من السنة — ') + esc(d.s) + '</div>' +
      '<div class="row"><button class="btn primary grow" data-dua="' + d.id + '">اعمل فيديو بالدعاء ده</button></div>' +
    '</article>').join('');
  renderRadioIbtihalat();
  renderIbtihalAudio();
  box.onclick = (e) => {
    const b = e.target.closest('[data-dua]'); if (!b) return;
    studio.kind = 'dua';
    studio.dua = { id: b.dataset.dua };
    saveStudio();
    location.hash = '#studio';
  };
}

/* ---- job ---- */
async function buildJob() {
  if (studio.kind === 'ayah') {
    const chs = await getChapters();
    const s = Math.min(114, Math.max(1, +studio.ayah.surah || 1));
    const sura = chs[s - 1];
    const texts = await getSurahText(s);
    let from = Math.min(Math.max(1, +studio.ayah.from || 1), sura.ayat);
    const cnt = Math.max(1, Math.min(+studio.ayahCount || 1, sura.ayat - from + 1));
    let to = Math.min(from + cnt - 1, sura.ayat);
    let tafMap = {};
    if (studio.showTafsir) { try { tafMap = await getTafsirSurah(s); } catch (e) { tafMap = {}; } }
    const segs = [];
    const rec0 = reciterById(studio.reciter);
    let tm = null;
    if (rec0.mq) {
      const t0 = await timingsSafe(rec0, s);
      tm = t0 && t0.complete ? t0.map : null;
      if (!tm) {
        tm = await estimateTimings(rec0.dir + pad3(s) + '.mp3', s, sura.ayat);
        if (tm) toast('توقيتات ' + rec0.name + ' مش متاحة — التزامن تقريبي');
      }
    }
    const recNow = reciterById(studio.reciter);
    const group = [];
    for (let a = from; a <= to; a++) {
      let aud = ayahAudio(s, a, studio.reciter);
      if (recNow.mq && tm && tm[a]) aud = { url: recNow.dir + pad3(s) + '.mp3', start: tm[a].start, end: tm[a].end };
      group.push({ a, aud, text: texts[a - 1], taf: tafMap[a] || '' });
    }
    if (group.length) {
      const gFrom = group[0].a, gTo = group[group.length - 1].a;
      segs.push({
        text: joinAyahs(group),
        top: 'سورة ' + sura.name,
        ref: 'سورة ' + sura.name + ' — ' + (gTo > gFrom ? ('الآيات ' + toAr(gFrom) + '–' + toAr(gTo)) : ('الآية ' + toAr(gFrom))),
        audio: group[0].aud,
        clips: group.map(g => g.aud),
        creditLine: 'تلاوة: ' + recNow.name + ' • النص من quran.com',
        tafsir: group.map(g => g.taf).filter(Boolean).join(' '),
        base: 'آية-' + sura.name + '-' + toAr(gFrom) + (gTo > gFrom ? '-' + toAr(gTo) : '')
      });
    }
    assignBgs(segs);
    return { segs, kind: 'ayah' };
  }
  if (studio.kind === 'ibtihal') {
    const e = IBTIHAL_AUDIO.find(x => x.u === (studio.ibtihal && studio.ibtihal.u)) || IBTIHAL_AUDIO[0];
    const segs = [{
      text: e.t,
      top: 'ابتهال',
      ref: e.g ? e.g + ' — أرشيف الإنترنت' : 'أرشيف الإنترنت',
      creditLine: 'صوت: ' + (e.g || 'غير معروف') + ' • archive.org',
      audio: e.u,
      base: 'ابتهال'
    }];
    assignBgs(segs);
    return { segs, kind: 'ibtihal' };
  }
  if (studio.kind === 'dua') {
    const d = DUAS.find(x => x.id === (studio.dua && studio.dua.id)) || DUAS[0];
    const segs = [{
      text: d.t,
      top: d.kind === 'quran' ? 'دعاء من القرآن' : 'دعاء من السنة',
      ref: d.s,
      creditLine: 'المصدر: ' + d.s,
      audio: null,
      base: 'دعاء-' + d.id
    }];
    assignBgs(segs);
    return { segs, kind: 'dua' };
  }
  const key = studio.hadith.key;
  const b = await getBook(key);
  const h = b.items.find(x => x.n === +studio.hadith.num) || b.items[0];
  const hsegs = [{
      text: h.t,
      top: b.chapters[h.b] || b.name,
      ref: b.name + ' — حديث ' + toAr(h.n),
      grade: gradeLine(h.g),
      creditLine: 'المصدر: ' + b.name + ' • sunnah.com',
      audio: null,
      base: 'حديث-' + bookMeta(key).short + '-' + toAr(h.n)
    }];
  assignBgs(hsegs);
  return { kind: 'hadith', segs: hsegs };
}

async function chooseMime() {
  if (!window.MediaRecorder) return { mime: '', ext: 'webm' };
  const probe = async (m) => {
    if (!MediaRecorder.isTypeSupported(m)) return null;
    try {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      const x = cv.getContext('2d');
      const st = cv.captureStream(15);
      const r = new MediaRecorder(st, { mimeType: m });
      let bytes = 0;
      r.ondataavailable = e => { bytes += (e.data && e.data.size) || 0; };
      const stopped = new Promise(res => { r.onstop = res; });
      r.start();
      for (let i = 0; i < 4; i++) {
        x.fillStyle = i % 2 ? '#123' : '#2a4';
        x.fillRect(0, 0, 128, 128);
        await new Promise(z => setTimeout(z, 70));
      }
      r.stop(); await stopped;
      st.getTracks().forEach(t => t.stop());
      return { asked: m, actual: r.mimeType || '', bytes };
    } catch (e) { return null; }
  };
  const mp4 = await probe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
  if (mp4 && /avc1/.test(mp4.actual) && mp4.bytes > 500)
    return { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' };
  for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
    const w = await probe(m);
    if (w && /webm/.test(w.actual) && w.bytes > 200) return { mime: m, ext: 'webm' };
  }
  return { mime: '', ext: 'webm' };
}

let busy = false;
let bgLoopTimer = null;
function stopBgLoop() { if (bgLoopTimer) { clearInterval(bgLoopTimer); bgLoopTimer = null; } }
let studioPos = null;
let pauseRequested = false;

async function runStudio(record, resumeFrom) {
  if (busy) return;
  busy = true;
  const canvas = $('#canvas'), ctx = canvas.getContext('2d');
  const status = $('#export-status'), done = $('#export-done');
  const btnPreview = $('#btn-preview'), btnResume = $('#btn-resume');
  const setStatus = (html) => { status.hidden = false; status.innerHTML = html; };
  const setProgress = (p) => {
    const bar = status.querySelector('.progress i');
    if (bar) bar.style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + '%';
  };
  if (record) { done.hidden = true; exportFile = null; studioPos = null; btnResume.hidden = true; }
  pauseRequested = false;
  btnPreview.textContent = record ? 'بيتصدّر…' : 'إيقاف مؤقت';
  try {
    const job = await buildJob();
    await preloadJobBgs(job);
    const { W, H } = dims();
    canvas.width = W; canvas.height = H;
    const L = layoutBox(W, H);
    try { await document.fonts.load('700 100px Amiri'); await document.fonts.load('400 100px CairoUI'); } catch (e) {}
    const startSize = Math.round((+studio.fontSize || Math.round(W * 0.085)) * (+studio.ayahScale || 100) / 100);
    const minSize = Math.round(W * 0.040);

    const pages = [];
    for (const seg of job.segs) {
      const fit = fitText(ctx, seg.text, L, startSize, minSize);
      let pgs;
      if (fit) pgs = [{ lines: fit.lines, size: fit.size, lh: fit.lh }];
      else { const pg = paginate(ctx, seg.text, L, minSize); pgs = pg.pages.map(lines => ({ lines, size: minSize, lh: pg.lh })); }
      pgs.forEach((p, i) => pages.push(Object.assign({}, p, { seg, part: i + 1, parts: pgs.length })));
    }

    const ac = await ensureAudio();
    for (let i = 0; i < job.segs.length; i++) {
      const seg = job.segs[i];
      if (seg.audio) {
        setStatus('بنزّل التلاوة ' + toAr(i + 1) + ' من ' + toAr(job.segs.length) + '…' +
          '<div class="progress"><i style="width:' + Math.round((i / Math.max(1, job.segs.length)) * 100) + '%"></i></div>');
        const clips = Array.isArray(seg.clips) ? seg.clips : [seg.audio];
        seg.buffers = [];
        let total = 0;
        for (const cl of clips) {
          const isRange = typeof cl === 'object';
          const buf = await loadAyahBuffer(ac, isRange ? cl.url : cl);
          const d = isRange ? Math.max(0.5, cl.end - cl.start) : buf.duration;
          seg.buffers.push({ buf, base: isRange ? cl.start : 0, dur: d });
          total += d;
        }
        seg.duration = Math.max(1, total);
      } else {
        seg.duration = Math.min(30, Math.max(6, seg.text.length * 0.075));
      }
    }
    const lastSeg = job.segs[job.segs.length - 1] || {};
    const creditSeg = {
      credit: true, duration: 2, text: '', top: '', ref: '', bg: lastSeg.bg || studio.bg,
      creditTitle: 'شكرًا للمشاهدة',
      creditBody: job.kind === 'ayah' ? 'النص والتلاوة من Quran Foundation / quran.com'
        : job.kind === 'dua' ? 'الدعاء من ' + (lastSeg.ref || '')
        : job.kind === 'ibtihal' ? 'الصوت من أرشيف الإنترنت (archive.org)'
        : 'نص الحديث من sunnah.com',
      creditSub: job.kind === 'ayah' ? 'تلاوة: ' + reciterById(studio.reciter).name : ''
    };
    job.segs.push(creditSeg);
    pages.push({ seg: creditSeg, lines: [], size: 40, lh: 60, part: 1, parts: 1 });

    for (const seg of job.segs) {
      const n = pages.filter(p => p.seg === seg).length || 1;
      seg.perPage = seg.duration / n;
    }

    let startIdx = 0, startOffset = 0;
    if (resumeFrom && job.segs[resumeFrom.segIndex]) {
      startIdx = resumeFrom.segIndex;
      startOffset = Math.max(0, resumeFrom.offset || 0);
    }

    const hasAudio = job.segs.some(s => s.buffer);
    let dest = null, rec = null, chunks = [], stream = null, mime = '';
    if (record) {
      if (!window.MediaRecorder) throw new Error('المتصفح مش بيدعم تسجيل الفيديو');
      const chosen = await chooseMime();
      mime = chosen.mime;
      stream = canvas.captureStream(30);
      if (hasAudio) {
        dest = ac.createMediaStreamDestination();
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      }
      const opts = mime ? { mimeType: mime, videoBitsPerSecond: 8000000, audioBitsPerSecond: 128000 } : {};
      rec = new MediaRecorder(stream, opts);
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onerror = e => console.error('MediaRecorder error', e);
    }
    const stopped = new Promise(res => { if (rec) rec.onstop = res; else res(); });
    if (rec) rec.start(1000);

    const startAt = ac.currentTime + 0.3;
    let t = startAt;
    const sources = [];
    for (let i = startIdx; i < job.segs.length; i++) {
      const seg = job.segs[i];
      const segPages = pages.filter(p => p.seg === seg);
      const off = i === startIdx ? Math.min(startOffset, Math.max(0, seg.duration - 0.25)) : 0;
      const segDur = seg.duration - off;
      if (seg.buffers && seg.buffers.length) {
        let at = t;
        for (const b of seg.buffers) {
          const src = ac.createBufferSource();
          src.buffer = b.buf;
          if (dest) src.connect(dest);
          src.connect(ac.destination);
          const skip = Math.min(off, Math.max(0, b.dur - 0.2));
          const play = Math.max(0.2, b.dur - skip);
          src.start(at + skip, b.base + skip, play);
          sources.push(src);
          at += b.dur;
        }
      }
      let acc = t;
      segPages.forEach(p => { const d = segDur / segPages.length; p.start = acc; p.end = acc + d; acc = p.end; });
      seg.start = t; seg.end = t + segDur;
      t = seg.end;
    }
    const endAt = t;
    setStatus((record ? 'بنسجّل الفيديو… ' : 'معاينة… ') + '<div class="progress"><i></i></div>');

    let stoppedMid = false;
    let lastPage = null, fadeFrom = null, fadeStart = 0;
    await new Promise(resolve => {
      const iv = setInterval(() => {
        if (pauseRequested && !record) { stoppedMid = true; clearInterval(iv); resolve(); return; }
        const now = ac.currentTime;
        if (now >= endAt) { clearInterval(iv); resolve(); return; }
        const page = pages.find(p => now >= p.start && now < p.end) || pages[pages.length - 1];
        const prog = (now - page.start) / Math.max(0.001, page.end - page.start);
        if (page !== lastPage) { fadeFrom = lastPage ? lastPage.seg.bg : null; fadeStart = now; lastPage = page; }
        const fade = (fadeFrom && fadeFrom !== page.seg.bg)
          ? { from: fadeFrom, alpha: Math.min(1, (now - fadeStart) / 0.7) } : null;
        drawPage(ctx, W, H, page, prog, fade);
        setProgress((now - startAt) / (endAt - startAt));
        studioPos = { segIndex: job.segs.indexOf(page.seg), offset: Math.max(0, now - page.seg.start) };
      }, 40);
    });
    sources.forEach(s => { try { s.stop(); } catch (e) {} });

    if (record) {
      rec.stop();
      await stopped;
      const type = (rec && rec.mimeType) || mime || 'video/webm';
      const blob = new Blob(chunks, { type });
      const ext = (/mp4/.test(type) && /avc1/.test(type)) ? 'mp4' : 'webm';
      const name = job.segs[0].base + '-' + W + 'x' + H + '.' + ext;
      if (!blob.size) throw new Error('التسجيل خرج فاضي — جرب تاني أو اقفل التطبيقات التانية');
      exportFile = new File([blob], name, { type });
      const url = URL.createObjectURL(blob);
      $('#export-download').href = url;
      $('#export-download').download = name;
      $('#export-info').innerHTML =
        'الاسم: <b>' + esc(name) + '</b><br>' +
        'الحجم: ' + (blob.size / 1048576).toFixed(1) + ' ميجا • المدة: ' + toAr(Math.round(endAt - startAt)) + ' ثانية • النوع: ' + ext.toUpperCase() +
        (ext === 'webm' ? '<br>تليفونك مش بيدعم mp4 (H.264) في التسجيل، فالفيديو webm — يشتغل على يوتيوب وتيك توك وفيسبوك.' : '');
      done.hidden = false;
      const oldShare = $('#export-share');
      if (oldShare) oldShare.remove();
      if (navigator.canShare && navigator.canShare({ files: [exportFile] })) {
        const b = document.createElement('button');
        b.id = 'export-share'; b.className = 'btn wide'; b.textContent = 'شارك الفيديو';
        b.onclick = () => navigator.share({ files: [exportFile], title: name }).catch(() => {});
        done.appendChild(b);
      }
      status.hidden = true;
      toast('الفيديو جاهز — دوس «احفظ الفيديو»');
    } else {
      status.hidden = true;
      if (stoppedMid && studioPos) { btnResume.hidden = false; toast('اتوقف — دوس «واصل» تكمّل من نفس المكان', 3500); }
      else { studioPos = null; btnResume.hidden = true; toast('خلاص المعاينة'); }
    }
  } catch (e) {
    console.error(e);
    setStatus('<b>حصل خطأ:</b> ' + esc(e.message || e) + '<div class="progress"><i></i></div>');
  } finally {
    busy = false;
    btnPreview.textContent = 'معاينة بالصوت';
  }
}

/* ---- studio UI ---- */
function updateDuration() {
  const el = $('#st-duration');
  if (!el) return;
  let secs = 0;
  if (studio.kind === 'ayah') {
    const s = +studio.ayah.surah || 1;
    const from = +studio.ayah.from || 1;
    const cnt = Math.max(1, +studio.ayahCount || 1);
    const texts = SURAH_TEXT[s];
    if (texts) {
      for (let a = from; a < from + cnt && a <= texts.length; a++) secs += Math.max(4, (texts[a - 1] || '').length * 0.085);
    } else secs = cnt * 6;
  } else if (studio.kind === 'dua') {
    const d = DUAS.find(x => x.id === (studio.dua && studio.dua.id)) || DUAS[0];
    secs = Math.max(6, d.t.length * 0.085);
  } else secs = 12;
  secs += 2;
  const m = Math.floor(secs / 60), r = Math.round(secs % 60);
  el.textContent = 'المدة التقديرية: حوالي ' + (m ? toAr(m) + ' دقيقة و' : '') + toAr(r) + ' ثانية (بتتحسب بالظبط بعد تحميل التلاوة)';
}
function initStudio() {
  loadStudio();
  const surahSel = $('#st-surah');
  const bookSel = $('#st-book');
  $('#st-reciter').innerHTML = RECITERS.map(r => '<option value="' + r.id + '">' + r.name + '</option>').join('');
  $('#st-reciter').value = String(studio.reciter);
  bookSel.innerHTML = BOOKS.map(b => '<option value="' + b.key + '">' + b.name + '</option>').join('');
  bookSel.value = studio.hadith.key;
  $('#st-footer').value = studio.footer || '';
  $('#st-ayah-from').value = studio.ayah.from;

  getChapters().then(chs => {
    surahSel.innerHTML = chs.map(s => '<option value="' + s.n + '">' + toAr(s.n) + '. سورة ' + s.name + '</option>').join('');
    surahSel.value = studio.ayah.surah;
  }).catch(e => toast(e.message));

  const swWrap = $('#bg-swatches');
  swWrap.innerHTML = BGS.map(b => {
    const on = studio.bg === b.id ? ' on' : '';
    if (b.thumb) return '<button class="sw ph' + on + '" data-bg="' + b.id + '" title="' + b.name + '">' +
      '<img src="' + b.thumb + '" alt="' + b.name + '" loading="lazy">' +
      (b.vid ? '<span class="vb">▶</span>' : '') + '<i>' + b.name + '</i></button>';
    if (b.id === 'none') return '<button class="sw none' + on + '" data-bg="none" title="بدون خلفية">⊘<i>بدون</i></button>';
    return '<button class="sw' + on + '" data-bg="' + b.id + '" title="' + b.name + '" style="background:linear-gradient(135deg,' +
      b.c1 + ',' + b.c2 + ')"><i>' + b.name + '</i></button>';
  }).join('');
  swWrap.onclick = async (e) => {
    const b = e.target.closest('[data-bg]'); if (!b) return;
    studio.bg = b.dataset.bg; bgImage = null; studio.img = null;
    $$('#bg-swatches .sw').forEach(x => x.classList.toggle('on', x === b));
    $('#bg-clear').hidden = true;
    if (PHOTO_DEFS.some(p => p.id === studio.bg)) await loadPhoto(studio.bg);
    if (videoById(studio.bg)) {
      const v = await loadVideo(studio.bg);
      if (v) { try { v.currentTime = 0; await v.play(); } catch (e) {} }
    }
    saveStudio(); refreshPreview();
  };
  $('#bg-upload').onclick = () => $('#bg-file').click();
  $('#bg-file').onchange = (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => { bgImage = img; $('#bg-clear').hidden = false; refreshPreview(); toast('اتظبطت الخلفية'); };
    img.onerror = () => toast('الصورة مش فتحت');
    img.src = URL.createObjectURL(f);
  };
  $('#bg-clear').onclick = () => { bgImage = null; $('#bg-clear').hidden = true; refreshPreview(); };

  const segBind = (sel, key) => {
    $$(sel + ' .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset[key] === studio[key]);
      btn.onclick = () => {
        studio[key] = btn.dataset[key];
        $$(sel + ' .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        saveStudio(); refreshPreview();
      };
    });
  };
  segBind('#size-seg', 'size');
  segBind('#font-seg', 'font');
  $$('#kind-seg .seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.kind === studio.kind);
    btn.onclick = () => {
      studio.kind = btn.dataset.kind;
      $$('#kind-seg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      $('#src-ayah').hidden = studio.kind !== 'ayah';
      $('#src-hadith').hidden = studio.kind !== 'hadith';
      const sd = $('#src-dua'); if (sd) sd.hidden = studio.kind !== 'dua';
      saveStudio(); refreshPreview(); updateDuration();
    };
  });
  $('#src-ayah').hidden = studio.kind !== 'ayah';
  $('#src-hadith').hidden = studio.kind !== 'hadith';
  const srcDua = $('#src-dua'); if (srcDua) srcDua.hidden = studio.kind !== 'dua';

  const ayahMax = async () => {
    try {
      const chs = await getChapters();
      const sura = chs[Math.min(114, Math.max(1, +studio.ayah.surah || 1)) - 1];
      const from = Math.max(1, +studio.ayah.from || 1);
      return Math.max(1, (sura ? sura.ayat : 300) - from + 1);
    } catch (e) { return 300; }
  };
  const setCount = async (v, warn) => {
    const max = await ayahMax();
    const want = +v || 1;
    const val = Math.max(1, Math.min(max, want));
    studio.ayahCount = val;
    const ci = $('#st-ayah-count'); if (ci) ci.value = String(val);
    saveStudio(); refreshPreview(); updateDuration();
    if (warn && want > max) toast('من الآية دي لآخر السورة ' + toAr(max) + ' آية بس');
  };
  surahSel.onchange = () => { studio.ayah.surah = +surahSel.value; studio.ayah.from = 1; studio.ayah.to = 1; $('#st-ayah-from').value = 1; saveStudio(); setCount(studio.ayahCount, true); };
  $('#st-ayah-from').onchange = (e) => { studio.ayah.from = +e.target.value || 1; saveStudio(); setCount(studio.ayahCount, true); };
  const bumpCount = (d) => setCount(Math.max(1, +studio.ayahCount || 1) + d, true);
  const plusB = $('#st-ayah-plus'); if (plusB) plusB.onclick = () => bumpCount(1);
  const minusB = $('#st-ayah-minus'); if (minusB) minusB.onclick = () => bumpCount(-1);
  const cntInp = $('#st-ayah-count');
  if (cntInp) {
    cntInp.value = String(studio.ayahCount || 1);
    cntInp.oninput = (e) => {
      studio.ayahCount = Math.max(1, +e.target.value || 1); saveStudio(); updateDuration();
    };
    cntInp.onchange = (e) => setCount(e.target.value, true);
  }
  const allBtn = $('#st-ayah-all');
  if (allBtn) allBtn.onclick = async () => {
    try {
      const chs = await getChapters();
      const sura = chs[(+studio.ayah.surah || 1) - 1];
      const from = Math.max(1, +studio.ayah.from || 1);
      studio.ayahCount = Math.max(1, sura.ayat - from + 1);
      if (cntInp) cntInp.value = String(studio.ayahCount);
      saveStudio(); refreshPreview(); updateDuration();
      toast('من الآية ' + toAr(from) + ' لآخر السورة: ' + toAr(studio.ayahCount) + ' آية');
    } catch (e) { toast(e.message || 'حصل خطأ'); }
  };
  const rotWrap = $('#rot-seg');
  if (rotWrap) {
    $$('#rot-seg .seg-btn').forEach(b => {
      b.classList.toggle('active', (b.dataset.rot === '1') === (studio.rotate !== false));
      b.onclick = () => {
        studio.rotate = b.dataset.rot === '1';
        $$('#rot-seg .seg-btn').forEach(x => x.classList.toggle('active', x === b));
        saveStudio(); refreshPreview();
      };
    });
  }
  $$('#tafsir-seg .seg-btn').forEach(b => {
    b.classList.toggle('active', (b.dataset.taf === '1') === !!studio.showTafsir);
    b.onclick = () => {
      studio.showTafsir = b.dataset.taf === '1';
      $$('#tafsir-seg .seg-btn').forEach(x => x.classList.toggle('active', x === b));
      saveStudio(); refreshPreview();
    };
  });
  $('#st-reciter').onchange = (e) => { studio.reciter = +e.target.value; saveStudio(); };
  bookSel.onchange = (e) => { studio.hadith.key = e.target.value; saveStudio(); };
  $('#st-footer').oninput = (e) => { studio.footer = e.target.value; saveStudio(); };
  const applySizes = () => {
    const a = +studio.ayahScale || 100, t = +studio.tafsirScale || 100;
    $('#font-size').value = String(a);
    $('#tafsir-size').value = String(t);
    $('#fs-val').textContent = a === 100 ? 'تلقائي' : toAr(a) + '٪';
    $('#ts-val').textContent = t === 100 ? 'تلقائي' : toAr(t) + '٪';
  };
  const setScale = (key, val) => {
    const v = Math.max(50, Math.min(200, Math.round(val / 5) * 5));
    if (key === 'ayah') studio.ayahScale = v; else studio.tafsirScale = v;
    applySizes(); saveStudio(); refreshPreview();
  };
  $('#font-size').oninput = (e) => setScale('ayah', +e.target.value);
  $('#tafsir-size').oninput = (e) => setScale('tafsir', +e.target.value);
  $$('.sz').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.target;
      const cur = key === 'ayah' ? (+studio.ayahScale || 100) : (+studio.tafsirScale || 100);
      setScale(key, cur + (+b.dataset.sizeStep));
    };
  });
  $('#size-auto').onclick = () => {
    studio.ayahScale = 100; studio.tafsirScale = 100; studio.fontSize = 0;
    applySizes(); saveStudio(); refreshPreview(); toast('رجعت للأحجام التلقائية');
  };
  applySizes();

  const pickDua = $('#st-pick-dua');
  if (pickDua) pickDua.onclick = () => { location.hash = '#dua'; toast('دوس على الدعاء اللي عايزه'); };
  const duaBox = $('#st-dua-picked');
  if (duaBox) {
    const d = DUAS.find(x => x.id === (studio.dua && studio.dua.id)) || DUAS[0];
    duaBox.textContent = d.t.slice(0, 90) + (d.t.length > 90 ? '…' : '') + ' — ' + d.s;
    duaBox.classList.add('has');
  }
  $('#st-pick-hadith').onclick = () => {
    studio.hadith.key = bookSel.value;
    location.hash = '#book/' + bookSel.value;
    toast('دوس على الحديث اللي عايزه');
  };
  updatePickedHadith();

  updateDuration();
  $('#btn-preview').onclick = () => {
    if (busy) { pauseRequested = true; return; }
    runStudio(false);
  };
  $('#btn-resume').onclick = () => { if (studioPos) runStudio(false, studioPos); };
  $('#btn-export').onclick = () => runStudio(true);
  $('#export-download').onclick = () => {
    const name = exportFile ? exportFile.name : '';
    setTimeout(() => toast('اتحفظ في التنزيلات باسم ' + name, 6000), 300);
  };

  refreshPreview();
}

async function updatePickedHadith() {
  const box = $('#st-hadith-picked');
  if (!studio.hadith.key || !studio.hadith.num) { box.textContent = 'لم تختار حديثًا بعد'; box.classList.remove('has'); return; }
  const meta = bookMeta(studio.hadith.key);
  box.textContent = (meta ? meta.name : '') + ' — حديث ' + toAr(studio.hadith.num);
  box.classList.add('has');
}

async function refreshPreview() {
  if (busy) return;
  const canvas = $('#canvas'), ctx = canvas.getContext('2d');
  const { W, H } = dims();
  canvas.width = W; canvas.height = H;
  const L = layoutBox(W, H);
  try { await document.fonts.load('700 100px Amiri'); await document.fonts.load('400 100px CairoUI'); } catch (e) {}
  const startSize = Math.round((+studio.fontSize || Math.round(W * 0.085)) * (+studio.ayahScale || 100) / 100);
  const minSize = Math.round(W * 0.040);
  let seg;
  try {
    if (studio.kind === 'ayah') {
      const chs = await getChapters();
      const s = Math.min(114, Math.max(1, +studio.ayah.surah || 1));
      const sura = chs[s - 1];
      const a = Math.min(Math.max(1, +studio.ayah.from || 1), sura.ayat);
      const texts = await getSurahText(s);
      const cntP = Math.max(1, Math.min(+studio.ayahCount || 1, sura.ayat - a + 1));
      const toP = a + cntP - 1;
      let taf = '';
      if (studio.showTafsir) {
        try { const m = await getTafsirSurah(s); for (let x = a; x <= toP; x++) taf += ' ' + (m[x] || ''); } catch (e) { taf = ''; }
      }
      const pitems = [];
      for (let x = a; x <= toP; x++) pitems.push({ a: x, text: texts[x - 1] });
      const ptext = joinAyahs(pitems);
      seg = { text: ptext, tafsir: cleanText(taf), top: 'سورة ' + sura.name,
        ref: 'سورة ' + sura.name + ' — ' + (toP > a ? ('الآيات ' + toAr(a) + '–' + toAr(toP)) : ('الآية ' + toAr(a))), bg: firstBg() };
    } else if (studio.kind === 'ibtihal') {
      const e = IBTIHAL_AUDIO.find(x => x.u === (studio.ibtihal && studio.ibtihal.u)) || IBTIHAL_AUDIO[0];
      seg = { text: e.t, top: 'ابتهال', ref: e.g || 'أرشيف الإنترنت', bg: studio.bg };
    } else if (studio.kind === 'dua') {
      const d = DUAS.find(x => x.id === (studio.dua && studio.dua.id)) || DUAS[0];
      seg = { text: cleanText(d.t), top: d.kind === 'quran' ? 'دعاء من القرآن' : 'دعاء من السنة', ref: d.s, bg: studio.bg };
    } else {
      const b = await getBook(studio.hadith.key).catch(() => null);
      const h = b && (b.items.find(x => x.n === +studio.hadith.num) || b.items[0]);
      seg = h ? { text: cleanText(h.t), top: b.chapters[h.b] || b.name, ref: b.name + ' — حديث ' + toAr(h.n), grade: gradeLine(h.g), bg: studio.bg }
              : { text: 'حديث', top: 'اختيار حديث', ref: '', bg: studio.bg };
    }
  } catch (e) {
    seg = { text: 'تعذر تحميل البيانات — اتأكد من الإنترنت', top: '', ref: '' };
  }
  const fit = fitText(ctx, seg.text, L, startSize, minSize);
  let page;
  if (fit) page = { lines: fit.lines, size: fit.size, lh: fit.lh, seg, part: 1, parts: 1 };
  else { const pg = paginate(ctx, seg.text, L, minSize); page = { lines: pg.pages[0], size: minSize, lh: pg.lh, seg, part: 1, parts: pg.pages.length }; }
  drawPage(ctx, W, H, page, 0);
  if (page.seg && videoById(page.seg.bg)) {
    stopBgLoop();
    bgLoopTimer = setInterval(() => {
      if (busy) return;
      try { drawPage(ctx, W, H, page, 0); } catch (e) {}
    }, 45);
  } else stopBgLoop();
  updatePickedHadith();
}

/* ---------------- المظهر (الثيم) ---------------- */
const ACCENTS = {
  gold:     { r: 217, g: 184, b: 98,  hex: '#d9b862' },
  deepgold: { r: 168, g: 130, b: 58,  hex: '#a8823a' },
  green:    { r: 106, g: 205, b: 150, hex: '#6acd96' }
};
const THEMES = {
  dark:  { mode: 'dark',  accent: 'gold',     name: 'داكن' },
  light: { mode: 'light', accent: 'deepgold', name: 'أبيض' },
  green: { mode: 'dark',  accent: 'green',    name: 'أخضر' }
};
let THEME = { id: 'light' };
const themeDef = () => THEMES[THEME.id] || THEMES.dark;
const accentHex = () => ACCENTS[themeDef().accent].hex;
const accentRgb = (a) => { const c = ACCENTS[themeDef().accent]; return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')'; };
function loadTheme() {
  try {
    const t = localStorage.getItem('noor-theme') || '';
    if (THEMES[t]) THEME.id = t;
  } catch (e) {}
}
function saveTheme() { try { localStorage.setItem('noor-theme', THEME.id); } catch (e) {} }
function redrawAll() {
  try { if (typeof DAILY !== 'undefined' && DAILY && typeof drawPreview === 'function') drawPreview(); } catch (e) {}
  try {
    const vs = document.getElementById('view-studio');
    if (vs && vs.classList.contains('active') && typeof refreshPreview === 'function' && document.getElementById('canvas')) refreshPreview();
  } catch (e) {}
}
function applyTheme() {
  const d = themeDef();
  const c = ACCENTS[d.accent];
  const root = document.documentElement;
  root.setAttribute('data-theme', d.mode);
  root.setAttribute('data-accent', THEME.id);
  root.style.setProperty('--gold', c.hex);
  root.style.setProperty('--gold-2', 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',.72)');
  root.style.setProperty('--gold-rgb', c.r + ',' + c.g + ',' + c.b);
  const box = $('#theme-swatches');
  if (box) $$('#theme-swatches [data-theme]').forEach(b => b.classList.toggle('active', b.dataset.theme === THEME.id));
  const tt = $('#theme-toggle');
  if (tt) tt.textContent = d.mode === 'light' ? '☾' : '☀';
}
function setTheme(id) { if (!THEMES[id]) return; THEME.id = id; saveTheme(); applyTheme(); redrawAll(); }

/* ---------------- الأذكار ---------------- */
/* أذكار الصباح والمساء — من «حصن المسلم» للقحطاني عبر hisnmuslim.com (نفس النص بدون تعديل) */
const ADHKAR_DATA = [{"id": 75, "text": "أَعُوذُ بِاللَّهِ مِنَ الشَّيطَانِ الرَّجِيمِ ﴿اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ الْحَيُّ الْقَيُّومُ لاَ تَأْخُذُهُ سِنَةٌ وَلاَ نَوْمٌ لَّهُ مَا فِي السَّمَوَاتِ وَمَا فِي الأَرْضِ مَن ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلاَّ بِإِذْنِهِ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ وَلاَ يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلاَّ بِمَا شَاء وَسِعَ كُرْسِيُّهُ السَّمَوَاتِ وَالْأَرْضَ وَلاَ يَؤُودُهُ حِفْظُهُمَا وَهُوَ الْعَلِيُّ الْعَظِيمُ﴾.", "repeat": 1}, {"id": 76, "text": "بسم الله الرحمن الرحيم ﴿قُلْ هُوَ اللَّهُ أَحَدٌ* اللَّهُ الصَّمَدُ* لَمْ يَلِدْ وَلَمْ يُولَدْ* وَلَمْ يَكُن لَّهُ كُفُواً أَحَدٌ﴾.  بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ* مِن شَرِّ مَا خَلَقَ* وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ* وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ* وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ﴾.  بسم الله الرحمن الرحيم ﴿قُلْ أَعُوذُ بِرَبِّ النَّاسِ* مَلِكِ النَّاسِ* إِلَهِ النَّاسِ* مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ* الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ* مِنَ الْجِنَّةِ وَ النَّاسِ﴾ (ثلاثَ مرَّاتٍ).", "repeat": 3}, {"id": 77, "text": "((أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ ، وَالْحَمْدُ لِلَّهِ، لاَ إِلَهَ إلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، رَبِّ أَسْأَلُكَ خَيْرَ مَا فِي هَذَا الْيَوْمِ وَخَيرَ مَا بَعْدَهُ ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِي  هَذَا الْيَوْمِ وَشَرِّ مَا بَعْدَهُ، رَبِّ أَعُوذُ بِكَ مِنَ الْكَسَلِ وَسُوءِ الْكِبَرِ، رَبِّ أَعُوذُ بِكَ مِنْ عَذَابٍ فِي النَّارِ وَعَذَابٍ فِي الْقَبْرِ)). [ وإذا أمسى قال: أمسينا وأمسى الملك للَّه] [وإذا أمسى قال: رب أسألك خير ما في هذه الليلة، وخير ما بعدها، وأعوذ بك من شر ما في هذه الليلة، وشر ما بعدها.]", "repeat": 1}, {"id": 78, "text": "((اللَّهُمَّ بِكَ أَصْبَحْنَا، وَبِكَ أَمْسَيْنَا ، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ)). [وإذا أمسى قال: اللَّهم بك أمسينا، وبك أصبحنا، وبك نحيا، وبك نموت، وإليك المصير.]", "repeat": 1}, {"id": 79, "text": "((اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلاَّ أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي فَإِنَّهُ لاَ يَغْفِرُ الذُّنوبَ إِلاَّ أَنْتَ)).", "repeat": 1}, {"id": 80, "text": "((اللَّهُمَّ إِنِّي أَصْبَحْتُ أُشْهِدُكَ، وَأُشْهِدُ حَمَلَةَ عَرْشِكَ، وَمَلاَئِكَتِكَ، وَجَمِيعَ خَلْقِكَ، أَنَّكَ أَنْتَ اللَّهُ لَا إِلَهَ إِلاَّ أَنْتَ وَحْدَكَ لاَ شَرِيكَ لَكَ، وَأَنَّ مُحَمَّداً عَبْدُكَ وَرَسُولُكَ)) (أربعَ مَرَّاتٍ).[ وإذا أمسى قال: اللَّهم إني أمسيت...]", "repeat": 4}, {"id": 81, "text": "((اللَّهُمَّ مَا أَصْبَحَ بِي مِنْ نِعْمَةٍ أَوْ بِأَحَدٍ مِنْ خَلْقِكَ فَمِنْكَ وَحْدَكَ لاَ شَرِيكَ لَكَ، فَلَكَ الْحَمْدُ وَلَكَ الشُّكْرُ)). [وإذا أمسى قال: اللَّهم ما أمسى بي...]", "repeat": 1}, {"id": 82, "text": "((اللَّهُمَّ عَافِنِي فِي بَدَنِي، اللَّهُمَّ عَافِنِي فِي سَمْعِي، اللَّهُمَّ عَافِنِي فِي بَصَرِي، لاَ إِلَهَ إِلاَّ أَنْتَ. اللَّهُمَّ  إِنِّي أَعُوذُ بِكَ مِنَ الْكُفْرِ، وَالفَقْرِ، وَأَعُوذُ بِكَ مِنْ عَذَابِ القَبْرِ، لاَ إِلَهَ إِلاَّ أَنْتَ)) (ثلاثَ مرَّاتٍ).", "repeat": 3}, {"id": 83, "text": "((حَسْبِيَ اللَّهُ لاَ إِلَهَ إِلاَّ هُوَ عَلَيهِ تَوَكَّلتُ وَهُوَ رَبُّ الْعَرْشِ الْعَظِيمِ)) (سَبْعَ مَرّاتٍ).", "repeat": 1}, {"id": 84, "text": "((اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي الدُّنْيَا وَالآخِرَةِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ: فِي دِينِي وَدُنْيَايَ وَأَهْلِي، وَمَالِي، اللَّهُمَّ اسْتُرْ عَوْرَاتِي، وَآمِنْ رَوْعَاتِي، اللَّهُمَّ احْفَظْنِي مِنْ بَينِ يَدَيَّ، وَمِنْ خَلْفِي، وَعَنْ يَمِينِي، وَعَنْ شِمَالِي، وَمِنْ فَوْقِي، وَأَعُوذُ بِعَظَمَتِكَ أَنْ أُغْتَالَ مِنْ تَحْتِي)).", "repeat": 1}, {"id": 85, "text": "((اللَّهُمَّ عَالِمَ الغَيْبِ وَالشَّهَادَةِ فَاطِرَ السَّمَوَاتِ وَالْأَرْضِ، رَبَّ كُلِّ شَيْءٍ وَمَلِيكَهُ، أَشْهَدُ أَنْ لاَ إِلَهَ إِلاَّ أَنْتَ، أَعُوذُ بِكَ مِنْ شَرِّ نَفْسِي، وَمِنْ شَرِّ الشَّيْطانِ وَشَرَكِهِ، وَأَنْ أَقْتَرِفَ عَلَى  نَفْسِي سُوءاً، أَوْ أَجُرَّهُ إِلَى مُسْلِمٍ)).", "repeat": 1}, {"id": 86, "text": "((بِسْمِ اللَّهِ الَّذِي لاَ يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلاَ فِي السّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ)) (ثلاثَ مرَّاتٍ).", "repeat": 3}, {"id": 87, "text": "((رَضِيتُ بِاللَّهِ رَبَّاً، وَبِالْإِسْلاَمِ دِيناً، وَبِمُحَمَّدٍ صلى الله عليه وسلم نَبِيّاً)) (ثلاثَ مرَّاتٍ).", "repeat": 3}, {"id": 88, "text": "((يَا حَيُّ يَا قَيُّومُ بِرَحْمَتِكَ أَسْتَغيثُ أَصْلِحْ لِي شَأْنِيَ كُلَّهُ وَلاَ تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ)).", "repeat": 1}, {"id": 89, "text": "((أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ رَبِّ الْعَالَمِينَ، اللَّهُـمَّ إِنِّي أَسْأَلُكَ خَيْرَ هَذَا الْيَوْمِ:فَتْحَهُ، وَنَصْرَهُ، وَنورَهُ، وَبَرَكَتَهُ، وَهُدَاهُ، وَأَعُوذُ بِكَ مِنْ شَرِّ مَا فِيهِ وَشَرِّ مَا بَعْدَهُ)). [وإذا أمسى قال: أمسينا وأمسى الملك للَّه ربّ العالمين اللَّهم إني أسألك خير هذه الليلة: فتحها، ونصرها، ونورها، وبركتها، وهداها، وأعوذ بك من شر ما فيها، وشر ما بعدها.]", "repeat": 1}, {"id": 90, "text": "((أَصْبَحْنا عَلَى فِطْرَةِ الْإِسْلاَمِ، وَعَلَى كَلِمَةِ الْإِخْلاَصِ، وَعَلَى دِينِ نَبِيِّنَا مُحَمَّدٍ صلى الله عليه وسلم، وَعَلَى مِلَّةِ أَبِينَا إِبْرَاهِيمَ، حَنِيفاً مُسْلِماً وَمَا كَانَ مِنَ الْمُشرِكِينَ)). [وإذا أمسى قال: أمسينا على فطرة الإسلام...]", "repeat": 1}, {"id": 91, "text": "((سُبْحَانَ اللَّهِ وَبِحَمْدِهِ)) (مائة مرَّةٍ).", "repeat": 100}, {"id": 92, "text": "((لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ)) (عشرَ مرَّات) ، أَوْ (مرَّةً واحدةً عندَ الكَسَلِ).", "repeat": 10}, {"id": 93, "text": "((لاَ إِلَهَ إِلاَّ اللَّهُ، وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ)) (مائةَ مرَّةٍ إذا أصبحَ).", "repeat": 100}, {"id": 94, "text": "((سُبْحَانَ اللَّهِ وَبِحَمْدِهِ: عَدَدَ خَلْقِهِ، وَرِضَا نَفْسِهِ، وَزِنَةَ عَرْشِهِ، وَمِدَادَ كَلِمَاتِهِ)) (ثلاثَ مرَّاتٍ إذا أصبحَ).", "repeat": 3}, {"id": 95, "text": "((اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْماً نَافِعاً، وَرِزْقاً طَيِّباً، وَعَمَلاً مُتَقَبَّلاً)) (إذا أصبحَ).", "repeat": 1}, {"id": 96, "text": "((أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ)) (مِائَةَ مَرَّةٍ فِي الْيَوْمِ).", "repeat": 100}, {"id": 97, "text": "((أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ)) (ثلاثَ مرَّاتٍ إذا أمسى).", "repeat": 3}, {"id": 98, "text": "((اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبَيِّنَا مُحَمَّدٍ)) (عشرَ مرَّاتٍ).", "repeat": 10}];
let ADHKAR = ADHKAR_DATA;
async function loadAdhkar() { return ADHKAR_DATA; }
function adhkarState() { try { return JSON.parse(localStorage.getItem('noor-adhkar') || '{}'); } catch (e) { return {}; } }
function saveAdhkarState(st) { try { localStorage.setItem('noor-adhkar', JSON.stringify(st)); } catch (e) {} }
async function renderAdhkar() {
  const body = $('#adhkar-body');
  if (!body) return;
  let list;
  try { list = await loadAdhkar(); } catch (e) { body.innerHTML = '<div class="note">' + esc(e.message) + '</div>'; return; }
  const st = adhkarState();
  body.innerHTML = list.map(it => {
    const left = st[it.id] === undefined ? it.repeat : st[it.id];
    return '<div class="adh-item">' +
      '<p class="adh-text">' + esc(it.text) + '</p>' +
      '<div class="adh-foot"><span class="adh-num">التكرار: ' + toAr(it.repeat) + ' مرة</span>' +
      '<button class="adh-count' + (left <= 0 ? ' done' : '') + '" data-id="' + it.id + '">' + (left <= 0 ? '✓ تم' : toAr(left)) + '</button>' +
      '</div></div>';
  }).join('');
  body.onclick = (e) => {
    const b = e.target.closest('.adh-count');
    if (!b) return;
    const id = +b.dataset.id;
    const item = list.find(x => x.id === id);
    if (!item) return;
    const stt = adhkarState();
    let left = stt[id] === undefined ? item.repeat : stt[id];
    left = left <= 1 ? 0 : left - 1;
    stt[id] = left;
    saveAdhkarState(stt);
    b.textContent = left <= 0 ? '✓ تم' : toAr(left);
    b.classList.toggle('done', left <= 0);
  };
}

/* ---------------- القبلة ---------------- */
const KAABA = { lat: 21.4224779, lon: 39.8251832 };
const QIB = { lat: null, lon: null, bearing: null, heading: null, watching: false };
function qiblaBearing(lat, lon) {
  const toR = (d) => d * Math.PI / 180;
  const p1 = toR(lat), p2 = toR(KAABA.lat), dl = toR(KAABA.lon - lon);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function distToKaaba(lat, lon) {
  const toR = (d) => d * Math.PI / 180;
  const R = 6371, dLat = toR(KAABA.lat - lat), dLon = toR(KAABA.lon - lon);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat)) * Math.cos(toR(KAABA.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function renderQibla() {
  const arrow = $('#qibla-arrow'), deg = $('#qibla-deg'), dist = $('#qibla-dist'), note = $('#qibla-note');
  if (!arrow) return;
  if (QIB.bearing === null) return;
  const rot = QIB.heading === null ? QIB.bearing : (QIB.bearing - QIB.heading);
  arrow.style.transform = 'rotate(' + rot.toFixed(1) + 'deg)';
  if (deg) deg.textContent = 'القبلة على ' + toAr(Math.round(QIB.bearing)) + '° من الشمال';
  if (dist && QIB.lat !== null) dist.textContent = 'المسافة لمكة المكرمة: ' + toAr(Math.round(distToKaaba(QIB.lat, QIB.lon)).toLocaleString('ar-EG')) + ' كم';
  if (note) {
    note.textContent = QIB.heading === null
      ? 'جهازك مش بيبعت بوصلة مغناطيسية، فالسهم بيشاور على الزاوية من الشمال. وجّه الموبايل بحيث أعلاه ناحية الشمال.'
      : 'البوصلة شغالة — لف الموبايل لحد ما السهم يبقى لفوق.';
  }
}
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (typeof e.alpha === 'number' && (e.absolute || true)) h = (360 - e.alpha) % 360;
  if (h === null || !isFinite(h)) return;
  QIB.heading = h;
  renderQibla();
}
function startQibla() {
  const note = $('#qibla-note');
  if (!navigator.geolocation) { if (note) note.textContent = 'المتصفح مش بيدعم تحديد الموقع.'; return; }
  if (note) note.textContent = 'بنجيب مكانك…';
  navigator.geolocation.getCurrentPosition((pos) => {
    QIB.lat = pos.coords.latitude; QIB.lon = pos.coords.longitude;
    QIB.bearing = qiblaBearing(QIB.lat, QIB.lon);
    renderQibla();
    if (!QIB.watching) {
      QIB.watching = true;
      try {
        if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
          DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') window.addEventListener('deviceorientationabsolute', onOrient, true); }).catch(() => {});
        } else {
          window.addEventListener('deviceorientationabsolute', onOrient, true);
          window.addEventListener('deviceorientation', onOrient, true);
        }
      } catch (e) {}
    }
  }, (err) => {
    if (note) note.textContent = 'مقدرناش نجيب مكانك: ' + (err.message || 'اسمح بالوصول للموقع من إعدادات المتصفح.');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}
function initQibla() {
  const b = $('#qibla-start');
  if (b) b.onclick = startQibla;
  renderQibla();
}

/* ---------------- اختيار السورة/الجزء بمربعات ---------------- */
async function openPicker(kind) {
  const sheet = $('#pick-sheet'), grid = $('#pick-grid');
  if (!sheet || !grid) return;
  $('#pick-title').textContent = kind === 'juz' ? 'اختار الجزء' : 'اختار السورة';
  sheet.hidden = false;
  grid.innerHTML = '<div class="note">بنحمّل…</div>';
  if (kind === 'juz') {
    grid.innerHTML = JUZ_PAGES.map((pg, i) =>
      '<button class="pick-item" data-juz="' + (i + 1) + '"><b>الجزء ' + toAr(i + 1) + '</b><small>صفحة ' + toAr(pg) + '</small></button>').join('');
  } else {
    const chs = await getChapters();
    grid.innerHTML = chs.map(c =>
      '<button class="pick-item" data-surah="' + c.n + '"><b>' + esc(c.name) + '</b><small>' + toAr(c.n) + ' • ' + toAr(c.ayat) + ' آية</small></button>').join('');
  }
  const cur = kind === 'juz' ? ($('#mush-juz') || {}).value : ($('#mush-surah') || {}).value;
  $$('#pick-grid .pick-item').forEach(b => b.classList.toggle('on', (b.dataset.surah || b.dataset.juz) === cur));
  grid.onclick = (e) => {
    const b = e.target.closest('.pick-item');
    if (!b) return;
    sheet.hidden = true;
    if (b.dataset.surah) {
      const sel = $('#mush-surah');
      if (sel) { sel.value = b.dataset.surah; sel.dispatchEvent(new Event('change')); }
      else location.hash = '#surah/' + b.dataset.surah;
    } else if (b.dataset.juz) {
      const sel = $('#mush-juz');
      if (sel) { sel.value = b.dataset.juz; sel.dispatchEvent(new Event('change')); }
    }
  };
}

/* ---------------- الوضع الكبير ---------------- */
function bigOn() { try { return localStorage.getItem('noor-big') === '1'; } catch (e) { return false; } }
function applyBig() {
  const on = bigOn();
  document.documentElement.setAttribute('data-big', on ? '1' : '0');
  const box = $('#big-toggle');
  if (box) $$('#big-toggle [data-big]').forEach(b => b.classList.toggle('active', (b.dataset.big === '1') === on));
}
function setBig(on) {
  try { localStorage.setItem('noor-big', on ? '1' : '0'); } catch (e) {}
  applyBig();
  redrawAll();
}

/* ---------------- حجم خط الآيات ---------------- */
const QSIZES = [{ id: 'n', name: 'عادي', v: 1 }, { id: 'l', name: 'كبير', v: 1.2 }, { id: 'xl', name: 'أكبر', v: 1.45 }, { id: 'xxl', name: 'ضخم', v: 1.75 }];
function qSizeId() { try { return localStorage.getItem('noor-qsize') || 'n'; } catch (e) { return 'n'; } }
function applyQSize() {
  const id = qSizeId();
  document.documentElement.setAttribute('data-qsize', id);
  const cur = QSIZES.find(q => q.id === id) || QSIZES[0];
  $$('#qsize-seg [data-q]').forEach(b => b.classList.toggle('active', b.dataset.q === id));
  const mb = $('#mush-qsize-btn');
  if (mb) mb.textContent = 'حجم الخط: ' + cur.name;
}
function setQSize(id) {
  try { localStorage.setItem('noor-qsize', id); } catch (e) {}
  applyQSize();
  const cur = QSIZES.find(q => q.id === id) || QSIZES[0];
  toast('حجم خط الآيات: ' + cur.name);
  try { if (typeof DAILY !== 'undefined' && DAILY && typeof drawPreview === 'function') drawPreview(); } catch (e) {}
}
function cycleQSize() {
  const cur = qSizeId();
  const i = QSIZES.findIndex(q => q.id === cur);
  setQSize(QSIZES[(i + 1) % QSIZES.length].id);
}

/* ---------------- boot ---------------- */
loadTheme();
applyTheme();
const __tw = $('#theme-swatches');
if (__tw) __tw.onclick = (e) => { const b = e.target.closest('[data-theme]'); if (b) setTheme(b.dataset.theme); };
const __tt = $('#theme-toggle');
if (__tt) __tt.onclick = () => setTheme(themeDef().mode === 'light' ? 'dark' : 'light');
const __bg = $('#big-toggle');
if (__bg) __bg.onclick = (e) => { const b = e.target.closest('[data-big]'); if (b) setBig(b.dataset.big === '1'); };
applyBig();
applyQSize();
const __qs = $('#qsize-seg');
if (__qs) __qs.onclick = (e) => { const b = e.target.closest('[data-q]'); if (b) setQSize(b.dataset.q); };
const __qb = $('#mush-qsize-btn');
if (__qb) __qb.onclick = cycleQSize;
const __sb = $('#mush-surah-btn');
if (__sb) __sb.onclick = () => openPicker('surah');
const __jb = $('#mush-juz-btn');
if (__jb) __jb.onclick = () => openPicker('juz');
const __pc = $('#pick-close');
if (__pc) __pc.onclick = () => { $('#pick-sheet').hidden = true; };
const __ps = $('#pick-sheet');
if (__ps) __ps.onclick = (e) => { if (e.target === __ps) __ps.hidden = true; };
const __ar = $('#adhkar-reset');
if (__ar) __ar.onclick = () => { saveAdhkarState({}); renderAdhkar(); toast('اتصفّرت العدّادات'); };
route();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
