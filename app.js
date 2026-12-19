import { detectPitch, fixOctave, refinePitch, midiToHz, centsBetween, median } from './pitch.js';

// Lägsta strängen först. Namnen skrivs ut så att ♭ och ♯ blir rätt per stämning.
const TUNINGS = [
  { id: 'standard', name: 'Standard', notes: 'E A D G B E', midi: [40, 45, 50, 55, 59, 64] },
  { id: 'drop-d', name: 'Drop D', notes: 'D A D G B E', midi: [38, 45, 50, 55, 59, 64] },
  { id: 'half-down', name: 'Halvton ner', notes: 'E♭ A♭ D♭ G♭ B♭ E♭', midi: [39, 44, 49, 54, 58, 63] },
  { id: 'whole-down', name: 'Helton ner', notes: 'D G C F A D', midi: [38, 43, 48, 53, 57, 62] },
  { id: 'drop-c', name: 'Drop C', notes: 'C G C F A D', midi: [36, 43, 48, 53, 57, 62] },
  { id: 'dadgad', name: 'DADGAD', notes: 'D A D G A D', midi: [38, 45, 50, 55, 57, 62] },
  { id: 'open-g', name: 'Öppen G', notes: 'D G D G B D', midi: [38, 43, 50, 55, 59, 62] },
  { id: 'open-d', name: 'Öppen D', notes: 'D A D F♯ A D', midi: [38, 45, 50, 54, 57, 62] },
].map((t) => ({ ...t, notes: t.notes.split(' ') }));

const IN_TUNE = 2;        // cent
const SLIPPED = 5;        // så fel får en stämd sträng bli innan bocken försvinner
const HOLD_SECONDS = 0.8; // så länge ska strängen ligga rätt
const READ_MS = 40;
const FADE_AFTER = 350;
const FORGET_AFTER = 3000;
const TONE_SECONDS = 2;

