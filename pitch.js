// Tonhöjdsdetektering enligt YIN: hittar den kortaste period som signalen
// upprepar sig med. Fungerar även när mobilmikrofonen tappar grundtonen.

const MIN_HZ = 50;
const MAX_HZ = 700;
const THRESHOLD = 0.15;
const MIN_RMS = 0.0012;
const MAX_STIFFNESS = 0.0002;

const LOWPASS_HZ = 900;
const HUM_HZ = 64; // under detta kan det vara elnätets 50 eller 60 Hz

let diff = new Float32Array(0);
let smooth = new Float32Array(0);

// Tar bort brus och höga övertoner som annars stör sökandet efter grundtonen.
function lowpass(input, sampleRate) {
  if (smooth.length !== input.length) smooth = new Float32Array(input.length);
  const k = 1 - Math.exp((-2 * Math.PI * LOWPASS_HZ) / sampleRate);
  let a = input[0];
  let b = a;
  for (let i = 0; i < input.length; i++) {
    a += k * (input[i] - a);
    b += k * (a - b);
    smooth[i] = b;
  }
  return smooth;
}

/** @returns {{freq: number|null, rms: number}} */
export function detectPitch(input, sampleRate) {
  const x = lowpass(input, sampleRate);
  const n = x.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i];
  mean /= n;
  let power = 0;
  for (let i = 0; i < n; i++) power += (x[i] - mean) ** 2;
  const rms = Math.sqrt(power / n);
  if (rms < MIN_RMS) return { freq: null, rms };

  const tauMin = Math.floor(sampleRate / MAX_HZ);
  const tauMax = Math.min(Math.ceil(sampleRate / MIN_HZ), n >> 1);
  const w = n - tauMax - 1;
  if (diff.length < tauMax + 2) diff = new Float32Array(tauMax + 2);

  let sum = 0;
  let prev = 1;
  let dip = -1; // tau för lägsta punkten i den första dal som går under tröskeln
  let dipValue = 1;

  for (let tau = 1; tau <= tauMax; tau++) {
    let d = 0;
    for (let j = 0; j < w; j++) {
      const e = x[j] - x[j + tau];
      d += e * e;
    }
    diff[tau] = d;
    sum += d;
    const norm = sum > 0 ? (d * tau) / sum : 1;

    if (tau >= tauMin) {
      if (norm < THRESHOLD && norm < dipValue) {
        dip = tau;
        dipValue = norm;
      } else if (dip > 0 && norm > prev) {
        break; // förbi dalens botten
      }
    }
    prev = norm;
  }
  if (dip < 2 || dip >= tauMax) return { freq: null, rms };

  // Parabel genom tre punkter ger precision under en sampel.
  const a = diff[dip - 1];
  const b = diff[dip];
  const c = diff[dip + 1];
  const curve = a - 2 * b + c;
  const shift = curve > 0 ? (a - c) / (2 * curve) : 0;
  return { freq: sampleRate / (dip + Math.max(-1, Math.min(1, shift))), rms };
}

const PARTIALS = 6;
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
function hasOwnPartials(x, sampleRate, freq) {
  const half = x.length >> 1;
  const level = (k) => probe(x, half, half, k * freq, sampleRate).level;
  const even = Math.hypot(level(2), level(4), level(6));
  const odd = [1, 3, 5].map((k) => (k * freq < HUM_HZ ? 0 : level(k)));
  return odd.filter((v) => v > even * 0.04).length >= 2 && Math.hypot(...odd) > even * 0.07;
}

// En svag grundton kan få tonen att se ut att ligga en oktav för högt, och brum från
// elnätet kan få den att se ut att ligga en oktav för lågt. Deltonerna avslöjar vilket.
export function fixOctave(x, sampleRate, freq) {
  if (freq < HUM_HZ) return hasOwnPartials(x, sampleRate, freq) ? freq : freq * 2;
  return freq / 2 >= MIN_HZ && hasOwnPartials(x, sampleRate, freq / 2) ? freq / 2 : freq;
}

/**
 * Finmäter en ton som detectPitch redan hittat. Varje delton jämförs med sig själv
 * en halv buffert senare: hur långt fasen vridit sig ger frekvensen på bråkdelar av
 * en cent. Deltonerna i en riktig sträng ligger lite för högt, mer ju högre upp man
 * kommer, så de räknas om till strängens grundton.
 * @returns {number|null} null om ljudet inte är jämnt nog, till exempel precis i anslaget
 */
export function refinePitch(x, sampleRate, rough) {
  const half = x.length >> 1;
  const found = [];
  for (let k = 1; k <= PARTIALS && k * rough < 1500; k++) {
    const first = probe(x, 0, half, k * rough, sampleRate);
    const second = probe(x, half, half, k * rough, sampleRate);
    const before = first.level;
    const after = second.level;
    if (after > before * 2 || before > after * 8) continue; // anslag eller störning
    const turned = second.phase - first.phase - (2 * Math.PI * k * rough * half) / sampleRate;
    const error = turned - 2 * Math.PI * Math.round(turned / (2 * Math.PI));
    const freq = rough + (error * sampleRate) / (2 * Math.PI * half * k);
    if (Math.abs(centsBetween(freq, rough)) < 25) found.push({ k, freq, level: Math.min(before, after) });
  }
  if (!found.length) return null;
  const loudest = Math.max(...found.map((p) => p.level));

  // Styvhet: f(k)/k = f0 * (1 + B k² / 2). Anpassa en rät linje i k², viktad efter styrka.
  let w = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of found) {
    if (p.level < loudest * 0.03) continue;
    const weight = (p.k * p.level) ** 2;
    const px = p.k * p.k;
    const py = p.freq - rough;
    w += weight; sx += weight * px; sy += weight * py; sxx += weight * px * px; sxy += weight * px * py;
  }
  const spread = sxx - (sx * sx) / w;
  const slope = spread > 1e-6 * sxx ? (sxy - (sx * sy) / w) / spread : 0;
  const stiff = Math.max(0, Math.min(MAX_STIFFNESS * rough, slope));
  return rough + (sy - stiff * sx) / w;
}

export const midiToHz = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const centsBetween = (freq, target) => 1200 * Math.log2(freq / target);

export function median(values) {
  const s = [...values].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
