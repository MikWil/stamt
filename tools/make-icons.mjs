// Ritar appikonerna (skala och markör) utan beroenden.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(1, v));
const GREEN = hex('#087a48');
const WHITE = hex('#ffffff');

function chunk(type, data) {
  const content = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(content.length + 8);
  out.writeUInt32BE(data.length, 0);
  content.copy(out, 4);
  out.writeUInt32BE(crc32(content), content.length + 4);
  return out;
}

function render(size) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  const cover = (sd) => clamp(0.5 - sd * size); // sd < 0 är innanför formen
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size - 0.5;
      const py = (y + 0.5) / size - 0.5;
      const bar = (cx, half, from, to) => cover(Math.max(Math.abs(px - cx) - half, from - py, py - to));
      let c = GREEN;
      for (const [cx, to] of [[0.15, 0.17], [0.29, 0.11]]) {
        c = mix(c, WHITE, 0.6 * Math.max(bar(cx, 0.018, 0.02, to), bar(-cx, 0.018, 0.02, to)));
      }
      // Markören: en droppe som pekar ner på mittstrecket
      const tip = Math.max(Math.abs(px) - (0.1006 * (0.05 - py)) / 0.155, -0.105 - py, py - 0.05);
      c = mix(c, WHITE, Math.max(cover(Math.hypot(px, py + 0.17) - 0.12), cover(tip), bar(0, 0.026, 0, 0.3)));
      for (let i = 0; i < 3; i++) raw[y * stride + 1 + x * 3 + i] = Math.round(c[i]);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL('../icons/', import.meta.url), { recursive: true });
for (const size of [32, 180, 192, 512]) {
  writeFileSync(new URL(`../icons/icon-${size}.png`, import.meta.url), render(size));
}
