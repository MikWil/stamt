// Ritar appikonerna (ljudhål, rosett och sträng) utan beroenden.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v) => Math.max(0, Math.min(1, v));
const burst = [[0.3, '#f4b24a'], [0.44, '#e0892a'], [0.6, '#a63d18'], [0.76, '#5c1a10']].map(([p, c]) => [p, hex(c)]);
const DARK = hex('#1c0c07');
const IVORY = hex('#f6ead2');
const LAMP = hex('#ffc14d');

function burstAt(d) {
  if (d <= burst[0][0]) return burst[0][1];
  for (let i = 1; i < burst.length; i++) {
    const [from, a] = burst[i - 1];
    const [to, b] = burst[i];
    if (d <= to) return mix(a, b, (d - from) / (to - from));
  }
  return burst.at(-1)[1];
}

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
      const d = Math.hypot(px, py);
      let c = burstAt(d);
      c = mix(c, DARK, cover(Math.abs(d - 0.315) - 0.012));
      c = mix(c, DARK, cover(d - 0.265));
      c = mix(c, LAMP, cover(d - 0.085));
      c = mix(c, DARK, 0.45 * cover(Math.abs(px - 0.014) - 0.02));
      c = mix(c, IVORY, cover(Math.abs(px) - 0.02));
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
