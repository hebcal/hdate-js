import {expect, test} from 'vitest';
import {
  abs2hebrew,
  daysInMonth,
  daysInYear,
  hebrew2abs,
  monthsInYear,
} from '../src/hdateBase';
import {hebrewYearLength} from '../src/hdateJoffe';
import {legacyAbs2hebrew, legacyHebrew2abs} from './legacyHebrew';

const MAX_RD = 2146110218;

test('abs2hebrew/hebrew2abs match a day-by-day calendar walk', () => {
  // Every day from 1 Tishrei 1 through the end of year 9999. The expected
  // date is advanced one day at a time with daysInMonth (cached and O(1)),
  // because calling the legacy abs2hebrew for each of the ~3.65M days is
  // too slow for CI.
  const start = legacyHebrew2abs(1, 7, 1);
  const end = legacyHebrew2abs(10000, 7, 1);
  let yy = 1;
  let mm = 7;
  let dd = 1;
  let mismatches = 0;
  for (let rd = start; rd < end; rd++) {
    const b = abs2hebrew(rd);
    if (b.yy !== yy || b.mm !== mm || b.dd !== dd) mismatches++;
    if (hebrew2abs(yy, mm, dd) !== rd) mismatches++;
    // advance the expected date by one day
    if (++dd > daysInMonth(mm, yy)) {
      dd = 1;
      if (mm === 6) {
        mm = 7; // Elul -> Tishrei of the next year
        yy++;
      } else if (mm === monthsInYear(yy)) {
        mm = 1; // Adar / Adar II -> Nisan
      } else {
        mm++;
      }
    }
  }
  expect(mismatches).toBe(0);
  expect({yy, mm, dd}).toEqual({yy: 10000, mm: 7, dd: 1});
});

test('abs2hebrew/hebrew2abs match the legacy algorithm on samples', () => {
  // Every 997th day of years 1-9999 against the original implementation
  const start = legacyHebrew2abs(1, 7, 1);
  const end = legacyHebrew2abs(10000, 7, 1);
  for (let rd = start; rd < end; rd += 997) {
    const a = legacyAbs2hebrew(rd);
    expect(abs2hebrew(rd)).toEqual(a);
    expect(hebrew2abs(a.yy, a.mm, a.dd)).toBe(
      legacyHebrew2abs(a.yy, a.mm, a.dd)
    );
  }
});

test('hebrewYearLength matches cached daysInYear', () => {
  for (let y = 1; y < 20000; y++) {
    expect(hebrewYearLength(y)).toBe(daysInYear(y));
  }
});

test('far future, up to the end of the supported range', () => {
  for (const rd of [1e7, 1e8, 1e9, 2e9, MAX_RD - 400, MAX_RD]) {
    const a = legacyAbs2hebrew(rd);
    expect(abs2hebrew(rd)).toEqual(a);
    expect(hebrew2abs(a.yy, a.mm, a.dd)).toBe(rd);
  }
  expect(abs2hebrew(MAX_RD)).toEqual({yy: 5879541, mm: 6, dd: 29});
  expect(() => abs2hebrew(MAX_RD + 1)).toThrow(RangeError);
  expect(() => abs2hebrew(Infinity)).toThrow(RangeError);
  expect(() => hebrew2abs(5879542, 7, 1)).toThrow(RangeError);
  expect(hebrew2abs(5879541, 6, 29)).toBe(MAX_RD);
});

test('month 13 in a common year is the following Nisan', () => {
  // 5783 is a common year
  expect(hebrew2abs(5783, 13, 1)).toBe(hebrew2abs(5783, 1, 1));
  // 5784 is a leap year
  expect(hebrew2abs(5784, 14, 1)).toBe(hebrew2abs(5784, 1, 1));
});

test('fractional and overflowing days are linear', () => {
  const base = hebrew2abs(5784, 8, 1);
  expect(hebrew2abs(5784, 8, 1.5)).toBe(base + 0.5);
  expect(hebrew2abs(5784, 8, 0)).toBe(base - 1);
  expect(hebrew2abs(5784, 8, 45)).toBe(base + 44);
  expect(abs2hebrew(base + 0.9)).toEqual(abs2hebrew(base));
});
