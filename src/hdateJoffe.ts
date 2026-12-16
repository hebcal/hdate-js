/*
 * Hebrew <-> R.D. conversion using Ben Joffe's fast Hebrew date algorithm.
 * Used by `abs2hebrew` and `hebrew2abs` in hdateBase.ts.
 *
 * Original C++:
 *   https://github.com/benjoffe/fast-world-calendars/blob/main/hebrew/algorithms/benjoffe.hpp
 * Article:
 *   https://www.benjoffe.com/fast-hebrew-date
 *
 * The original is distributed under the MIT License:
 *
 *   Copyright (c) 2026 - Ben Joffe <https://www.benjoffe.com/>
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a
 *   copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to
 *   the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included
 *   in all copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 *   OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 *   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 *   IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 *   CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 *   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 *   SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Notes on the JS port
 * --------------------
 * JS numbers are IEEE-754 doubles, but V8 represents small integers as
 * int32/uint32 internally and the bitwise operators give us exact 32-bit
 * semantics:
 *
 * - `Math.imul(a, b)` is a wrapping 32-bit multiply (C++ `uint32_t * uint32_t`)
 * - `x >>> 0` reinterprets as uint32, `x | 0` as int32
 * - `x >>> 16`, `x & 255` etc. are the free shifts/masks the algorithm uses
 *
 * The only operations in the C++ that need a 64-bit intermediate are
 * `fast_div_19` (a u64 multiply-high) and the year estimate
 * (`(int64)rd * D_TO_YEAR >> 32`). Neither can be expressed exactly with
 * doubles over the full 32-bit range, so:
 *
 * - `x / 19` is done as `(x / 19) >>> 0`. For an unsigned 32-bit `x` the
 *   correctly-rounded double quotient always floors to the right integer,
 *   and V8 can lower the pattern to an integer division.
 * - The year estimate is a double multiply by the reciprocal of the mean
 *   year. The estimate only needs to land on the right year or one year
 *   below, and the C++ already tolerates any additive offset in 333..362
 *   days, so the ~1e-16 relative rounding error of the double is harmless.
 *
 * - V8 does not emit conditional moves for `?:` or `&&`, so the C++'s
 *   branchless CMOV selects become real (and, for random dates,
 *   frequently mispredicted) branches. Every select below is therefore
 *   written with sign-bit masks: `(a - b) >> 31` is -1 when a < b, else 0.
 *   On random input this halves the cost of `yearToRd`.
 *
 * Months are returned in hdate's numbering (NISAN=1, TISHREI=7,
 * ADAR_I=12, ADAR_II=13), converted from the civil (TISHREI=1) numbering
 * the algorithm uses internally.
 * @private
 */

import type {SimpleHebrewDate} from './hdateBase.js';

// The day before 1 Tishrei 1 AM (which is RD -1373427).
const EPOCH = -1373428;

// Chalakim per day
const CPDAY = 24 * 1080; // 25920
// Excess chalakim per lunar month above 29 days
const MFRAC = 12 * 1080 + 793; // 13753
// Whole weeks, measured in days of 2^16 months of excess chalakim
const CHREM = Math.floor((MFRAC * 65536) / (CPDAY * 7)) * 7; // 34769
const CHREM_CPDAY = CHREM * CPDAY; // 901,212,480 (fits in int32)

// See the C++ source for the derivation of these.
const CYCLES = 47 * 9;
const CYCLES_M = 181440 * 19;
const CYCLES_D = 5358031;
const SHIFT_M = 1887378 + CYCLES_M * CYCLES; // 1,460,120,658
const SHIFT_D = 2933804 + CYCLES_D * CYCLES; // 2,269,380,917

// Mean year length (days) = 235 months * (29d + 13753 parts) / 19 years.
// Year estimate: floor((rd - EPOCH + 347) / meanYear). Never overshoots,
// undershoots by one for the first ~2 months of a year.
const YEARS_PER_DAY = (19 * CPDAY) / (235 * (29 * CPDAY + MFRAC));
const EST_SHIFT = 347 - EPOCH;

// fast_mod_7: ((x * 613566757) mod 2^32) >> 29, valid for x < 178,956,972
const MOD7_M = 613566757;

/**
 * Days from EPOCH to 1 Tishrei of `year` (Joffe's `year_to_rd`).
 * Branchless; pure 32-bit integer math.
 */
