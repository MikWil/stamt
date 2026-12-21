import { detectPitch, fixOctave, refinePitch, centsBetween, midiToHz, median } from './pitch.js';

const SURE = 0.72;       // så ren måste en ny ton vara
const FOLLOW = 0.4;      // så ren måste en ton vara som redan följs
const FOLLOW_FOR = 600;  // ms
const REACH = 300;       // cent, så fel får strängen på tur ligga och ändå kännas igen

/**
 * Följer en sträng över tid. Mata in ljud ofta, läs av freq, cents och string.
 * Avläsningen ligger kvar när strängen klingat ut, heard säger när den senast hördes.
 */
export class Tracker {
  constructor() {
    this.strings = [];   // strängarnas mål i Hz
    this.lowest = undefined;
    this.locked = null;
    this.prefer = null;  // strängen på tur
    this.reset();
  }

  reset() {
    this.string = this.locked;
    this.freq = null;
    this.cents = null;
    this.exact = false;
    this.heard = -Infinity;
    this.raw = [];
    this.lastRaw = null;
    this.lastRawAt = -Infinity;
    this.other = 0;
    this.pending = null;
    this.fresh = true;   // ny ton, strängen ska väljas på nytt
    this.level = 0;
  }

  targets(notes, a4) {
    this.strings = notes.map((m) => midiToHz(m, a4));
    this.lowest = Math.min(...this.strings);
    this.reset();
  }

  nearest(freq) {
    if (this.locked !== null) return this.locked;
    if (!this.fresh && this.string !== null) return this.string; // samma ton klingar fortfarande
    const off = this.strings.map((s) => Math.abs(centsBetween(freq, s)));
    const best = off.indexOf(Math.min(...off));
    // Strängen på tur får företräde, annars kan en rejält ostämd sträng tas för grannen.
    if (off[best] > 60 && this.prefer !== null && off[this.prefer] < REACH) return this.prefer;
    return best;
  }

  /** @returns {boolean} true om strängen hördes den här gången */
  hear(x, rate, now) {
    this.now = now;
    const following = now - this.lastRawAt < FOLLOW_FOR ? this.lastRaw : null;
    const found = detectPitch(x, rate, following, this.lowest);
    this.level = found.rms;
    if (!found.freq || found.clarity < FOLLOW) return false;

    const same = following && Math.abs(centsBetween(found.freq, following)) < 70;
    if (!same && found.clarity < SURE) return false;
    let freq = fixOctave(x, rate, found, this.lowest);
    const fine = refinePitch(x, rate, freq);
    freq = fine || freq;

    // En ny ton måste höras två gånger i rad innan den tar över.
    if (following && Math.abs(centsBetween(freq, following)) > 70) {
      this.other = this.pending && Math.abs(centsBetween(freq, this.pending)) < 50 ? this.other + 1 : 1;
      this.pending = freq;
      if (this.other < 3) return false;
      this.raw = [];
      this.fresh = true;
    }
    this.other = 0;
    if (!following) {
      this.raw = [];
      this.fresh = true;
    }
    this.lastRaw = freq;
    this.lastRawAt = now;
    this.raw.push(freq);
    if (this.raw.length > 5) this.raw.shift();
    if (this.raw.length < 2) return false;

    this.freq = median(this.raw);
    this.string = this.nearest(this.freq);
    this.fresh = false;
    this.cents = centsBetween(this.freq, this.strings[this.string]);
    this.exact = Boolean(fine);
    this.heard = now;
    return true;
  }
}
