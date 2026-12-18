import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, midiToHz, centsBetween } from '../pitch.js';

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
