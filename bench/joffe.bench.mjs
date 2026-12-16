// Compares the current hdateBase conversions against the experimental port
// of Ben Joffe's fast Hebrew date algorithm (src/hdateJoffe.ts).
//
// Run with: npm run build && node bench/joffe.bench.mjs

import {abs2hebrew, hebrew2abs, daysInYear} from '../dist/esm/hdateBase.js';
import {abs2hebrewJ, hebrew2absJ, daysInYearJ} from '../dist/esm/hdateJoffe.js';

const N = 1 << 20;

// Deterministic PRNG so every run uses the same inputs
let seed = 12345;
function rand() {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 2 ** 32;
}

function rdInputs(fromYear, toYear) {
  const lo = hebrew2abs(fromYear, 7, 1);
  const hi = hebrew2abs(toYear, 7, 1);
  const a = new Int32Array(N);
  for (let i = 0; i < N; i++) a[i] = lo + Math.floor(rand() * (hi - lo));
  return a;
}

function hdInputs(rds) {
  const yy = new Int32Array(N);
  const mm = new Int32Array(N);
  const dd = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const h = abs2hebrew(rds[i]);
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
  for (let i = 0; i < N; i++) acc += abs2hebrew(rds[i]).dd;
  return acc;
}
function abs2hebrewFast(rds) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += abs2hebrewJ(rds[i]).dd;
  return acc;
}
function hebrew2absCur(yy, mm, dd) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += hebrew2abs(yy[i], mm[i], dd[i]);
  return acc;
}
function hebrew2absFast(yy, mm, dd) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += hebrew2absJ(yy[i], mm[i], dd[i]);
  return acc;
}
function daysInYearCur(years) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += daysInYear(years[i]);
  return acc;
}
function daysInYearFast(years) {
  let acc = 0;
  for (let i = 0; i < N; i++) acc += daysInYearJ(years[i]);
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
    ['daysInYear', daysInYearCur, daysInYearFast, [years]],
  ];
  for (const [what, cur, fast, args] of rows) {
    if (process.env.ONLY && process.env.ONLY !== what) continue;
    const a = bench(`${what} current`, cur, ...args);
    const b = bench(`${what} joffe`, fast, ...args);
    console.log(`  => ${what}: ${(a / b).toFixed(1)}x\n`);
  }
}
