import test from 'node:test';
import assert from 'node:assert/strict';
import { BUFFER, centsBetween, midiToHz } from '../pitch.js';
import { Tracker } from '../tracker.js';
import { GROUPS, TUNINGS, search } from '../tunings.js';
import { pluck } from './strings.mjs';

const byId = (id) => TUNINGS.find((t) => t.id === id);

test('varje stämning är rimlig och finns bara en gång', () => {
  assert.equal(new Set(TUNINGS.map((t) => t.id)).size, TUNINGS.length);
  assert.equal(new Set(TUNINGS.map((t) => t.name)).size, TUNINGS.length);
  assert.equal(new Set(TUNINGS.map((t) => t.midi.join())).size, TUNINGS.length);
  const count = { '7-strängad': 7, '8-strängad': 8 };
  for (const group of GROUPS) for (const t of group.tunings) {
    assert.equal(t.midi.length, count[group.name] ?? 6, t.name);
    for (const m of t.midi) assert.ok(m >= 27 && m <= 67, `${t.name}: ${m}`);
    if (t.id !== 'nashville') t.midi.forEach((m, i) => assert.ok(!i || m > t.midi[i - 1], t.name));
  }
});

test('standard och drop är förskjutna rätt', () => {
  const down = (n, drop = 0) => [40, 45, 50, 55, 59, 64].map((m, i) => m - n - (i ? 0 : drop));
  ['standard', 'half-down', 'whole-down', 'std-cs', 'std-c', 'std-b', 'std-as', 'std-a']
    .forEach((id, i) => assert.deepEqual(byId(id).midi, down(i), id));
  assert.deepEqual(byId('up-half').midi, down(-1));
  ['drop-d', 'drop-cs', 'drop-c', 'drop-b', 'drop-as', 'drop-a', 'drop-gs', 'drop-g']
    .forEach((id, i) => assert.deepEqual(byId(id).midi, down(i, 2), id));
});

test('sökningen hittar det man skriver', () => {
  const first = { 'D standard': 'whole-down', 'd#': 'half-down', 'drop c': 'drop-c', 'e a d g b e': 'standard', dadgad: 'dadgad', 'open g': 'open-g', 'öppen d': 'open-d', 'C♯ standard': 'std-cs' };
  for (const [query, id] of Object.entries(first)) assert.equal(search(query)[0]?.id, id, query);
  assert.equal(search('zzz').length, 0);
});

for (const id of ['std-a', 'drop-g', '7-std', '8-std']) {
  test(`hör alla strängar i ${byId(id).name}`, () => {
    const { midi } = byId(id);
    midi.forEach((m, i) => {
      const { x, start, hz } = pluck({ midi: m, off: -12, seed: i + 4, level: -38, noise: -68, bass: 250, length: 1.8 });
      const tracker = new Tracker();
      tracker.targets(midi, 440);
      let right = 0;
      let all = 0;
      for (let end = BUFFER; end < x.length; end += 2880) {
        tracker.hear(x.subarray(end - BUFFER, end), 48000, end / 48);
        const t = end / 48000 - start;
        if (t < 0.25) continue;
        all++;
        if (tracker.string === i && Math.abs(centsBetween(tracker.freq, hz(t - 0.085))) < 5) right++;
      }
      assert.ok(right / all > 0.85, `sträng ${midi.length - i}, ${midiToHz(m).toFixed(1)} Hz: ${right}/${all}`);
    });
  });
}
