import { median } from './pitch.js';

const IN_TUNE = 2;        // cent, så nära ska strängen ligga för att bli stämd
const SLIPPED = 5;        // cent, så fel ska en stämd sträng ligga för att bocken ska försvinna
const CALM = 4;           // cent, så mycket får enstaka avläsningar vingla
const TURNING = 1.5;      // cent, rör sig tonen mer än så under fönstret vrider man fortfarande
const WINDOW = 700;       // ms som bedömningen bygger på
const SLIP_AFTER = 1000;  // ms, så länge ska den ligga fel. Ett hårt anslag är över långt innan
const SWITCH_AFTER = 240; // ms, så länge ska en annan sträng höras innan skärmen byter
const GAP = 400;          // ms utan ton bryter en pågående bedömning

/**
 * Gör trackerns snabba avläsningar till något lugnt att visa: ett besked i taget,
 * som bara ändras när det nya har hållit i sig.
 */
export class Steady {
  constructor() {
    this.tuned = new Set();
    this.reset();
  }

  /** Glömmer avläsningen men inte vilka strängar som är stämda. */
  reset() {
    this.string = null;
    this.cents = null;
    this.side = null;    // 'low' eller 'high'
    this.near = false;
    this.readings = [];
    this.wrongSince = null;
    this.pending = null;
    this.last = -Infinity;
  }

  /** @returns {'tuned' | 'slipped' | null} om bocken ändrades */
  hear(string, cents, exact, now) {
    if (this.cents !== null && string !== this.string) {
      if (this.pending?.string !== string || now - this.pending.last > GAP) this.pending = { string, since: now };
      this.pending.last = now;
      if (now - this.pending.since < SWITCH_AFTER) return null;
      this.reset();
    }
    this.pending = null;
    if (now - this.last > GAP) {
      this.readings = [];
      this.wrongSince = null;
    }
    this.last = now;
    this.string = string;
    this.readings.push({ at: now, cents, exact });
    while (now - this.readings[0].at > WINDOW) this.readings.shift();

    this.cents = median(this.readings.slice(-5).map((r) => r.cents));
    // Byt råd först när tonen tydligt har passerat gränsen, annars hoppar texten fram och tillbaka.
    if (this.side === null) this.side = this.cents < 0 ? 'low' : 'high';
    else if (this.side === 'low' && this.cents > IN_TUNE) this.side = 'high';
    else if (this.side === 'high' && this.cents < -IN_TUNE) this.side = 'low';
    this.near = Math.abs(this.cents) < (this.near ? 15 : 10);

    if (this.tuned.has(string)) {
      if (Math.abs(this.cents) <= SLIPPED) this.wrongSince = null;
      else this.wrongSince ??= now;
      if (this.wrongSince === null || now - this.wrongSince < SLIP_AFTER) return null;
      this.tuned.delete(string);
      this.wrongSince = null;
      return 'slipped';
    }
    if (!this.settled(now)) return null;
    this.tuned.add(string);
    return 'tuned';
  }

  // Stämd är den som ligger rätt i snitt och står still, inte den som råkar passera.
  settled(now) {
    const all = this.readings;
    if (all.length < 10 || now - all[0].at < WINDOW * 0.85) return false;
    const cents = all.map((r) => r.cents);
    const middle = median(cents);
    const half = cents.length >> 1;
    return Math.abs(middle) <= IN_TUNE
      && Math.abs(this.cents) <= IN_TUNE
      && all.filter((r) => r.exact).length >= all.length * 0.7
      && cents.filter((c) => Math.abs(c - middle) <= CALM).length >= cents.length * 0.8
      && Math.abs(median(cents.slice(0, half)) - median(cents.slice(half))) <= TURNING;
  }
}
