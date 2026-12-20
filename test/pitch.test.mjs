import test from 'node:test';
import assert from 'node:assert/strict';
import { BUFFER, centsBetween, midiToHz } from '../pitch.js';
import { Tracker } from '../tracker.js';
import { pluck, random } from './strings.mjs';

const STANDARD = [40, 45, 50, 55, 59, 64];

// Spelar upp ljudet som appen gör och samlar vad som skulle stå på skärmen.
function listen(tracker, x, sr, offset = 0) {
  const seen = [];
  for (let end = BUFFER; end < x.length; end += Math.round(sr * 0.04)) {
    const heard = tracker.hear(x.subarray(end - BUFFER, end), sr, offset + (end / sr) * 1000);
    seen.push({ at: end / sr, heard, string: tracker.string, freq: tracker.freq, cents: tracker.cents });
  }
  return seen;
}

const ROOMS = {
  'nära och tyst': { level: -25, noise: -70, bass: 150 },
  'normal telefon': { level: -38, noise: -68, bass: 250 },
  'tyst mikrofon': { level: -52, noise: -80, bass: 250, hum: -85 },
  'andra strängar klingar': { level: -35, noise: -68, bass: 200, ringing: 0.12 },
};

for (const [name, room] of Object.entries(ROOMS)) {
  test(`hör rätt sträng och rätt ton: ${name}`, () => {
    let right = 0;
    let all = 0;
    for (const sr of [44100, 48000]) STANDARD.forEach((midi, i) => {
      for (const off of [-45, -4, 18]) {
        const { x, start, hz } = pluck({ ...room, midi, off, sr, seed: i + off + 50 });
        const tracker = new Tracker();
        tracker.targets(STANDARD, 440);
        for (const r of listen(tracker, x, sr)) {
          const t = r.at - start;
          if (t < 0.25 || t > 1.8) continue;
          all++;
          if (r.string === i && Math.abs(centsBetween(r.freq, hz(t - 0.085))) < 4) right++;
        }
      }
    });
    assert.ok(right / all > 0.95, `bara ${Math.round((100 * right) / all)} % rätt`);
  });
}

test('följer med när man byter sträng, även innan den förra tystnat', () => {
  for (const order of [[0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0], [0, 5, 1, 4, 2, 3]]) {
    const tracker = new Tracker();
    tracker.targets(STANDARD, 440);
    order.forEach((i, n) => {
      const { x } = pluck({ ...ROOMS['normal telefon'], midi: STANDARD[i], off: -12, length: 1.4, wait: 0.2, seed: n + 3 });
      assert.equal(listen(tracker, x, 48000, n * 1400).at(-1).string, i);
    });
  }
});

test('strängen på tur känns igen fast den är rejält ostämd', () => {
  const { x } = pluck({ ...ROOMS['normal telefon'], midi: 45, off: -260 });
  const tracker = new Tracker();
  tracker.targets(STANDARD, 440);
  tracker.prefer = 1;
  const end = listen(tracker, x, 48000).at(-1);
  assert.equal(end.string, 1);
  assert.ok(Math.abs(end.cents + 260) < 4);
});

test('en stämd granne tas inte för strängen på tur', () => {
  const { x } = pluck({ ...ROOMS['normal telefon'], midi: 55 });
  const tracker = new Tracker();
  tracker.targets([38, 45, 50, 55, 57, 62], 440); // DADGAD, G och A ligger nära varandra
  tracker.prefer = 4;
  assert.equal(listen(tracker, x, 48000).at(-1).string, 3);
});

test('tystnad och brus ger ingen ton', () => {
  const next = random(5);
  for (const level of [0, 0.0005, 0.02, 0.3]) {
    const x = new Float32Array(48000 * 3).map(() => level * (next() - 0.5));
    const tracker = new Tracker();
    tracker.targets(STANDARD, 440);
    assert.equal(listen(tracker, x, 48000).filter((r) => r.heard).length, 0);
  }
});
