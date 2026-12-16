import {expect, test} from 'vitest';
import {abs2hebrew, daysInYear, hebrew2abs} from '../src/hdateBase';
import {abs2hebrewJ, daysInYearJ, hebrew2absJ} from '../src/hdateJoffe';

test('joffe port matches abs2hebrew/hebrew2abs day by day', () => {
  // Every day from 1 Tishrei 1 through the end of year 9999
  const start = hebrew2abs(1, 7, 1);
  const end = hebrew2abs(10000, 7, 1);
  let mismatches = 0;
  for (let rd = start; rd < end; rd++) {
    const a = abs2hebrew(rd);
    const b = abs2hebrewJ(rd);
    if (a.yy !== b.yy || a.mm !== b.mm || a.dd !== b.dd) mismatches++;
    if (hebrew2absJ(a.yy, a.mm, a.dd) !== rd) mismatches++;
  }
  expect(mismatches).toBe(0);
});

test('joffe port daysInYear', () => {
  for (let y = 1; y < 20000; y++) {
    expect(daysInYearJ(y)).toBe(daysInYear(y));
  }
});

test('joffe port far future', () => {
  // The C++ is valid over the whole int32 R.D. range
  for (const rd of [1e7, 1e8, 1e9, 2e9, 2_140_000_000]) {
    const a = abs2hebrew(rd);
    expect(abs2hebrewJ(rd)).toEqual(a);
    expect(hebrew2absJ(a.yy, a.mm, a.dd)).toBe(rd);
  }
});
