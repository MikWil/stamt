import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, fixOctave, refinePitch, midiToHz, centsBetween } from '../pitch.js';

const N = 4096;

// Sträng med svag grundton (som i en mobilmikrofon), övertoner och brus.
function pluck(freq, sr, { fundamental = 0.25, noise = 0.01, gain = 0.1 } = {}) {
  const x = new Float32Array(N);
  let seed = 7;
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (let k = 1; k <= 8; k++) {
      v += (k === 1 ? fundamental : 1 / k) * Math.sin((2 * Math.PI * k * freq * i) / sr + k * 1.3);
    }
    seed = (seed * 16807) % 2147483647;
    x[i] = gain * (v + noise * (seed / 1073741823 - 1));
  }
  return x;
}

for (const sr of [44100, 48000]) {
  test(`alla strängar inom 1 cent vid ${sr} Hz`, () => {
    for (const midi of [36, 38, 40, 45, 50, 55, 59, 64]) {
      for (const off of [-45, -12, -3, 0, 3, 20, 48]) {
        const f = midiToHz(midi) * 2 ** (off / 1200);
        const { freq } = detectPitch(pluck(f, sr), sr);
        assert.ok(freq, `ingen ton för midi ${midi} ${off}`);
        const err = centsBetween(freq, f);
        assert.ok(Math.abs(err) < 1, `midi ${midi} ${off}: fel ${err.toFixed(2)} cent`);
      }
    }
  });
}

test('svag ren sinuston', () => {
  const x = new Float32Array(N).map((_, i) => 0.004 * Math.sin((2 * Math.PI * 110 * i) / 48000));
  assert.ok(Math.abs(centsBetween(detectPitch(x, 48000).freq, 110)) < 1);
});

test('tystnad och vitt brus ger ingen ton', () => {
  assert.equal(detectPitch(new Float32Array(N), 48000).freq, null);
  const noise = new Float32Array(N).map(() => 0.2 * (Math.random() - 0.5));
  assert.equal(detectPitch(noise, 48000).freq, null);
});

// Som en riktig sträng i en mobil: styva övertoner, svag bas, avklingning, brus och nätbrum.
function realString(midi, stiffness, off, sr, seconds, hum = 0.0005) {
  const f0 = midiToHz(midi) * 2 ** (off / 1200);
  const x = new Float32Array(8192);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 1; k <= 12; k++) {
    const f = f0 * k * Math.sqrt(1 + stiffness * k * k);
    const bass = (f / 180) ** 2 / (1 + (f / 180) ** 2);
    const level = (0.1 * bass * Math.abs(Math.sin(k * 0.55 + 0.2))) / k;
    const phase = random() * 6.28;
    for (let i = 0; i < x.length; i++) {
      const t = seconds + i / sr;
      x[i] += level * Math.exp(-(0.5 + k * 0.35) * t) * Math.sin(2 * Math.PI * f * t + phase);
    }
  }
  for (let i = 0; i < x.length; i++) x[i] += 0.001 * (random() * 2 - 1) + hum * Math.sin((2 * Math.PI * 50 * i) / sr);
  return { x, f0: f0 * Math.sqrt(1 + stiffness) };
}

test('finmätningen är inom 1 cent på realistiska strängar', () => {
  const strings = [[40, 1.3e-4], [45, 7e-5], [50, 4e-5], [55, 9e-5], [59, 4e-5], [64, 2e-5]];
  for (const sr of [44100, 48000]) for (const [midi, stiffness] of strings) {
    for (const off of [-30, -2, 0, 2, 11]) for (const seconds of [0.3, 0.8, 1.2]) {
      const { x, f0 } = realString(midi, stiffness, off, sr, seconds);
      const rough = detectPitch(x.subarray(4096), sr).freq;
      assert.ok(rough, `ingen ton för midi ${midi} efter ${seconds} s`);
      const err = centsBetween(refinePitch(x, sr, fixOctave(x, sr, rough)), f0);
      assert.ok(Math.abs(err) < 1, `midi ${midi} ${off} efter ${seconds} s: fel ${err.toFixed(2)} cent`);
    }
  }
});

test('nätbrum flyttar inte A-strängen en oktav', () => {
  for (const sr of [44100, 48000]) for (const seconds of [0.3, 0.8, 1.5]) for (const hum of [0.001, 0.002]) {
    const { x, f0 } = realString(45, 7e-5, 0, sr, seconds, hum);
    const rough = detectPitch(x.subarray(4096), sr).freq;
    if (!rough) continue; // hellre inget svar än fel svar
    const err = centsBetween(refinePitch(x, sr, fixOctave(x, sr, rough)), f0);
    assert.ok(Math.abs(err) < 1, `efter ${seconds} s, brum ${hum}: fel ${err.toFixed(1)} cent`);
  }
});
