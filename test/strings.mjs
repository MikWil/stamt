// Anslag som de låter i en mobilmikrofon: svag bas, styva övertoner, plektrumljud,
// avklingning, rumsbrus, nätbrum och grannsträngar som klingar med.
import { midiToHz } from '../pitch.js';

const STIFFNESS = (midi) => (midi < 43 ? 1.3e-4 : midi < 48 ? 7e-5 : midi < 53 ? 4e-5 : midi < 57 ? 9e-5 : 3e-5);

export function random(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function pluck({
  midi, off = 0, sr = 48000, length = 2.4, wait = 0.3, seed = 1,
  level = -30, noise = -65, hum = -75, bass = 200, ringing = 0, strings = [40, 45, 50, 55, 59, 64],
}) {
  const next = random(seed * 7919 + midi);
  const x = new Float32Array(Math.round(length * sr));
  const start = Math.round(wait * sr);
  const f0 = midiToHz(midi) * 2 ** (off / 1200);

  const add = (base, stiffness, gain, glide) => {
    for (let k = 1; k <= 16; k++) {
      const f = base * k * Math.sqrt(1 + stiffness * k * k);
      if (f > 6000) break;
      const cut = (f / bass) ** 4;
      const a = (gain * Math.abs(Math.sin(Math.PI * k * 0.17)) * Math.sqrt(cut / (1 + cut)) * (0.5 + next())) / k ** 1.1;
      const decay = 0.6 + 0.25 * k + f / 900;
      let phase = next() * 6.28;
      for (let i = start; i < x.length; i++) {
        const t = (i - start) / sr;
        phase += (2 * Math.PI * f * 2 ** ((glide * Math.exp(-t / 0.2)) / 1200)) / sr;
        x[i] += a * Math.exp(-decay * t) * Math.min(1, t / 0.003) * Math.sin(phase);
      }
    }
  };
  add(f0, STIFFNESS(midi), 1, 8);
  if (ringing) for (const m of strings) if (m !== midi) add(midiToHz(m), STIFFNESS(m), ringing * (0.4 + next()), 0);
  for (let i = start; i < start + 0.015 * sr; i++) x[i] += 0.5 * (next() * 2 - 1) * Math.exp(-(i - start) / (0.004 * sr));

  const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  const gain = 10 ** (level / 20) / peak;
  const hiss = 1.5 * 10 ** (noise / 20);
  const mains = 1.4 * 10 ** (hum / 20);
  let deep = 0, mid = 0, high = 0;
  for (let i = 0; i < x.length; i++) {
    const w = next() * 2 - 1;
    deep = 0.997 * deep + 0.03 * w;
    mid = 0.96 * mid + 0.08 * w;
    high = 0.6 * high + 0.3 * w;
    const buzz = Math.sin((2 * Math.PI * 50 * i) / sr) + 0.5 * Math.sin((2 * Math.PI * 150 * i) / sr);
    x[i] = Math.round((x[i] * gain + hiss * (deep + mid + high) + mains * buzz) * 32768) / 32768;
  }
  return { x, start: wait, hz: (t) => f0 * Math.sqrt(1 + STIFFNESS(midi)) * 2 ** ((8 * Math.exp(-Math.max(0, t) / 0.2)) / 1200) };
}
