import test from 'node:test';
import assert from 'node:assert/strict';
import { Steady } from '../steady.js';
import { random } from './strings.mjs';

// Matar in en ton i taget var 40:e ms och samlar allt som ändras på skärmen.
function play(steady, string, seconds, cents, from = 0) {
  const events = [];
  for (let ms = 0; ms < seconds * 1000; ms += 40) {
    const before = `${steady.string} ${steady.side} ${steady.near}`;
    const change = steady.hear(string, cents(ms / 1000), true, from + ms);
    if (change) events.push(change);
    if (ms && `${steady.string} ${steady.side} ${steady.near}` !== before) events.push('råd');
  }
  return events;
}

test('en ren sträng blir stämd en gång, inom en sekund', () => {
  const next = random(3);
  const steady = new Steady();
  assert.deepEqual(play(steady, 0, 1, () => 1 + 2 * (next() - 0.5)), ['tuned']);
  assert.deepEqual(play(steady, 0, 4, () => 1 + 2 * (next() - 0.5), 1000), []);
});

test('tonen måste stå still, det räcker inte att passera målet', () => {
  const steady = new Steady();
  assert.ok(!play(steady, 0, 4, (t) => -20 + 10 * t).includes('tuned'));
});

test('tre cent fel blir inte stämd', () => {
  const next = random(4);
  assert.ok(!play(new Steady(), 0, 4, () => 3 + next() - 0.5).includes('tuned'));
});

test('en stämd sträng behåller bocken vid ett hårt anslag men inte om den glider iväg', () => {
  const steady = new Steady();
  steady.tuned.add(0);
  assert.ok(!play(steady, 0, 3, (t) => 15 * Math.exp(-t / 0.3)).includes('slipped'));
  assert.ok(play(steady, 0, 3, () => 9, 4000).includes('slipped'));
});

test('rådet hoppar inte när tonen darrar runt målet', () => {
  const next = random(5);
  const events = play(new Steady(), 0, 4, () => -1 + 6 * (next() - 0.5));
  assert.equal(events.filter((e) => e === 'råd').length, 0);
});

test('en kort störning byter inte sträng, ett riktigt anslag gör det', () => {
  const steady = new Steady();
  play(steady, 0, 1, () => -20);
  play(steady, 3, 0.2, () => 5, 1000);
  assert.equal(steady.string, 0);
  play(steady, 3, 0.5, () => 5, 1200);
  assert.equal(steady.string, 3);
});
