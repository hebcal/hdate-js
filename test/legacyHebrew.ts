// The original Dershowitz & Reingold style conversions that hdateBase
// used before switching to Ben Joffe's algorithm (src/hdateJoffe.ts).
// Kept only as an independent oracle for tests.
import {
  SimpleHebrewDate,
  daysInMonth,
  elapsedDays,
  monthsInYear,
} from '../src/hdateBase';

const EPOCH = -1373428;
const AVG_HEBYEAR_DAYS = 365.24682220597794;
const NISAN = 1;
const TISHREI = 7;

export function legacyHebrew2abs(
  year: number,
  month: number,
  day: number
): number {
  let tempabs = day;
  if (month < TISHREI) {
    const endMonth = monthsInYear(year);
    for (let m = TISHREI; m <= endMonth; m++) {
      tempabs += daysInMonth(m, year);
    }
    for (let m = NISAN; m < month; m++) {
      tempabs += daysInMonth(m, year);
    }
  } else {
    for (let m = TISHREI; m < month; m++) {
      tempabs += daysInMonth(m, year);
    }
  }
  return EPOCH + elapsedDays(year) + tempabs - 1;
}

export function legacyAbs2hebrew(abs: number): SimpleHebrewDate {
  let year = Math.floor((abs - EPOCH) / AVG_HEBYEAR_DAYS);
  while (EPOCH + elapsedDays(year) <= abs) {
    ++year;
  }
  --year;
  let month = abs < legacyHebrew2abs(year, 1, 1) ? 7 : 1;
  while (abs > legacyHebrew2abs(year, month, daysInMonth(month, year))) {
    ++month;
  }
  const day = 1 + abs - legacyHebrew2abs(year, month, 1);
  return {yy: year, mm: month, dd: day};
}
