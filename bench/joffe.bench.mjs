// Compares hdateBase's conversions (Ben Joffe's algorithm, src/hdateJoffe.ts)
// against the legacy loop-based implementation they replaced. The
// daysInYear row compares the cached daysInYear (still used) against
// the uncached hebrewYearLength.
//
// Run with: npm run build && node bench/joffe.bench.mjs

import {
  abs2hebrew,
  hebrew2abs,
  daysInYear,
  daysInMonth,
  elapsedDays,
  monthsInYear,
} from '../dist/esm/hdateBase.js';
import {hebrewYearLength} from '../dist/esm/hdateJoffe.js';

// The pre-Joffe implementation (also in test/legacyHebrew.ts), built on
// the same exported helpers it used to use.
const EPOCH = -1373428;
const AVG_HEBYEAR_DAYS = 365.24682220597794;
function legacyHebrew2abs(year, month, day) {
  let tempabs = day;
  if (month < 7) {
    const endMonth = monthsInYear(year);
    for (let m = 7; m <= endMonth; m++) tempabs += daysInMonth(m, year);
    for (let m = 1; m < month; m++) tempabs += daysInMonth(m, year);
  } else {
    for (let m = 7; m < month; m++) tempabs += daysInMonth(m, year);
  }
  return EPOCH + elapsedDays(year) + tempabs - 1;
}
function legacyAbs2hebrew(abs) {
  let year = Math.floor((abs - EPOCH) / AVG_HEBYEAR_DAYS);
  while (EPOCH + elapsedDays(year) <= abs) ++year;
  --year;
  let month = abs < legacyHebrew2abs(year, 1, 1) ? 7 : 1;
  while (abs > legacyHebrew2abs(year, month, daysInMonth(month, year))) {
    ++month;
  }
  const day = 1 + abs - legacyHebrew2abs(year, month, 1);
  return {yy: year, mm: month, dd: day};
}

const N = 1 << 20;

// Deterministic PRNG so every run uses the same inputs
let seed = 12345;
function rand() {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 2 ** 32;
}

function rdInputs(fromYear, toYear) {
  const lo = legacyHebrew2abs(fromYear, 7, 1);
  const hi = legacyHebrew2abs(toYear, 7, 1);
  const a = new Int32Array(N);
  for (let i = 0; i < N; i++) a[i] = lo + Math.floor(rand() * (hi - lo));
  return a;
}

function hdInputs(rds) {
  const yy = new Int32Array(N);
  const mm = new Int32Array(N);
  const dd = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const h = legacyAbs2hebrew(rds[i]);
    yy[i] = h.yy;
    mm[i] = h.mm;
    dd[i] = h.dd;
  }
  return {yy, mm, dd};
}

function bench(name, fn, a, b, c) {
  for (let i = 0; i < 5; i++) fn(a, b, c); // warmup + JIT
  const samples = [];
  let sink = 0;
  for (let s = 0; s < 15; s++) {
    const t0 = process.hrtime.bigint();
    sink += fn(a, b, c);
    const t1 = process.hrtime.bigint();
    samples.push(Number(t1 - t0) / N);
  }
  samples.sort((x, y) => x - y);
  const median = samples[samples.length >> 1];
  console.log(`  ${name.padEnd(28)} ${median.toFixed(2).padStart(8)} ns/op`);
  return median + (sink === 0.5 ? 1 : 0);
}

// Each measured loop is its own top-level function so that the call inside
// it is monomorphic and V8 can inline the function under test.
function abs2hebrewCur(rds) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += legacyAbs2hebrew(rds[i]).dd;
  return acc;
}
function abs2hebrewFast(rds) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += abs2hebrew(rds[i]).dd;
  return acc;
}
function hebrew2absCur(yy, mm, dd) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += legacyHebrew2abs(yy[i], mm[i], dd[i]);
  return acc;
}
function hebrew2absFast(yy, mm, dd) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += hebrew2abs(yy[i], mm[i], dd[i]);
  return acc;
}
function daysInYearCur(years) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += daysInYear(years[i]);
  return acc;
}
function daysInYearFast(years) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += hebrewYearLength(years[i]);
  return acc;
}

const workloads = [
  ['modern (5660-5860, ~1900-2100 CE; cached)', 5660, 5860],
  ['wide (1-9999; mostly uncached)', 1, 9999],
];

for (const [label, fromY, toY] of workloads) {
  const rds = rdInputs(fromY, toY);
  const {yy, mm, dd} = hdInputs(rds);
  const years = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    years[i] = fromY + Math.floor(rand() * (toY - fromY));
  }

  console.log(`\n${label}`);
  const rows = [
    ['abs2hebrew', abs2hebrewCur, abs2hebrewFast, [rds]],
    ['hebrew2abs', hebrew2absCur, hebrew2absFast, [yy, mm, dd]],
    [
      'daysInYear (cached) vs uncached joffe',
      daysInYearCur,
      daysInYearFast,
      [years],
    ],
  ];
  for (const [what, cur, fast, args] of rows) {
    if (process.env.ONLY && process.env.ONLY !== what) continue;
    const a = bench(`${what} legacy`, cur, ...args);
    const b = bench(`${what} joffe`, fast, ...args);
    console.log(`  => ${what}: ${(a / b).toFixed(1)}x\n`);
  }
}