const $ = (id) => document.getElementById(id);
const body = document.body;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const store = {
  get(key) { try { return localStorage.getItem(`stamt:${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`stamt:${key}`, value); } catch { /* privat läge */ } },
};

let tuning = TUNINGS.find((t) => t.id === store.get('tuning')) ?? TUNINGS[0];
let a4 = Number(store.get('a4')) || 440;
let locked = null;        // vald sträng, null = automatiskt
let current = null;       // strängen som mäts just nu
let cents = null;
let hold = 0;
let precise = false;      // bara finmätta värden får godkänna en sträng
let history = [];
let candidate = null;
let candidateCount = 0;
let lastHeard = 0;
let toneUntil = 0;
const tuned = new Set();

const canvas = $('canvas');
const g = canvas.getContext('2d');
const view = { bend: 0, amp: 1, lamp: 0, x: 0, y: 0, r: 0, top: 0, bottom: 0, w: 0, h: 0, unit: 1 };

/* ---------- Ljud ---------- */

let ctx = null;
let analyser = null;
let stream = null;
let source = null;
let buffer = null;
let wantMic = false;
let micSession = 0;
let wakeLock = null;
let toneNode = null;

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
    source = ctx.createMediaStreamSource(s);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    buffer = new Float32Array(analyser.fftSize);
    source.connect(analyser);
    resetReading();
    setState('wait');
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

function stopMic(message) {
  releaseMic();
  wantMic = false;
  resetReading();
  $('introText').textContent = message;
  $('introText').parentElement.classList.add('error');
  $('start').disabled = false;
  setState('off');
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
  if (body.dataset.state === 'off' || performance.now() - asked < 1500) location.reload();
}

// Referenston: övertoner som klingar av olika fort, som en knäppt sträng.
function playTone(index) {
  const ac = ensureContext();
  const freq = midiToHz(tuning.midi[index], a4);
  const length = Math.floor(ac.sampleRate * TONE_SECONDS);
  const audio = ac.createBuffer(1, length, ac.sampleRate);
  const data = audio.getChannelData(0);
  for (let k = 1; k <= 10; k++) {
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
  toneUntil = performance.now() + TONE_SECONDS * 1000 + 150;
  view.amp = 1;
  kick();
}

function stopTone() {
  toneNode?.stop();
  toneNode = null;
  toneUntil = 0;
}

/* ---------- Mätning ---------- */

function resetReading() {
  history = [];
  cents = null;
  hold = 0;
  candidate = null;
  candidateCount = 0;
  current = locked;
}

// Första strängen som inte är stämd än, från den tjockaste och uppåt.
function nextString() {
  const i = tuning.midi.findIndex((_, n) => !tuned.has(n));
  return i < 0 ? null : i;
}

function nearestString(freq) {
  // Strängen på tur får företräde, annars kan en rejält ostämd sträng tas för grannen.
  const next = nextString();
  if (next !== null && Math.abs(centsBetween(freq, midiToHz(tuning.midi[next], a4))) < 300) return next;
  let best = 0;
  let bestDistance = Infinity;
  tuning.midi.forEach((m, i) => {
    const distance = Math.abs(centsBetween(freq, midiToHz(m, a4)));
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

// Byter sträng först när flera mätningar i rad är överens.
function followString(freq) {
  const near = nearestString(freq);
  if (near === current) {
    candidate = null;
    candidateCount = 0;
    return true;
  }
  candidateCount = near === candidate ? candidateCount + 1 : 1;
  candidate = near;
  if (candidateCount < 3) return false;
  resetReading();
  current = near;
  return true;
}

function measure(now, dt) {
  analyser.getFloatTimeDomainData(buffer);
  const rate = ctx.sampleRate;
  // Grovt på den senaste halvan för snabb respons, sedan fint på hela bufferten.
  const found = detectPitch(buffer.subarray(buffer.length / 2), rate);
  const rms = found.rms;
  const rough = found.freq && fixOctave(buffer, rate, found.freq);
  const fine = rough && refinePitch(buffer, rate, rough);
  const freq = fine || rough;

  if (freq) {
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms) + 62) / 45));
    view.amp = Math.max(view.amp * 0.8, level);
    if (locked !== null || followString(freq)) {
      let c = centsBetween(freq, midiToHz(tuning.midi[current], a4));
      // En vald sträng kan inte ligga en oktav fel, då hördes bara övertonen.
      if (locked !== null && Math.abs(c - 1200) < 100) c -= 1200;
      history.push(c);
      if (history.length > 5) history.shift();
      const last = history.slice(-3);
      if (last.length === 3 && Math.max(...last) - Math.min(...last) < 40) {
        cents = median(history);
        precise = Boolean(fine);
        lastHeard = now;
      }
    }
  }

  const silent = now - lastHeard;
  if (cents === null || silent > FORGET_AFTER) {
    if (cents !== null) resetReading();
    setState('wait');
  } else if (silent > FADE_AFTER) {
    history = [];
    hold = 0;
    setState('fading');
  } else if (Math.abs(cents) <= IN_TUNE) {
    if (precise) hold = Math.min(HOLD_SECONDS, hold + dt);
    if (hold >= HOLD_SECONDS && !tuned.has(current)) {
      tuned.add(current);
      navigator.vibrate?.(35);
      renderPins();
    }
    setState('tuned');
  } else {
    hold = Math.max(0, hold - dt * 3);
    if (Math.abs(cents) > SLIPPED && tuned.delete(current)) renderPins();
    setState('off-pitch');
  }
}

/* ---------- Text och knappar ---------- */

const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const decimal = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

let spoken = '';
let spokenAt = 0;
function announce(text) {
  const now = performance.now();
  if (text === spoken || now - spokenAt < 2000) return;
  spoken = text;
  spokenAt = now;
  $('live').textContent = text;
}

function describeOffset(c) {
  const abs = Math.round(Math.abs(c));
  return abs < 100 ? `${abs} cent` : `${decimal.format(abs / 100)} halvtoner`;
}

function stringLabel(i) {
  const count = tuning.midi.length;
  if (i === 0) return `Sträng ${count}, den tjockaste`;
  if (i === count - 1) return 'Sträng 1, den tunnaste';
  return `Sträng ${count - i}`;
}

function setSides(c) {
  const low = c !== null && c < -IN_TUNE;
  const high = c !== null && c > IN_TUNE;
  $('low').classList.toggle('on', low);
  $('high').classList.toggle('on', high);
  setText($('low'), low ? `${describeOffset(c)} för låg` : 'För låg');
  setText($('high'), high ? `${describeOffset(c)} för hög` : 'För hög');
}

function setState(state) {
  if (body.dataset.state !== state) body.dataset.state = state;
  const next = nextString();
  body.classList.toggle('done', next === null && locked === null);

  if (state === 'wait') {
    const wanted = locked ?? next;
    setSides(null);
    if (wanted === null) {
      setText($('word'), 'Alla är stämda');
      setText($('detail'), 'Slå an var och en igen som kontroll');
      announce('Alla strängar är stämda');
    } else {
      renderNote(wanted);
      setText($('word'), 'Slå an strängen');
      setText($('detail'), stringLabel(wanted));
      announce(`Slå an ${tuning.notes[wanted]}. ${stringLabel(wanted)}`);
    }
  } else if (state === 'tone') {
    setSides(null);
    renderNote(current);
    setText($('word'), 'Så ska det låta');
    setText($('detail'), stringLabel(current));
  } else if (state === 'tuned') {
    setSides(null);
    renderNote(current);
    if (tuned.has(current)) {
      setText($('word'), 'Stämd!');
      setText($('detail'), next === null ? 'Alla strängar är klara' : `Nu är det dags för ${tuning.notes[next]}, sträng ${tuning.midi.length - next}`);
      announce(`${tuning.notes[current]} är stämd`);
    } else {
      setText($('word'), 'Där!');
      setText($('detail'), 'Låt strängen klinga');
    }
  } else if (state === 'off-pitch') {
    setSides(cents);
    renderNote(current);
    const word = cents < 0 ? 'Spänn strängen' : 'Lossa strängen';
    setText($('word'), word);
    setText($('detail'), 'Vrid stämskruven tills den står rak');
    announce(`${tuning.notes[current]}: ${word}`);
  }
  syncPins();
  renderLine();
}

function renderNote(index) {
  const note = $('note');
  const name = tuning.notes[index];
  if (note.textContent === name) return;
  note.textContent = name[0];
  if (name[1]) {
    const sup = document.createElement('sup');
    sup.textContent = name[1];
    note.append(sup);
  }
}

function renderPins() {
  const pins = $('pins');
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
    setText(pin.lastChild, tuned.has(i) ? '✓ Stämd' : `Sträng ${tuning.notes.length - i}`);
    pin.classList.toggle('tuned', tuned.has(i));
    pin.setAttribute('aria-label', `Sträng ${tuning.notes.length - i}, ${name}${tuned.has(i) ? ', stämd' : ''}`);
  });
  syncPins();
}

function syncPins() {
  const next = analyser && locked === null ? nextString() : null;
  [...$('pins').children].forEach((pin, i) => {
    pin.classList.toggle('active', i === current);
    pin.classList.toggle('next', i === next && i !== current);
    const pressed = String(i === locked);
    if (pin.getAttribute('aria-pressed') !== pressed) pin.setAttribute('aria-pressed', pressed);
  });
}

let installPrompt = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function renderLine() {
  const off = body.dataset.state === 'off';
  let hint = 'Tryck på en sträng för att höra hur den ska låta';
  let action = '';
  if (locked !== null) action = 'Hitta strängen automatiskt';
  else if (off && installPrompt) action = 'Installera som app';
  else if (off && isIOS && !standalone) hint = 'Installera: tryck på Dela och välj Lägg till på hemskärmen';
  setText($('hint'), action ? '' : hint);
  setText($('action'), action);
  $('action').hidden = !action;
}

$('pins').addEventListener('click', (e) => {
  const pin = e.target.closest('.pin');
  if (!pin) return;
  locked = Number(pin.dataset.index);
  resetReading();
  playTone(locked);
  setState('tone');
});

$('action').addEventListener('click', async () => {
  if (locked !== null) {
    locked = null;
    stopTone();
    resetReading();
    setState(analyser ? 'wait' : 'off');
  } else if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    await prompt.prompt();
    renderLine();
  }
});

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  renderLine();
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  renderLine();
});

$('start').addEventListener('click', startMic);

$('tuning').append(...TUNINGS.map((t) => new Option(t.name, t.id, false, t === tuning)));
$('tuning').addEventListener('change', (e) => {
  tuning = TUNINGS.find((t) => t.id === e.target.value);
  store.set('tuning', tuning.id);
  targetChanged();
});
for (let hz = 430; hz <= 446; hz++) $('a4').append(new Option(`A = ${hz} Hz`, hz, false, hz === a4));
$('a4').addEventListener('change', (e) => {
  a4 = Number(e.target.value);
  store.set('a4', a4);
  targetChanged();
});

function targetChanged() {
  locked = null;
  stopTone();
  tuned.clear();
  resetReading();
  renderPins();
  setState(analyser ? 'wait' : 'off');
  kick();
}

/* ---------- Ritning: strängen är mätaren ---------- */

function layout() {
  const hole = $('hole').getBoundingClientRect();
  const stage = document.querySelector('.stage').getBoundingClientRect();
  view.w = innerWidth;
  view.h = innerHeight;
  view.x = hole.left + hole.width / 2;
  view.y = hole.top + hole.height / 2;
  view.r = hole.width / 2;
  view.top = stage.top;
  view.bottom = stage.bottom;
  view.unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
  // Taket på antalet pixlar håller ritningen snabb när mobilen visar datorversionen.
  const dpr = Math.min(devicePixelRatio || 1, 3, Math.sqrt(5e6 / (view.w * view.h)));
  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  body.style.setProperty('--cx', `${view.x}px`);
  body.style.setProperty('--cy', `${view.y}px`);
  body.style.setProperty('--r', `${view.r}px`);
  kick();
}

// Känsligast nära mitten, full böj vid 50 cent.
const bendFor = (c) => Math.sign(c) * Math.min(1, Math.abs(c) / 50) ** 0.75 * view.r * 0.84;

function strokeString(bend, dx = 0) {
  const { x, y, top, bottom } = view;
  const steps = 48;
  g.beginPath();
  for (let i = 0; i <= steps; i++) {
    const py = top + ((bottom - top) * i) / steps;
    const v = py < y ? (0.5 * (py - top)) / (y - top) : 0.5 + (0.5 * (py - y)) / (bottom - y);
    g.lineTo(x + dx + bend * Math.sin(Math.PI * v), py);
  }
  g.stroke();
}

function disc(x, y, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function draw() {
  const { x, y, r, w, h } = view;
  g.clearRect(0, 0, w, h);
  disc(x, y, r, '#1c0c07');

  // Rosetten fylls medan strängen hålls stämd.
  const segments = 60;
  const step = (Math.PI * 2) / segments;
  const lit = Math.round((hold / HOLD_SECONDS) * segments);
  g.lineWidth = r * 0.085;
  for (let i = 0; i < segments; i++) {
    const a = -Math.PI / 2 + i * step;
    g.strokeStyle = i < lit ? '#fffaf0' : '#4a1c0e';
    g.beginPath();
    g.arc(x, y, r * 1.115, a + 0.018, a + step - 0.018);
    g.stroke();
  }

  if (body.dataset.state !== 'off') {
    for (const c of [10, 25, 50]) {
      disc(x - bendFor(c), y, r * 0.018, '#b08a62');
      disc(x + bendFor(c), y, r * 0.018, '#b08a62');
    }
    // Inlägget i mitten visar området där strängen räknas som stämd.
    const pearl = bendFor(IN_TUNE) + r * 0.05;
    disc(x, y, pearl, '#51301d');
    if (view.lamp > 0.01) {
      const glow = g.createRadialGradient(x, y, pearl, x, y, r);
      glow.addColorStop(0, `rgba(255, 170, 50, ${0.5 * view.lamp})`);
      glow.addColorStop(1, 'rgba(255, 170, 50, 0)');
      disc(x, y, r, glow);
      g.globalAlpha = view.lamp;
      disc(x, y, pearl, '#ffc14d');
      g.globalAlpha = 1;
    }
  }

  // Pilen visar vart strängen ska: till den streckade linjen i mitten.
  if (body.dataset.state === 'off-pitch' && Math.abs(view.bend) > r * 0.1) {
    const dir = -Math.sign(view.bend);
    const ay = y - r * 0.42;
    const from = x + view.bend * 0.97 + dir * r * 0.1;
    const head = r * 0.1;
    g.strokeStyle = '#ffc14d';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 2 * view.unit;
    g.setLineDash([2 * view.unit, 9 * view.unit]);
    g.beginPath();
    g.moveTo(x, y - r * 0.94);
    g.lineTo(x, y + r * 0.94);
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = r * 0.045;
    g.beginPath();
    if ((x - from) * dir > head) {
      g.moveTo(from, ay);
      g.lineTo(x, ay);
    }
    g.moveTo(x - dir * head, ay - head);
    g.lineTo(x, ay);
    g.lineTo(x - dir * head, ay + head);
    g.stroke();
    g.lineCap = 'butt';
  }

  // Tjockare sträng ju lägre ton.
  const width = view.unit * Math.max(2.6, 7.5 - (current ?? locked ?? nextString() ?? 2) * 0.95);
  g.lineJoin = 'round';
  g.lineWidth = width;
  g.strokeStyle = 'rgba(28, 12, 7, 0.4)';
  strokeString(view.bend, width * 0.7);
  const swing = reducedMotion.matches ? 0 : view.amp * r * 0.085;
  if (swing > 0.4) {
    g.strokeStyle = 'rgba(246, 234, 210, 0.2)';
    for (const p of [-1, -0.8, -0.45, 0.45, 0.8, 1]) strokeString(view.bend + swing * p);
  }
  g.strokeStyle = '#f6ead2';
  strokeString(view.bend);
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
    if (body.dataset.state === 'tone') {
      stopTone();
      resetReading();
      setState(analyser ? 'wait' : 'off');
    }
    if (analyser && now - lastRead >= READ_MS) {
      const since = Math.min(0.2, (now - lastRead) / 1000);
      lastRead = now;
      measure(now, since);
    }
  }

  const goal = cents === null ? 0 : bendFor(cents);
  view.bend += (goal - view.bend) * (1 - Math.exp(-dt * 12));
  view.amp *= Math.exp(-dt * 2.2);
  view.lamp += ((body.dataset.state === 'tuned' ? 1 : 0) - view.lamp) * (1 - Math.exp(-dt * 10));
  draw();

  const resting = !analyser && toneUntil === 0 && view.amp < 0.01
    && Math.abs(view.bend) < 0.2 && view.lamp < 0.01;
  if (!resting) frame = requestAnimationFrame(tick);
}

function kick() {
  if (frame) return;
  lastFrame = performance.now();
  frame = requestAnimationFrame(tick);
}

renderPins();
renderLine();
new ResizeObserver(layout).observe(document.querySelector('.stage'));
addEventListener('resize', layout);
layout();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
