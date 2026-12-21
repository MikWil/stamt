// Hittar tonhöjden hos en gitarrsträng i mobilmikrofonens ljud. Ingen fast volymgräns:
// det som avgör är hur tydligt ljudet upprepar sig, inte hur starkt det är.

export const BUFFER = 8192;
const MAX_HZ = 520;
const LOWEST = 82.4;     // låga E, om inget annat sägs
const SILENCE = 2e-5;    // mikrofonen är avstängd eller helt tyst
const PARTIALS = 5;

// Hur lågt det är värt att leta när stämningens lägsta sträng ligger på lowest Hz.
// Under humLimit kan ljudet vara elnätets 50 eller 60 Hz i stället för en sträng.
const searchFrom = (lowest) => Math.min(55, lowest * 0.8);
const humLimit = (lowest) => Math.min(64, lowest * 0.88);

export const midiToHz = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const centsBetween = (freq, target) => 1200 * Math.log2(freq / target);
export function median(values) {
  const s = [...values].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* ---------- Grovsökning ---------- */

// Andra ordningens filter, körs två gånger för brantare kant.
function biquad(x, type, freq, rate) {
  const w = (2 * Math.PI * freq) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b1 = (type === 'low' ? 1 - cos : -(1 + cos)) / a0;
  const b0 = Math.abs(b1) / 2;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = type === 'low' ? x[0] : 0, x2 = x1, y1 = x1, y2 = x1;
  if (type === 'high') x1 = x2 = x[0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
}

/**
 * Letar upp hur långt ljudet måste förskjutas för att likna sig självt.
 * @param {number|null} near senast hörda ton, får företräde om den fortfarande passar
 * @param {number} lowest stämningens lägsta sträng i Hz
 * @returns clarity: 1 är en helt ren ton. octaveUp: hur bra tonen en oktav upp passar i jämförelse.
 */
export function detectPitch(input, sampleRate, near = null, lowest = LOWEST) {
  const n = input.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += input[i];
  mean /= n;
  let power = 0;
  for (let i = 0; i < n; i++) power += (input[i] - mean) ** 2;
  const rms = Math.sqrt(power / n);
  if (rms < SILENCE) return { freq: null, clarity: 0, rms };

  const x = Float32Array.from(input);
  biquad(x, 'high', 70, sampleRate);
  if (lowest < 60) biquad(x, 'high', 70, sampleRate); // brummet ligger mitt bland de lägsta strängarna
  biquad(x, 'low', 1100, sampleRate);
  biquad(x, 'low', 1100, sampleRate);

  const step = Math.max(1, Math.round(sampleRate / 12000));
  const rate = sampleRate / step;
  const skip = Math.round(sampleRate * 0.008); // filtrets insvängning
  const m = Math.floor((n - skip) / step);
  const d = new Float32Array(m);
  for (let i = 0; i < m; i++) d[i] = x[skip + i * step];

  const maxLag = Math.ceil(rate / searchFrom(lowest)) + 1;
  const minLag = Math.floor(rate / MAX_HZ);
  const like = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let same = 0;
    let energy = 0;
    for (let i = 0, end = m - lag; i < end; i++) {
      const a = d[i];
      const b = d[i + lag];
      same += a * b;
      energy += a * a + b * b;
    }
    like[lag] = energy > 0 ? (2 * same) / energy : 0;
  }

  const peaks = [];
  let top = 0;
  let wasNegative = false;
  for (let lag = 2; lag < maxLag; lag++) {
    if (like[lag] < 0) wasNegative = true;
    if (!wasNegative || lag < minLag || like[lag] < like[lag - 1] || like[lag] <= like[lag + 1]) continue;
    const a = like[lag - 1], b = like[lag], c = like[lag + 1];
    const shift = (a - c) / (2 * (a - 2 * b + c));
    const value = b - 0.25 * (a - c) * shift;
    peaks.push({ freq: rate / (lag + shift), value });
    top = Math.max(top, value);
  }
  if (!(top > 0)) return { freq: null, clarity: 0, rms };
  const held = near && peaks.find((p) => Math.abs(centsBetween(p.freq, near)) < 70 && p.value > top * 0.8);
  const best = held || peaks.find((p) => p.value >= top * 0.9);
  const above = peaks.find((p) => Math.abs(centsBetween(p.freq, best.freq * 2)) < 60);
  return { freq: best.freq, clarity: best.value, octaveUp: above ? above.value / best.value : 0, rms };
}

/* ---------- Finmätning ---------- */

let fade = new Float32Array(0);

// Styrka och fas för en enda frekvens i n sampel från start.
function probe(x, start, n, freq, sampleRate) {
  if (fade.length !== n) {
    fade = new Float32Array(n).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
  }
  const step = (2 * Math.PI * freq) / sampleRate;
  const turnRe = Math.cos(step);
  const turnIm = Math.sin(step);
  let re = 1;
  let im = 0;
  let sumRe = 0;
  let sumIm = 0;
  for (let i = 0; i < n; i++) {
    const v = x[start + i] * fade[i];
    sumRe += v * re;
    sumIm -= v * im;
    const next = re * turnRe - im * turnIm;
    im = re * turnIm + im * turnRe;
    re = next;
  }
  return { level: Math.hypot(sumRe, sumIm), phase: Math.atan2(sumIm, sumRe) };
}

// Har freq egna udda deltoner, eller hör allt som låter till tonen en oktav upp?
// En delton räknas bara om den sticker upp ur bruset runt omkring. De som hamnar så nära
// elnätets brum att de inte går att skilja från det byts mot nästa udda delton.
const MAINS = [50, 60, 150, 180];
const BLUR = 12; // Hz, så breda är topparna i en buffert
function hasOwnPartials(x, sampleRate, freq, hum) {
  const level = (k) => probe(x, 0, x.length, k * freq, sampleRate).level;
  const even = Math.hypot(level(2), level(4), level(6));
  const clear = [1, 3, 5, 7, 9].filter((k) => MAINS.every((hz) => Math.abs(k * freq - hz) > BLUR));
  const odd = clear.slice(0, 3).map((k) => {
    if (k * freq < hum) return 0;
    const v = level(k);
    if (v < even * 0.08) return 0;
    return v > 2.5 * Math.max(level(k - 0.3), level(k + 0.3)) ? v : 0;
  });
  return odd.filter(Boolean).length >= 2 && Math.hypot(...odd) > even * 0.14;
}

// En svag grundton kan få tonen att se ut att ligga en oktav för högt, och brum eller
// medklingande strängar kan få den att se ut att ligga en oktav för lågt.
export function fixOctave(x, sampleRate, { freq, octaveUp }, lowest = LOWEST) {
  const hum = humLimit(lowest);
  if (!isSteady(x)) return freq; // anslaget innehåller alla frekvenser och säger inget
  if (octaveUp > (freq < hum ? 0.8 : 0.93) && !hasOwnPartials(x, sampleRate, freq, hum)) return freq * 2;
  return freq / 2 >= hum && hasOwnPartials(x, sampleRate, freq / 2, hum) ? freq / 2 : freq;
}

function isSteady(x) {
  const half = x.length >> 1;
  let before = 0;
  let after = 0;
  for (let i = 0; i < half; i++) {
    before += x[i] ** 2;
    after += x[i + half] ** 2;
  }
  return before > after * 0.35;
}

/**
 * Varje delton jämförs med sig själv en halv buffert senare: hur långt fasen vridit
 * sig ger frekvensen på bråkdelar av en cent. Riktiga strängars övertoner ligger lite
 * för högt, mer ju högre upp man kommer, så de räknas om till grundtonen.
 * @returns {number|null} null om ljudet inte är jämnt nog, till exempel i anslaget
 */
export function refinePitch(x, sampleRate, rough) {
  const half = x.length >> 1;
  const found = [];
  let guess = rough; // skärps för varje delton, så att höga deltoner inte räknas ett varv fel
  for (let k = 1; k <= PARTIALS && k * rough < 1500; k++) {
    const first = probe(x, 0, half, k * guess, sampleRate);
    const second = probe(x, half, half, k * guess, sampleRate);
    if (second.level > first.level * 2.5 || first.level > second.level * 10) continue; // anslag
    const turned = second.phase - first.phase - (2 * Math.PI * k * guess * half) / sampleRate;
    const error = turned - 2 * Math.PI * Math.round(turned / (2 * Math.PI));
    const freq = guess + (error * sampleRate) / (2 * Math.PI * half * k);
    if (Math.abs(centsBetween(freq, rough)) > 30) continue;
    found.push({ k, freq, level: Math.min(first.level, second.level) });
    const loudest = found.reduce((a, b) => (b.level * b.k > a.level * a.k ? b : a));
    guess = loudest.freq;
  }
  if (!found.length) return null;
  const top = Math.max(...found.map((p) => p.level));
  const middle = median(found.filter((p) => p.level > top * 0.1).map((p) => p.freq));
  const good = found.filter((p) => p.level > top * 0.04 && Math.abs(centsBetween(p.freq, middle)) < 6);
  if (!good.length) return null;

  // Styvhet: f(k)/k = f0 * (1 + B k² / 2), alltså en rät linje i k².
  let w = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of good) {
    const weight = (p.k * p.level) ** 2;
    const px = p.k * p.k;
    const py = p.freq - rough;
    w += weight; sx += weight * px; sy += weight * py; sxx += weight * px * px; sxy += weight * px * py;
  }
  const spread = sxx - (sx * sx) / w;
  const slope = spread > 1e-3 * sxx ? (sxy - (sx * sy) / w) / spread : 0;
  const stiff = Math.max(0, Math.min(0.0001 * rough, slope));
  return rough + (sy - stiff * sx) / w;
}
