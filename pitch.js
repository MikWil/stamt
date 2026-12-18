// Tonhöjdsdetektering enligt YIN: hittar den kortaste period som signalen
// upprepar sig med. Fungerar även när mobilmikrofonen tappar grundtonen.

const MIN_HZ = 50;
const MAX_HZ = 700;
const THRESHOLD = 0.15;
const MIN_RMS = 0.0012;

let diff = new Float32Array(0);

/** @returns {{freq: number|null, rms: number}} */
export function detectPitch(x, sampleRate) {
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

export const midiToHz = (midi, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const centsBetween = (freq, target) => 1200 * Math.log2(freq / target);

export function median(values) {
  const s = [...values].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