function yearToRd(year: number): number {
  // Metonic cycle (235 months per 19 years)
  const m = (Math.imul(year, 235) + SHIFT_M) >>> 0;
  const mon = (m / 19) >>> 0;
  const mr = m - mon * 19;

  // Chalakim cycle
  const mhi = mon >>> 16;
  const d = (Math.imul(mon, MFRAC) - Math.imul(mhi, CHREM_CPDAY)) >>> 0;
  const dd = (d / CPDAY) >>> 0;
  const dr = d - dd * CPDAY;

  // Weekday (Mon..Sun -> 0..6)
  const weekday = Math.imul(mon + dd, MOD7_M) >>> 29;

  // Molad (lunar) postponements, only relevant for Mon/Tue:
  // monBump = mr < 7 && dr >= 23269; tueBump = (mr < 12 && dr >= 16404) * 2
  const monBump = ((mr - 7) & (23268 - dr)) >>> 31;
  const tueBump = (((mr - 12) & (16403 - dr)) >>> 31) << 1;

  // bump = weekday > 1 ? 1 - weekday % 2 : weekday ? tueBump : monBump
  const wkdBump = 1 - (weekday & 1);
  const isMon = (weekday - 1) >> 31; // -1 if weekday == 0
  const late = (1 - weekday) >> 31; // -1 if weekday > 1
  const molBump = (monBump & isMon) | (tueBump & ~isMon);
  const bump = (wkdBump & late) | (molBump & ~late);

  const day = Math.imul(mon, 29) + Math.imul(mhi, CHREM) + dd;
  return (day - SHIFT_D + bump) | 0;
}

/**
 * Number of days in Hebrew year (353-355, 383-385), uncached.
 * hdateBase's `daysInYear` uses the cached `elapsedDays` instead,
 * which is faster for modern years.
 */
export function hebrewYearLength(year: number): number {
  return (yearToRd(year + 1) - yearToRd(year)) | 0;
}

// Last R.D. for which the 32-bit arithmetic is exact: the last day of
// Hebrew year MAX_YEAR (29 Elul 5879541). The C++ is valid a little
// further, into the middle of the following year.
export const MAX_YEAR = 5879541;
export const MAX_RD = 2146110218;

/**
 * Converts R.D. to Hebrew date (Joffe's `from_rd`).
 * Valid for EPOCH < rd <= MAX_RD; `rd` must be an integer.
 */
export function rdToHebrew(rd: number): SimpleHebrewDate {
  const estYear = Math.floor((rd + EST_SHIFT) * YEARS_PER_DAY);
  const base = rd - EPOCH;
  const y0 = yearToRd(estYear);
  const y1 = yearToRd(estYear + 1);
  // The C++ uses unsigned wrap-around here; in JS the signed values are
  // small (|doy| < 2 years), so plain sign tests are simpler.
  const doy0 = base - y0;
  const len = y1 - y0;
  const under = ~(doy0 - len) >>> 31; // 1 if rd is in estYear + 1
  const yy = estYear + under;
  const doy = doy0 - (len & -under);

  // day-of-year + year length -> civil month and day (dual-segment EAF)
  const k = 187 + (52 & ((doy - 88) >> 31)); // doy < 88 ? 239 : 187
  const p = Math.imul(len, k) & 255;
  const n = doy * 2218 + 62048 + p * 32;
  const civ = n >>> 16;
  const dd = (((n & 0xffff) / 2218) | 0) + 1;

  // civil (TISHREI=1) -> hdate (NISAN=1) month numbering:
  // civ <= 6 + leap ? civ + 6 : civ - 6 - leap
  const leap = (355 - len) >>> 31;
  const mm = civ + 6 - ((12 + leap) & ((6 + leap - civ) >> 31));
  return {yy, mm, dd};
}

/**
 * Converts Hebrew date to R.D. (Joffe's `to_rd`).
 * `month` uses hdate numbering (NISAN=1, TISHREI=7).
 * Valid for 1 <= year <= MAX_YEAR.
 *
 * Out-of-range months extrapolate linearly from the year's month
 * sequence: month 13 of a common year (and 14 of a leap year) is the
 * Nisan that follows, month 0 is the Adar that precedes Nisan. Day
 * overflow is likewise linear (day 31 is the day after day 30).
 */
export function hebrewToRd(year: number, month: number, day: number): number {
  const y = yearToRd(year);
  const len = yearToRd(year + 1) - y;
  const leap = (355 - len) >>> 31;
  // hdate (NISAN=1) -> civil (TISHREI=1):
  // month >= 7 ? month - 6 : month + 6 + leap
  const civ = month + 6 + leap - ((12 + leap) & ~((month - 7) >> 31));
  // cumulative days before civil month `civ`, absorbing the leap month
  const m = (civ * 945 - 926 + leap * 8) >> 5;
  // -1 deficient, 0 regular, +1 complete
  const type = len - 354 - 30 * leap;
  // months after the irregular Cheshvan/Kislev absorb `type`:
  // 5 - 2 * civ < type ? day + type : day
  const d = day + (type & ((5 - 2 * civ - type) >> 31));
  return EPOCH - 1 + y + m + d;
}
