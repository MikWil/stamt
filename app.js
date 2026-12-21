import { BUFFER, midiToHz } from './pitch.js';
import { Tracker } from './tracker.js';
import { GROUPS, TUNINGS, search } from './tunings.js';

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

const IN_TUNE = 2;        // cent
const STAY = 3;           // en stämd sträng får darra så här mycket utan att det gröna slocknar
const SLIPPED = 5;        // så fel får en stämd sträng bli innan bocken försvinner
const HOLD_SECONDS = 0.7; // så länge ska strängen ligga rätt
const READ_MS = 40;
const RINGING = 400;      // ms utan ton innan avläsningen räknas som gammal
const KEEP = 8000;        // så länge ligger senaste avläsningen kvar
const TONE_SECONDS = 2;
const TRACE_SECONDS = 6;

const $ = (id) => document.getElementById(id);
const body = document.body;

const store = {
  get(key) { try { return localStorage.getItem(`stamt:${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`stamt:${key}`, value); } catch { /* privat läge */ } },
};

let tuning = TUNINGS.find((t) => t.id === store.get('tuning')) ?? TUNINGS.find((t) => t.id === 'standard');
let a4 = Number(store.get('a4')) || 440;
let hold = 0;
let toneUntil = 0;
let message = '';         // fel som ska visas på startskärmen
let trace = [];
const tuned = new Set();
const tracker = new Tracker();
tracker.targets(tuning.midi, a4);

/* ---------- Ljud ---------- */

let ctx = null;
let analyser = null;
let stream = null;
let source = null;
const buffer = new Float32Array(BUFFER);
let wantMic = false;
let micSession = 0;
let wakeLock = null;
let toneNode = null;
let deadSince = 0;        // när mikrofonen blev helt tyst
let revived = false;

function ensureContext() {
  if (navigator.audioSession) {
    try { navigator.audioSession.type = 'play-and-record'; } catch { /* stöds inte */ }
  }
  if (!ctx || ctx.state === 'closed') ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

const MIC_ERRORS = {
  NotAllowedError: 'Appen får inte använda mikrofonen. Tillåt den i webbläsarens inställningar och tryck på Starta.',
  NotFoundError: 'Hittar ingen mikrofon. Anslut en och tryck på Starta.',
  NotReadableError: 'Mikrofonen används av en annan app. Stäng den och tryck på Starta.',
  NotSupportedError: 'Webbläsaren kan inte använda mikrofonen. Prova Chrome eller Safari.',
};

async function startMic() {
  const session = ++micSession;
  wantMic = true;
  message = '';
  $('start').disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    ensureContext();
    // Mobilens röstfilter förvränger strängljud, så allt sådant stängs av.
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (session !== micSession) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    s.getAudioTracks()[0].addEventListener('ended', () => {
      if (stream === s) stopMic('Mikrofonen kopplades från. Tryck på Starta igen.');
    });
    ensureContext();
    source = ctx.createMediaStreamSource(s);
    analyser = ctx.createAnalyser();
    analyser.fftSize = BUFFER;
    source.connect(analyser);
    deadSince = 0;
    clearReading();
    render();
    navigator.wakeLock?.request('screen').then((w) => {
      if (stream === s) wakeLock = w;
      else w.release();
    }).catch(() => {});
  } catch (err) {
    if (session !== micSession) return;
    stopMic(MIC_ERRORS[err.name] ?? 'Mikrofonen gick inte att starta. Tryck på Starta för att försöka igen.');
  } finally {
    if (session === micSession) $('start').disabled = false;
    kick();
  }
}

function releaseMic() {
  micSession++;
  source?.disconnect();
  stream?.getTracks().forEach((t) => t.stop());
  wakeLock?.release().catch(() => {});
  source = stream = analyser = wakeLock = null;
}

function stopMic(text = '') {
  releaseMic();
  wantMic = false;
  message = text;
  clearReading();
  $('start').disabled = false;
  render();
}

// Vissa mobiler ger ibland en helt stum mikrofon. En omstart av ljudet brukar hjälpa.
function reviveMic() {
  revived = true;
  releaseMic();
  ctx?.close().catch(() => {});
  ctx = null;
  startMic();
}

// Har mikrofonen redan godkänts behövs inget tryck på Starta.
async function startIfAllowed() {
  try {
    const { state } = await navigator.permissions.query({ name: 'microphone' });
    if (state !== 'granted' || wantMic) return;
    await startMic();
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (analyser && ctx.state !== 'running') stopMic();
  } catch { /* webbläsaren kan inte svara, då visas Starta */ }
}

// Släpp mikrofonen när appen ligger i bakgrunden, ta tillbaka den när den öppnas igen.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    releaseMic();
  } else {
    if (wantMic) startMic();
    kick();
    updateIfNew();
  }
});
addEventListener('pointerdown', () => {
  if (analyser && ctx.state !== 'running') ctx.resume().catch(() => {});
});

// En app som legat i bakgrunden laddas inte om av sig själv. Servern stämplar sidan
// vid varje publicering, så en ny stämpel betyder att det finns en ny version.
const pageStamp = () => fetch('./', { method: 'HEAD', cache: 'no-store' })
  .then((res) => (res.ok ? res.headers.get('last-modified') : null), () => null);
const loadedStamp = pageStamp();

async function updateIfNew() {
  const asked = performance.now();
  const [loaded, latest] = await Promise.all([loadedStamp, pageStamp()]);
  if (!loaded || !latest || loaded === latest || document.hidden) return;
  // Kom svaret sent kan man redan ha börjat stämma. Då får det vänta till nästa gång.
  if (!analyser || performance.now() - asked < 1500) location.reload();
}

// Referenston: övertoner som klingar av olika fort, som en knäppt sträng.
function playTone(index) {
  const ac = ensureContext();
  const freq = midiToHz(tuning.midi[index], a4);
  const length = Math.floor(ac.sampleRate * TONE_SECONDS);
  const audio = ac.createBuffer(1, length, ac.sampleRate);
  const data = audio.getChannelData(0);
  const partials = Math.max(10, Math.round(900 / freq)); // de lägsta tonerna hörs bara på övertonerna i en mobil
  for (let k = 1; k <= partials; k++) {
    const step = (2 * Math.PI * freq * k) / ac.sampleRate;
    const gain = Math.abs(Math.sin(k * 0.6)) / k;
    const decay = (1.1 + k * 0.55) / ac.sampleRate;
    for (let i = 0; i < length; i++) data[i] += gain * Math.exp(-i * decay) * Math.sin(step * i);
  }
  const fadeIn = ac.sampleRate * 0.004;
  const fadeOut = ac.sampleRate * 0.25;
  let peak = 0;
  for (let i = 0; i < length; i++) {
    data[i] *= Math.min(1, i / fadeIn, (length - i) / fadeOut);
    peak = Math.max(peak, Math.abs(data[i]));
  }
  toneNode?.stop();
  toneNode = ac.createBufferSource();
  const out = ac.createGain();
  out.gain.value = 0.7 / peak;
  toneNode.buffer = audio;
  toneNode.connect(out).connect(ac.destination);
  toneNode.start();
  // Lyssna inte på vår egen ton.
  toneUntil = performance.now() + TONE_SECONDS * 1000 + 250;
  clearReading();
  render();
  kick();
}

function stopTone() {
  toneNode?.stop();
  toneNode = null;
  toneUntil = 0;
}

/* ---------- Mätning ---------- */

// Första strängen som inte är stämd än, från den tjockaste och uppåt.
function nextString() {
  const i = tuning.midi.findIndex((_, n) => !tuned.has(n));
  return i < 0 ? null : i;
}

function clearReading() {
  tracker.reset();
  trace = [];
  hold = 0;
}

function measure(now, dt) {
  analyser.getFloatTimeDomainData(buffer);
  tracker.prefer = nextString();
  const before = tracker.string;
  const heard = tracker.hear(buffer, ctx.sampleRate, now);

  if (tracker.level < 2e-5) deadSince ||= now;
  else deadSince = 0;
  if (deadSince && now - deadSince > 2500 && !revived) return reviveMic();

  if (heard) {
    if (tracker.string !== before) {
      trace = [];
      hold = 0;
    }
    const { string, cents, exact } = tracker;
    trace.push({ at: now, cents });
    if (Math.abs(cents) <= IN_TUNE) {
      if (exact) hold = Math.min(HOLD_SECONDS, hold + dt);
      if (hold >= HOLD_SECONDS && !tuned.has(string)) {
        tuned.add(string);
        navigator.vibrate?.(35);
        renderPins();
      }
    } else {
      hold = Math.max(0, hold - dt * 3);
      if (Math.abs(cents) > SLIPPED && tuned.delete(string)) renderPins();
    }
  } else if (now - tracker.heard > KEEP && tracker.cents !== null) {
    clearReading();
  }
  while (trace.length && now - trace[0].at > TRACE_SECONDS * 1000) trace.shift();
  render(now);
}

/* ---------- Text och knappar ---------- */

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const one = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (c) => {
  const text = Math.abs(c) < 9.95 ? one.format(Math.abs(c)) : String(Math.round(Math.abs(c)));
  return text === '0,0' ? '0' : (c < 0 ? '−' : '+') + text;
};
const stringNumber = (i) => tuning.midi.length - i;

let spoken = '';
let spokenAt = 0;
function announce(text) {
  const now = performance.now();
  if (text === spoken || now - spokenAt < 2000) return;
  spoken = text;
  spokenAt = now;
  $('live').textContent = text;
}

function say(word, detail, spokenText = word) {
  setText($('word'), word);
  setText($('detail'), detail);
  announce(spokenText);
}

let detailAt = 0;
function render(now = performance.now()) {
  const { cents, string, freq, locked } = tracker;
  const next = nextString();
  const tone = now < toneUntil;
  const ringing = now - tracker.heard < RINGING;
  const state = tone ? 'tone' : !analyser ? 'off' : cents === null ? 'wait' : ringing ? 'live' : 'old';
  const wanted = string ?? locked ?? next;
  if (body.dataset.state !== state) body.dataset.state = state;
  body.classList.toggle('error', state === 'off' && Boolean(message));
  const inTune = state === 'live' && Math.abs(cents) <= (tuned.has(string) ? STAY : IN_TUNE);
  body.classList.toggle('in', inTune);
  body.classList.toggle('low', !inTune && (state === 'live' || state === 'old') && cents < -IN_TUNE);
  body.classList.toggle('high', !inTune && (state === 'live' || state === 'old') && cents > IN_TUNE);

  renderNote(wanted);
  const target = wanted === null ? 0 : midiToHz(tuning.midi[wanted], a4);
  if (state === 'off') {
    if (message) say('Ingen mikrofon', message);
    else say('Stämt', 'Slå an en sträng. Markören visar exakt hur långt från rätt ton du är.');
  } else if (state === 'tone') {
    say('Så ska det låta', `${two.format(target)} Hz`);
  } else if (deadSince && now - deadSince > 2500) {
    say('Mikrofonen är tyst', 'Stäng andra appar som använder den och öppna Stämt igen.');
  } else if (state === 'wait') {
    if (wanted === null) say('Alla är stämda', 'Slå an var och en igen som kontroll.');
    else say('Slå an strängen', `Ska vara ${two.format(target)} Hz`, `Slå an ${tuning.notes[wanted]}, sträng ${stringNumber(wanted)}`);
  } else if (inTune && tuned.has(string)) {
    const then = locked !== null ? '' : next === null ? 'Alla strängar är klara' : `Nästa: ${tuning.notes[next]}, sträng ${stringNumber(next)}`;
    say('Stämd!', then || `${two.format(freq)} Hz`);
  } else if (inTune) {
    say('Där! Vänta …', `${two.format(freq)} Hz`);
  } else if (state === 'old' && tuned.has(string) && Math.abs(cents) <= SLIPPED) {
    say('Stämd!', next === null ? 'Alla strängar är klara' : `Nästa: ${tuning.notes[next]}, sträng ${stringNumber(next)}`);
  } else {
    const near = Math.abs(cents) < 10;
    const word = cents < 0 ? (near ? 'Spänn lite till' : 'Spänn strängen') : (near ? 'Lossa lite till' : 'Lossa strängen');
    if (now - detailAt > 150 || $('word').textContent !== word) {
      detailAt = now;
      say(word, `${two.format(freq)} Hz, ska vara ${two.format(target)}`);
    }
  }
  syncPins(state, wanted, next);
}

function renderNote(index) {
  const note = $('note');
  const name = index === null ? '✓' : tuning.notes[index];
  if (note.dataset.name !== name) {
    note.dataset.name = name;
    note.textContent = name[0];
    if (name[1]) {
      const sup = document.createElement('sup');
      sup.textContent = name[1];
      note.append(sup);
    }
  }
  setText($('which'), index === null ? '' : `Sträng ${stringNumber(index)}`);
}

function renderPins() {
  const pins = $('pins');
  body.classList.toggle('many', tuning.notes.length > 6);
  pins.style.setProperty('--count', tuning.notes.length);
  if (pins.children.length !== tuning.notes.length) {
    pins.replaceChildren(...tuning.notes.map((_, i) => {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'pin';
      pin.dataset.index = i;
      pin.append(document.createElement('span'), document.createElement('small'));
      return pin;
    }));
  }
  tuning.notes.forEach((name, i) => {
    const pin = pins.children[i];
    setText(pin.firstChild, name);
    setText(pin.lastChild, tuned.has(i) ? '✓ Stämd' : `Sträng ${stringNumber(i)}`);
    pin.classList.toggle('tuned', tuned.has(i));
    pin.setAttribute('aria-label', `Sträng ${stringNumber(i)}, ${name}${tuned.has(i) ? ', stämd' : ''}`);
  });
}

function syncPins(state, wanted, next) {
  const { locked, string } = tracker;
  const active = locked ?? (state === 'off' ? null : string);
  [...$('pins').children].forEach((pin, i) => {
    pin.classList.toggle('active', i === active);
    pin.classList.toggle('next', state !== 'off' && locked === null && i === next && i !== active);
    const pressed = String(i === locked);
    if (pin.getAttribute('aria-pressed') !== pressed) pin.setAttribute('aria-pressed', pressed);
  });
  $('auto').hidden = locked === null;
  setText($('tone'), wanted === null ? 'Börja om' : 'Hör tonen');
  $('install').hidden = !(state === 'off' && installPrompt);
}

function lock(index) {
  stopTone();
  tracker.locked = index;
  clearReading();
  render();
  kick();
}

let installPrompt = null;

$('pins').addEventListener('click', (e) => {
  const pin = e.target.closest('.pin');
  if (!pin) return;
  const index = Number(pin.dataset.index);
  lock(tracker.locked === index ? null : index);
  if (!analyser && !$('start').disabled) startMic();
});
$('auto').addEventListener('click', () => lock(null));
$('tone').addEventListener('click', () => {
  const wanted = tracker.string ?? tracker.locked ?? nextString();
  if (wanted === null) { // alla är stämda
    tuned.clear();
    renderPins();
    render();
    return;
  }
  playTone(wanted);
  tracker.string = wanted;
  render();
});
$('start').addEventListener('click', startMic);

$('install').addEventListener('click', async () => {
  const prompt = installPrompt;
  installPrompt = null;
  await prompt?.prompt();
  render();
});
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  render();
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  render();
});

/* ---------- Välja stämning ---------- */

const RECENT = 3;
const recentIds = () => (store.get('recent') ?? '').split(' ').filter(Boolean);

function tuningRow(t) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'row';
  row.dataset.id = t.id;
  if (t === tuning) row.setAttribute('aria-current', 'true');
  const [name, hint, notes] = ['b', 'small', 'span'].map((tag) => document.createElement(tag));
  name.textContent = t.name;
  hint.textContent = t.hint;
  notes.textContent = t.notes.join(' ');
  row.append(name, ' ', hint, ' ', notes);
  return row;
}

function section(name, tunings) {
  const box = document.createElement('section');
  const title = document.createElement('h3');
  title.textContent = name;
  box.append(title, ...tunings.map(tuningRow));
  return box;
}

function renderList() {
  const list = $('list');
  const query = $('search').value.trim();
  $('jump').hidden = Boolean(query);
  if (query) {
    const found = search(query);
    const none = document.createElement('p');
    none.textContent = 'Ingen stämning matchar. Prova att skriva tonerna, till exempel DADGBE.';
    list.replaceChildren(...(found.length ? found.map(tuningRow) : [none]));
    list.scrollTop = 0;
    return;
  }
  const recent = recentIds().filter((id) => id !== tuning.id).slice(0, RECENT)
    .map((id) => TUNINGS.find((t) => t.id === id)).filter(Boolean);
  list.replaceChildren(
    ...(recent.length ? [section('Senast använda', recent)] : []),
    ...GROUPS.map((group) => section(group.name, group.tunings)),
  );
}

function openPicker() {
  $('search').value = '';
  renderList();
  $('picker').showModal();
  $('jump').scrollLeft = 0;
  // Visa den valda stämningen, men börja överst om den ändå syns där.
  const row = $('list').querySelector('[aria-current]');
  $('list').scrollTop = 0;
  if (row.offsetTop + row.offsetHeight > $('list').clientHeight) row.scrollIntoView({ block: 'center' });
}

function chooseTuning(id) {
  $('picker').close();
  if (id === tuning.id) return;
  store.set('recent', [id, tuning.id, ...recentIds()].filter((v, i, all) => all.indexOf(v) === i).slice(0, RECENT + 1).join(' '));
  tuning = TUNINGS.find((t) => t.id === id);
  store.set('tuning', id);
  targetChanged();
}

$('jump').append(...GROUPS.map((group) => {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.textContent = group.short;
  chip.addEventListener('click', () => {
    const at = $('list').children.length - GROUPS.length + GROUPS.indexOf(group);
    $('list').children[at].scrollIntoView({ block: 'start' });
  });
  return chip;
}));
$('tuning').addEventListener('click', openPicker);
$('picker-close').addEventListener('click', () => $('picker').close());
$('search').addEventListener('input', renderList);
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') e.target.blur(); // göm tangentbordet så att träffarna syns
});
$('list').addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (row) chooseTuning(row.dataset.id);
});

for (let hz = 430; hz <= 446; hz++) $('a4').append(new Option(`A = ${hz} Hz`, hz, false, hz === a4));
$('a4').addEventListener('change', (e) => {
  a4 = Number(e.target.value);
  store.set('a4', a4);
  targetChanged();
});

function targetChanged() {
  tuned.clear();
  tracker.locked = null;
  tracker.targets(tuning.midi, a4);
  setText($('tuning-name'), tuning.name);
  renderPins();
  lock(null);
}

/* ---------- Skalan ---------- */

const canvas = $('canvas');
const g = canvas.getContext('2d');
const view = { w: 0, h: 0, unit: 1, cents: 0, range: 50, level: 0, label: '', labelAt: 0 };

function layout() {
  const box = $('gauge').getBoundingClientRect();
  view.w = box.width;
  view.h = box.height;
  view.unit = parseFloat(getComputedStyle(document.documentElement).fontSize);
  // Taket på antalet pixlar håller ritningen snabb när mobilen visar datorversionen.
  const dpr = Math.min(devicePixelRatio || 1, 3, Math.sqrt(4e6 / Math.max(1, view.w * view.h)));
  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  kick();
}

// Skalan visar ±50 cent. Ligger strängen längre bort zoomar den ut tills den syns.
function wantedRange(cents) {
  const far = Math.abs(cents ?? 0);
  if (far > (view.range > 400 ? 230 : 250)) return 600;
  if (far > (view.range > 100 ? 42 : 50)) return 260;
  return 50;
}

function draw(now) {
  const { w, h, unit: u, range } = view;
  const css = getComputedStyle(body);
  const ink = css.getPropertyValue('--ink').trim();
  const { cents, string } = tracker;
  const state = body.dataset.state;
  const inTune = body.classList.contains('in');
  const mid = w / 2;
  const s = Math.max(0.85, Math.min(1.35, h / (17 * u))) * u;
  const span = Math.min(mid - 2 * u, 24 * u);
  const px = (c) => mid + (Math.max(-range * 1.03, Math.min(range * 1.03, c)) / range) * span;
  const font = (size, weight) => `${weight} ${size}px Archivo, system-ui, sans-serif`;
  const line = 6.1 * s;   // skalans överkant, där markörens spets pekar
  const ticks = 1.7 * s;
  const floor = h - 0.7 * u;
  g.clearRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Målet: området där strängen räknas som stämd, hela vägen ner.
  const zone = Math.max(0.28 * s, px(IN_TUNE) - mid);
  g.fillStyle = inTune ? 'rgba(255,255,255,0.22)' : 'rgba(8,122,72,0.2)';
  g.fillRect(mid - zone, line, zone * 2, floor - line);
  if (hold > 0 && state === 'live') {
    g.fillStyle = inTune ? 'rgba(255,255,255,0.55)' : 'rgba(8,122,72,0.35)';
    g.fillRect(mid - zone, line, zone * 2, (floor - line) * (hold / HOLD_SECONDS));
  }

  // Skalstreck och siffror
  const wide = range > 110;
  const target = string ?? tracker.locked ?? nextString();
  const minor = wide ? (range > 400 ? 100 : 50) : 5;
  const major = wide ? (range > 400 ? 200 : 100) : 25;
  g.fillStyle = ink;
  for (let c = -Math.floor(range / minor) * minor; c <= range; c += minor) {
    const big = c % major === 0;
    const x = px(c);
    g.globalAlpha = c === 0 ? 1 : big ? 0.85 : 0.4;
    const thick = (c === 0 ? 0.22 : big ? 0.14 : 0.09) * s;
    g.fillRect(x - thick / 2, line, thick, big ? ticks : ticks * 0.6);
    if (!big) continue;
    g.font = font(1.15 * s, c === 0 ? 750 : 600);
    const name = wide && target !== null ? NAMES[(tuning.midi[target] + c / 100 + 120) % 12] : null;
    const text = name ?? (c === 0 ? '0' : `${c < 0 ? '−' : '+'}${Math.abs(c)}`);
    g.fillText(text, x, line + ticks + 0.95 * s);
  }
  g.globalAlpha = 1;

  // Spåret: var tonen har varit de senaste sekunderna, nyast överst.
  const from = line + ticks + 2.1 * s;
  if (trace.length > 1 && floor > from) {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = 0.24 * s;
    g.strokeStyle = ink;
    const y = (at) => from + ((now - at) / (TRACE_SECONDS * 1000)) * (floor - from);
    for (let i = trace.length - 1; i > 0; i--) {
      const a = trace[i];
      const b = trace[i - 1];
      if (a.at - b.at > 250) continue;
      g.globalAlpha = Math.max(0, 0.75 * (1 - (now - b.at) / (TRACE_SECONDS * 1000)));
      g.beginPath();
      g.moveTo(px(a.cents), y(a.at));
      g.lineTo(px(b.cents), y(b.at));
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  // Riktningarna
  g.font = font(1.15 * s, 650);
  const top = 1.1 * s;
  if (state !== 'off') {
    g.textAlign = 'left';
    g.fillStyle = inTune ? ink : css.getPropertyValue('--low');
    g.fillText('◀ För låg', u, top);
    g.textAlign = 'right';
    g.fillStyle = inTune ? ink : css.getPropertyValue('--high');
    g.fillText('För hög ▶', w - u, top);
    g.textAlign = 'center';
  }
  if (cents === null) return;

  // Markören: här är du just nu.
  const x = px(view.cents);
  const color = inTune ? '#ffffff' : css.getPropertyValue(cents < -IN_TUNE ? '--low' : cents > IN_TUNE ? '--high' : '--ok');
  if (now - view.labelAt > 110) {
    view.label = signed(cents);
    view.labelAt = now;
  }
  const big = font(2.1 * s, 750);
  const small = font(1 * s, 650);
  g.font = big;
  const numberWidth = g.measureText(view.label).width;
  g.font = small;
  const textWidth = numberWidth + 0.35 * s + g.measureText('cent').width;
  const bw = Math.max(6.6 * s, textWidth + 1.6 * s);
  const bh = 3 * s;
  const by = 2 * s;
  const bx = Math.max(0.4 * u, Math.min(w - bw - 0.4 * u, x - bw / 2));
  g.globalAlpha = state === 'old' ? 0.5 : 1;
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(bx, by, bw, bh, 0.8 * s);
  g.fill();
  g.beginPath();
  g.moveTo(Math.max(bx + 0.5 * s, x - 0.8 * s), by + bh - 1);
  g.lineTo(x, line);
  g.lineTo(Math.min(bx + bw - 0.5 * s, x + 0.8 * s), by + bh - 1);
  g.fill();
  g.fillRect(x - 0.13 * s, line, 0.26 * s, ticks);
  const left = bx + (bw - textWidth) / 2;
  g.textAlign = 'left';
  g.fillStyle = inTune ? css.getPropertyValue('--ok') : '#ffffff';
  g.fillText('cent', left + numberWidth + 0.35 * s, by + bh / 2 + 0.35 * s);
  g.font = big;
  g.fillText(view.label, left, by + bh / 2 + 0.1 * s);
  g.globalAlpha = 1;
}

let frame = 0;
let lastFrame = 0;
let lastRead = 0;

function tick(now) {
  frame = 0;
  const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
  lastFrame = now;

  if (now < toneUntil) {
    lastRead = now;
  } else {
    if (toneUntil) {
      stopTone();
      clearReading();
      render(now);
    }
    if (analyser && now - lastRead >= READ_MS) {
      const since = Math.min(0.2, (now - lastRead) / 1000);
      lastRead = now;
      measure(now, since);
    }
  }

  const { cents } = tracker;
  if (cents === null) view.fresh = true;
  else if (view.fresh) { // ny sträng: börja på rätt ställe i stället för att glida dit
    view.cents = cents;
    view.fresh = false;
  } else view.cents += (cents - view.cents) * (1 - Math.exp(-dt * 16));
  view.range += (wantedRange(cents) - view.range) * (1 - Math.exp(-dt * 9));
  if (Math.abs(view.range - wantedRange(cents)) < 0.5) view.range = wantedRange(cents);

  // Mikrofonmätaren: logaritmisk, så att även svaga ljud syns.
  const heard = analyser && !toneUntil ? Math.max(0, Math.min(1, (20 * Math.log10(tracker.level + 1e-9) + 85) / 65)) : 0;
  view.level = Math.max(heard, view.level - dt * 0.9);
  $('level').style.transform = `scaleX(${view.level.toFixed(3)})`;
  draw(now);

  if (analyser || toneUntil || Math.abs(view.range - 50) > 0.5) frame = requestAnimationFrame(tick);
}

function kick() {
  if (frame) return;
  lastFrame = performance.now();
  frame = requestAnimationFrame(tick);
}

setText($('tuning-name'), tuning.name);
renderPins();
render();
new ResizeObserver(layout).observe($('gauge'));
layout();
document.fonts?.ready.then(kick);
startIfAllowed();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
