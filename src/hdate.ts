/*
    Hebcal - A Jewish Calendar Generator
    Copyright (c) 1994-2020 Danny Sadinoff
    Portions copyright Eyal Schachter and Michael J. Radwin

    https://github.com/hebcal/hebcal-es6

    This program is free software; you can redistribute it and/or
    modify it under the terms of the GNU General Public License
    as published by the Free Software Foundation; either version 2
    of the License, or (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program. If not, see <http://www.gnu.org/licenses/>.
 */
import {
  type MonthName,
  type SimpleHebrewDate,
  abs2hebrew,
  daysInMonth,
  daysInYear,
  getMonthName,
  hebrew2abs,
  isLeapYear,
  longCheshvan,
  monthFromName,
  months,
  monthsInYear,
  shortKislev,
} from './hdateBase.js';
import {abs2greg, greg2abs, isDate} from './greg.js';
import {gematriya, gematriyaStrToNum} from './gematriya.js';
import {Locale} from './locale.js';

function mod(x: number, y: number): number {
  return x - y * Math.floor(x / y);
}

function isSimpleHebrewDate(obj: unknown): obj is SimpleHebrewDate {
  return (obj as SimpleHebrewDate).yy !== undefined;
}

const UNITS_DAY = 'day';
const UNITS_WEEK = 'week';
const UNITS_MONTH = 'month';
const UNITS_YEAR = 'year';

type ToFlexibleUnit<U extends TimeUnit> =
  | U
  | `${U}s`
  | Uppercase<U>
  | Uppercase<`${U}s`>
  | Capitalize<U>
  | Capitalize<`${U}s`>
  | (U extends 'month' ? 'M' : FirstChar<U>);

type FirstChar<S extends string> = S extends `${infer FirstLetter}${string}`
  ? FirstLetter
  : never;
type Capitalize<S extends string> =
  S extends `${infer FirstLetter}${infer Rest}`
    ? `${Uppercase<FirstLetter>}${Rest}`
    : never;

type TimeUnit =
  typeof UNITS_DAY | typeof UNITS_WEEK | typeof UNITS_MONTH | typeof UNITS_YEAR;

/**
 * Units that can be passed to {@link HDate.add} and {@link HDate.subtract}.
 *
 * The four units are `day`, `week`, `month` and `year`. Each may be
 * written singular or plural, in any capitalization (`'day'`, `'Days'`,
 * `'YEARS'`). The one-letter shorthands `d`, `w`, `M` and `y` are also
 * accepted, and those *are* case sensitive: `M` is months, to leave `m`
 * free for minutes in packages built on top of this one.
 * @example
 * import {HDate, FlexibleTimeUnit, months} from '@hebcal/hdate';
 * const unit: FlexibleTimeUnit = 'weeks';
 * const hd = new HDate(15, months.CHESHVAN, 5769);
 * hd.add(1, unit).toString();   // '22 Cheshvan 5769'
 * hd.add(1, 'w').toString();    // '22 Cheshvan 5769'
 * hd.add(1, 'M').toString();    // '15 Kislev 5769'
 */
export type FlexibleTimeUnit = ToFlexibleUnit<TimeUnit>;

/**
 * A `HDate` represents a Hebrew calendar date.
 *
 * An instance of this class encapsulates a date in the Hebrew calendar system.
 * It consists of a year, month, and day, without any associated time or location data.
 * The Hebrew calendar is a lunisolar calendar, meaning it is based on both lunar and solar cycles.
 *
 * A Hebrew date internally stores three numbers:
 * - year: The Hebrew year (1-9999). Counted from the traditional Hebrew date of creation (3761 BCE in the Gregorian calendar)
 * - month: The Hebrew month (1-13). Month 1 is Nisan, month 7 is Tishrei. There are 12 months in a regular year and 13 months in a leap year.
 * - day: The day of the month (1-30)
 *
 * This class uses Rata Die to convert between the Hebrew and Gregorian calendars.
 *
 * To calculate times of day, use `Zmanim` class from `@hebcal/core`
 *
 * **`HDate` is immutable.** No method changes the date an instance
 * represents: {@link HDate.add}, {@link HDate.subtract}, {@link HDate.next},
 * {@link HDate.prev}, {@link HDate.onOrBefore} and the rest all return a new
 * `HDate`. The `yy`, `mm`, `dd` and `rd` fields are `readonly`, all four are
 * computed by the constructor, and every instance is frozen with
 * `Object.freeze()`. Assigning to a field is a compile-time error in
 * TypeScript and throws a `TypeError` at runtime in strict mode (which
 * includes all ES modules); in sloppy-mode code the assignment is ignored.
 * To get a different date, construct a new `HDate` or use one of the methods
 * above.
 *
 * This makes it safe to share one instance among many objects:
 * `@hebcal/core` caches holiday events per Hebrew year and hands the same
 * events, and their `HDate`s, to every caller. It also means that extra
 * properties cannot be attached to an `HDate`, including by the constructor
 * of a subclass; keep such data in a separate object or a `WeakMap`.
 * @see {@link https://en.wikipedia.org/wiki/Rata_Die | Rata Die}
 * @see {@link https://hebcal.github.io/api/core/classes/Zmanim.html | Zmanim}
 */
export class HDate {
  /**
   * Hebrew year, 1-9999.
   * Same value as {@link HDate.getFullYear}.
   */
  readonly yy: number;
  /**
   * Hebrew month of year (1=NISAN, 7=TISHREI).
   * Same value as {@link HDate.getMonth}.
   */
  readonly mm: number;
  /**
   * Hebrew day within the month (1-30).
   * Same value as {@link HDate.getDate}.
   */
  readonly dd: number;
  /**
   * Absolute Rata Die (R.D.) days, computed by the constructor.
   * Same value as {@link HDate.abs}.
   */
  readonly rd: number;

  /**
   * Create a Hebrew date. There are 3 basic forms for the `HDate()` constructor.
   *
   * 1. No parameters - represents the current Hebrew date at time of instantiation
   * 2. One parameter
   *    * `Date` - represents the Hebrew date corresponding to the Gregorian date using
   *       local time. Hours, minutes, seconds and milliseconds are ignored.
   *    * `HDate` - clones a copy of the given Hebrew date
   *    * `number` - Converts absolute R.D. days to Hebrew date.
   *       R.D. 1 == the imaginary date January 1, 1 (Gregorian)
   * 3. Three parameters: Hebrew day, Hebrew month, Hebrew year. Hebrew day should
   *    be a number between 1-30, Hebrew month can be a number or string, and
   *    Hebrew year is always a number.
   *
   * The new instance is frozen; see the note on immutability above.
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   *
   * const hd1 = new HDate();
   * const hd2 = new HDate(new Date(2008, 10, 13));
   * const hd3 = new HDate(15, 'Cheshvan', 5769);
   * const hd4 = new HDate(15, months.CHESHVAN, 5769);
   * const hd5 = new HDate(733359); // ==> 15 Cheshvan 5769
   * const monthName = 'אייר';
   * const hd6 = new HDate(5, monthName, 5773);
   * @param [day] - Day of month (1-30) if a `number`.
   *   If a `Date` is specified, represents the Hebrew date corresponding to the
   *   Gregorian date using local time.
   *   If an `HDate` is specified, clones a copy of the given Hebrew date.
   * @param [month] - Hebrew month of year (1=NISAN, 7=TISHREI)
   * @param [year] - Hebrew year
   * @throws {TypeError} if called with 2 or more than 3 arguments, or if an
   *   argument cannot be interpreted as a date, day, month or year
   * @throws {RangeError} if the date is outside the range supported by
   *   {@link hebrew2abs} and {@link abs2hebrew} (for example, a Hebrew year
   *   less than 1)
   */
  constructor(
    day?: number | Date | HDate | SimpleHebrewDate | undefined,
    month?: number | string,
    year?: number
  ) {
    if (arguments.length === 2 || arguments.length > 3) {
      throw new TypeError('HDate constructor requires 0, 1 or 3 arguments');
    }
    if (arguments.length === 3) {
      // Hebrew day, Hebrew month, Hebrew year
      const yy: number =
        typeof year === 'string' ? parseInt(year, 10) : (year as number);
      if (isNaN(yy)) {
        throw new TypeError(`HDate called with bad year: ${year}`);
      }
      // Normalize the month before looking at the day
      const hd: SimpleHebrewDate = {
        yy,
        mm: HDate.monthNum(month as string | number), // will throw if we can't parse
        dd: 1,
      };
      fix(hd);
      const dd: number =
        typeof day === 'string' ? parseInt(day, 10) : (day as number);
      if (isNaN(dd)) {
        throw new TypeError(`HDate called with bad day: ${day}`);
      }
      hd.dd = dd;
      fix(hd);
      this.yy = hd.yy;
      this.mm = hd.mm;
      this.dd = hd.dd;
      this.rd = hebrew2abs(hd.yy, hd.mm, hd.dd);
    } else {
      // 0 arguments
      if (day === undefined || day === null) {
        day = new Date();
      }
      // 1 argument
      const abs0 =
        typeof day === 'number' && !isNaN(day)
          ? day
          : isDate(day)
            ? greg2abs(day)
            : isSimpleHebrewDate(day)
              ? day
              : null;
      if (abs0 === null) {
        throw new TypeError(`HDate called with bad arg: ${day}`);
      }
      const isNumber = typeof abs0 === 'number';
      const d: SimpleHebrewDate = isNumber ? abs2hebrew(abs0) : abs0;
      this.yy = d.yy;
      this.mm = d.mm;
      this.dd = d.dd;
      this.rd = isNumber
        ? abs0
        : d instanceof HDate
          ? d.rd
          : hebrew2abs(d.yy, d.mm, d.dd);
    }
    Object.freeze(this);
  }

  /**
   * Returns the Hebrew year of this Hebrew date
   * @returns an integer >= 1
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getFullYear(); // 5769
   */
  getFullYear(): number {
    return this.yy;
  }

  /**
   * Returns `true` if this Hebrew date occurs during a Hebrew leap year
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.isLeapYear(); // false
   */
  isLeapYear(): boolean {
    return isLeapYear(this.yy);
  }

  /**
   * Returns the Hebrew month (1=NISAN, 7=TISHREI) of this Hebrew date
   * @returns an integer 1-13
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getMonth(); // 8
   */
  getMonth(): number {
    return this.mm;
  }

  /**
   * The Tishrei-based month of this Hebrew date. 1 is Tishrei, 7 is Nisan, 13 is Elul in a leap year
   * @returns an integer 1-13
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getTishreiMonth(); // 2
   */
  getTishreiMonth(): number {
    const nummonths = monthsInYear(this.getFullYear());
    return (this.getMonth() + nummonths - 6) % nummonths || nummonths;
  }

  /**
   * Number of days in the month of this Hebrew date (29 or 30)
   * @returns an integer 29-30
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.daysInMonth(); // 29
   */
  daysInMonth(): number {
    return daysInMonth(this.getMonth(), this.getFullYear());
  }

  /**
   * Gets the day within the month (1-30)
   * @returns an integer 1-30
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getDate(); // 15
   */
  getDate(): number {
    return this.dd;
  }

  /**
   * Returns the day of the week for this Hebrew date,
   * where 0 represents Sunday, 1 represents Monday, 6 represents Saturday.
   *
   * For the day of the month, see `getDate()`
   * @returns an integer 0-6
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getDay(); // 4 (Thursday)
   */
  getDay(): number {
    return mod(this.abs(), 7);
  }

  /**
   * Converts this Hebrew date to the corresponding Gregorian date.
   *
   * The returned `Date` object will be in the local (i.e. host system) time zone.
   * Hours, minutes, seconds and milliseconds will all be zero.
   *
   * Note that this function returns the daytime portion of the date.
   * For example, the 15th of Cheshvan 5769 began at sundown on
   * 12 November 2008 and continues through 13 November 2008. This
   * function would return only the date 13 November 2008.
   * @example
   * const hd = new HDate(15, 'Cheshvan', 5769);
   * const date = hd.greg(); // 13 November 2008
   * const year = date.getFullYear(); // 2008
   * const monthNum = date.getMonth() + 1; // 11
   * const day = date.getDate(); // 13
   */
  greg(): Date {
    return abs2greg(this.abs());
  }

  /**
   * Converts from Hebrew date representation to R.D. (Rata Die) fixed days.
   * R.D. 1 is the imaginary date Monday, January 1, 1 (Gregorian).
   * Note also that R.D. = Julian Date − 1,721,424.5
   * @see {@link https://en.wikipedia.org/wiki/Rata_Die | Rata Die}
   * @example
   * const hd = new HDate(15, 'Cheshvan', 5769);
   * hd.abs(); // 733359
   */
  abs(): number {
    return this.rd;
  }

  /**
   * Converts Hebrew date to R.D. (Rata Die) fixed days.
   * R.D. 1 is the imaginary date Monday, January 1, 1 on the Gregorian
   * Calendar.
   * @param year Hebrew year
   * @param month Hebrew month (1=NISAN, 7=TISHREI)
   * @param day Hebrew date (1-30)
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * HDate.hebrew2abs(5769, months.CHESHVAN, 15); // 733359
   */
  static hebrew2abs(year: number, month: number, day: number): number {
    return hebrew2abs(year, month, day);
  }

  /**
   * Returns a transliterated Hebrew month name, e.g. `'Elul'` or `'Cheshvan'`.
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.getMonthName(); // 'Cheshvan'
   */
  getMonthName(): MonthName {
    return getMonthName(this.getMonth(), this.getFullYear());
  }

  /**
   * Renders this Hebrew date as a translated or transliterated string,
   * including ordinal e.g. `'15th of Cheshvan, 5769'`.
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   *
   * const hd = new HDate(15, months.CHESHVAN, 5769);
   * console.log(hd.render('en')); // '15th of Cheshvan, 5769'
   * console.log(hd.render('he')); // '15 חֶשְׁוָן, 5769'
   * console.log(hd.render('en', false)); // '15th of Cheshvan'
   * console.log(hd.render('he', false)); // '15 חֶשְׁוָן'
   * @param [locale] Optional locale name (defaults to active locale).
   * @param [showYear=true] Display year (defaults to true).
   * @see {@link Locale}
   */
  render(locale?: string, showYear = true): string {
    const locale0 = locale || 'en';
    const day = this.getDate();
    const monthName0 = Locale.gettext(this.getMonthName(), locale0);
    const monthName = monthName0.replaceAll("'", '’');
    const nth = Locale.ordinal(day, locale0);
    const dayOf = getDayOfTranslation(locale0);
    const dateStr = `${nth}${dayOf} ${monthName}`;
    if (showYear) {
      const fullYear = this.getFullYear();
      return `${dateStr}, ${fullYear}`;
    } else {
      return dateStr;
    }
  }

  /**
   * Renders this Hebrew date in Hebrew gematriya, regardless of locale.
   * @param suppressNikud - suppress nekudot (default false)
   * @param suppressYear - suppress Hebrew year (default false)
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * const hd = new HDate(15, months.CHESHVAN, 5769);
   * hd.renderGematriya(); // 'ט״ו חֶשְׁוָן תשס״ט'
   * hd.renderGematriya(true); // 'ט״ו חשון תשס״ט'
   * hd.renderGematriya(false, true); // 'ט״ו חֶשְׁוָן'
   */
  renderGematriya(suppressNikud = false, suppressYear = false): string {
    const d = this.getDate();
    const locale = suppressNikud ? 'he-x-NoNikud' : 'he';
    const m = Locale.gettext(this.getMonthName(), locale);
    const prefix = gematriya(d) + ' ' + m;
    if (suppressYear) {
      return prefix;
    }
    const y = this.getFullYear();
    return prefix + ' ' + gematriya(y);
  }

  /**
   * Returns an `HDate` corresponding to the specified day of week
   * **before** this Hebrew date.
   *
   * Strictly before: if this date already falls on `dayOfWeek`, the
   * previous occurrence a week earlier is returned.
   * @example
   * const wed = new HDate(new Date('Wednesday February 19, 2014'));
   * wed.before(6).greg().toDateString(); // 'Sat Feb 15 2014'
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @returns a new `HDate`; the original is not modified
   */
  before(dayOfWeek: number): HDate {
    return onOrBefore(dayOfWeek, this, -1);
  }

  /**
   * Returns an `HDate` corresponding to the specified day of week
   * **on or before** this Hebrew date
   * @example
   * const wed = new HDate(new Date('Wednesday February 19, 2014'));
   * const sat = new HDate(new Date('Saturday February 22, 2014'));
   * const sun = new HDate(new Date('Sunday February 23, 2014'));
   * wed.onOrBefore(6).greg().toDateString(); // 'Sat Feb 15 2014'
   * sat.onOrBefore(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * sun.onOrBefore(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @returns a new `HDate`; the original is not modified
   */
  onOrBefore(dayOfWeek: number): HDate {
    return onOrBefore(dayOfWeek, this, 0);
  }

  /**
   * Returns an `HDate` corresponding to the specified day of week
   * **nearest** to this Hebrew date.
   *
   * Ties are broken forward: a date exactly 3 days from `dayOfWeek` in
   * both directions resolves to the later one.
   * @example
   * const wed = new HDate(new Date('Wednesday February 19, 2014'));
   * const tue = new HDate(new Date('Tuesday February 18, 2014'));
   * wed.nearest(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * tue.nearest(6).greg().toDateString(); // 'Sat Feb 15 2014'
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @returns a new `HDate`; the original is not modified
   */
  nearest(dayOfWeek: number): HDate {
    return onOrBefore(dayOfWeek, this, 3);
  }

  /**
   * Returns an `HDate` corresponding to the specified day of week
   * **on or after** this Hebrew date
   * @example
   * const wed = new HDate(new Date('Wednesday February 19, 2014'));
   * const sat = new HDate(new Date('Saturday February 22, 2014'));
   * const sun = new HDate(new Date('Sunday February 23, 2014'));
   * wed.onOrAfter(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * sat.onOrAfter(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * sun.onOrAfter(6).greg().toDateString(); // 'Sat Mar 01 2014'
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @returns a new `HDate`; the original is not modified
   */
  onOrAfter(dayOfWeek: number): HDate {
    return onOrBefore(dayOfWeek, this, 6);
  }

  /**
   * Returns an `HDate` corresponding to the specified day of week
   * **after** this Hebrew date.
   *
   * Strictly after: if this date already falls on `dayOfWeek`, the next
   * occurrence a week later is returned.
   * @example
   * const wed = new HDate(new Date('Wednesday February 19, 2014'));
   * const sat = new HDate(new Date('Saturday February 22, 2014'));
   * const sun = new HDate(new Date('Sunday February 23, 2014'));
   * wed.after(6).greg().toDateString(); // 'Sat Feb 22 2014'
   * sat.after(6).greg().toDateString(); // 'Sat Mar 01 2014'
   * sun.after(6).greg().toDateString(); // 'Sat Mar 01 2014'
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @returns a new `HDate`; the original is not modified
   */
  after(dayOfWeek: number): HDate {
    return onOrBefore(dayOfWeek, this, 7);
  }

  /**
   * Returns the next Hebrew date
   * @returns a new `HDate` one day later; the original is not modified
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.next().toString(); // '16 Cheshvan 5769'
   */
  next(): HDate {
    return new HDate(this.abs() + 1);
  }

  /**
   * Returns the previous Hebrew date
   * @returns a new `HDate` one day earlier; the original is not modified
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.prev().toString(); // '14 Cheshvan 5769'
   */
  prev(): HDate {
    return new HDate(this.abs() - 1);
  }

  /**
   * Returns a cloned `HDate` object with a specified amount of time added
   *
   * Units are case insensitive, and support plural and short forms.
   * Note, short forms are case sensitive.
   *
   * | Unit | Shorthand | Description
   * | --- | --- | --- |
   * | `day` | `d` | days |
   * | `week` | `w` | weeks |
   * | `month` | `M` | months |
   * | `year` | `y` | years |
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   *
   * const hd1 = new HDate(15, months.CHESHVAN, 5769);
   * hd1.add(7, 'd').toString();     // '22 Cheshvan 5769'
   * hd1.add(1, 'weeks').toString(); // '22 Cheshvan 5769'
   * hd1.add(1, 'year').toString();  // '15 Cheshvan 5770'
   * @param amount number of units to add (negative values subtract)
   * @param [units=d] unit of time, defaults to days
   * @returns a new `HDate`; the original is not modified
   * @throws {TypeError} if `units` is not a recognized unit of time
   */
  add(amount: number | string, units: FlexibleTimeUnit = 'd'): HDate {
    amount = typeof amount === 'string' ? parseInt(amount, 10) : amount;
    if (!amount) {
      return new HDate(this);
    }
    units = standardizeUnits(units);
    if (units === UNITS_DAY) {
      return new HDate(this.abs() + amount);
    } else if (units === UNITS_WEEK) {
      return new HDate(this.abs() + 7 * amount);
    } else if (units === UNITS_YEAR) {
      return new HDate(
        this.getDate(),
        this.getMonth(),
        this.getFullYear() + amount
      );
    } else {
      // units === UNITS_MONTH
      let hd = new HDate(this);
      const sign = amount > 0 ? 1 : -1;
      amount = Math.abs(amount);
      for (let i = 0; i < amount; i++) {
        hd = new HDate(hd.abs() + sign * hd.daysInMonth());
      }
      return hd;
    }
  }

  /**
   * Returns a cloned `HDate` object with a specified amount of time subracted
   *
   * Units are case insensitive, and support plural and short forms.
   * Note, short forms are case sensitive.
   *
   * | Unit | Shorthand | Description
   * | --- | --- | --- |
   * | `day` | `d` | days |
   * | `week` | `w` | weeks |
   * | `month` | `M` | months |
   * | `year` | `y` | years |
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   *
   * const hd1 = new HDate(15, months.CHESHVAN, 5769);
   * hd1.subtract(1, 'weeks').toString(); // '8 Cheshvan 5769'
   * hd1.subtract(3, 'M').toString();     // '16 Av 5768'
   * @param amount number of units to subtract (negative values add)
   * @param [units=d] unit of time, defaults to days
   * @returns a new `HDate`; the original is not modified
   * @throws {TypeError} if `units` is not a recognized unit of time
   */
  subtract(amount: number, units: FlexibleTimeUnit = 'd'): HDate {
    return this.add(amount * -1, units);
  }

  /**
   * Returns the difference in days between the two given HDates.
   *
   * The result is positive if `this` date is comes chronologically
   * after the `other` date, and negative
   * if the order of the two dates is reversed.
   *
   * The result is zero if the two dates are identical.
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   *
   * const hd1 = new HDate(25, months.KISLEV, 5770);
   * const hd2 = new HDate(15, months.CHESHVAN, 5769);
   * const days = hd1.deltaDays(hd2); // 394
   * @param other Hebrew date to compare
   */
  deltaDays(other: HDate): number {
    return this.abs() - other.abs();
  }

  /**
   * Compares this Hebrew date to another date, returning `true` if the dates match.
   * @param other Hebrew date to compare
   * @example
   * const hd1 = new HDate(new Date(2008, 10, 13));
   * const hd2 = new HDate(15, 'Cheshvan', 5769);
   * hd1.isSameDate(hd2); // true
   */
  isSameDate(other: HDate): boolean {
    return this.yy === other.yy && this.mm === other.mm && this.dd === other.dd;
  }

  /**
   * Returns a string representation of this Hebrew date using English transliterations
   * @example
   * const hd = new HDate(new Date(2008, 10, 13)); // 15 Cheshvan 5769
   * hd.toString(); // '15 Cheshvan 5769'
   */
  toString(): string {
    const day = this.getDate();
    const fullYear = this.getFullYear();
    const monthName = this.getMonthName();
    return `${day} ${monthName} ${fullYear}`;
  }

  /**
   * Returns true if Hebrew year is a leap year
   * @param year Hebrew year
   * @example
   * HDate.isLeapYear(5783); // false
   * HDate.isLeapYear(5784); // true
   */
  static isLeapYear(year: number): boolean {
    return isLeapYear(year);
  }

  /**
   * Number of months in this Hebrew year (either 12 or 13 depending on leap year)
   * @param year Hebrew year
   * @example
   * HDate.monthsInYear(5783); // 12
   * HDate.monthsInYear(5784); // 13
   */
  static monthsInYear(year: number): number {
    return monthsInYear(year);
  }

  /**
   * Number of days in Hebrew month in a given year (29 or 30)
   * @param month Hebrew month (e.g. months.TISHREI)
   * @param year Hebrew year
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * HDate.daysInMonth(months.CHESHVAN, 5769); // 29
   */
  static daysInMonth(month: number, year: number): number {
    return daysInMonth(month, year);
  }

  /**
   * Returns a transliterated string name of Hebrew month in year,
   * for example 'Elul' or 'Cheshvan'.
   * @param month Hebrew month (e.g. months.TISHREI)
   * @param year Hebrew year
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * HDate.getMonthName(months.CHESHVAN, 5769); // 'Cheshvan'
   */
  static getMonthName(month: number, year: number): MonthName {
    return getMonthName(month, year);
  }

  /**
   * Returns the Hebrew month number (NISAN=1, TISHREI=7)
   * @param month A number, or Hebrew month name string
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * HDate.monthNum(months.CHESHVAN); // 8
   * HDate.monthNum('Cheshvan'); // 8
   * HDate.monthNum('חשון'); // 8
   */
  static monthNum(month: number | string): number {
    if (typeof month === 'number') {
      if (isNaN(month) || month > 14) {
        throw new RangeError(`bad monthNum: ${month}`);
      }
      return month;
    }
    if (typeof month !== 'string') {
      throw new TypeError(`bad monthNum: ${month}`);
    }
    return month.charCodeAt(0) >= 48 && month.charCodeAt(0) <= 57 /* number */
      ? parseInt(month, 10)
      : monthFromName(month);
  }

  /**
   * Number of days in the Hebrew year.
   * Regular years can have 353, 354, or 355 days.
   * Leap years can have 383, 384, or 385 days.
   * @param year Hebrew year
   * @example
   * HDate.daysInYear(5783); // 355
   * HDate.daysInYear(5784); // 383
   */
  static daysInYear(year: number): number {
    return daysInYear(year);
  }

  /**
   * true if Cheshvan is long in Hebrew year
   * @param year Hebrew year
   * @example
   * HDate.longCheshvan(5783); // true
   * HDate.longCheshvan(5784); // false
   */
  static longCheshvan(year: number): boolean {
    return longCheshvan(year);
  }

  /**
   * true if Kislev is short in Hebrew year
   * @param year Hebrew year
   * @example
   * HDate.shortKislev(5783); // false
   * HDate.shortKislev(5784); // true
   */
  static shortKislev(year: number): boolean {
    return shortKislev(year);
  }

  /**
   * Converts Hebrew month string name to numeric
   * @example
   * import {HDate, months} from '@hebcal/hdate';
   * HDate.monthFromName(months.CHESHVAN); // 8
   * HDate.monthFromName('Cheshvan'); // 8
   * HDate.monthFromName('חשון'); // 8
   */
  static monthFromName(monthName: string | number): number {
    return monthFromName(monthName);
  }

  /**
   * Convenience function for determining the R.D. date
   * near a specified R.D. date, corresponding to the specified day of week.
   *
   * Note: Applying this function to d+6 gives us the `dayOfWeek` on or after an
   * absolute day d. Similarly, applying it to d+3 gives the `dayOfWeek` nearest to
   * absolute date d, applying it to d-1 gives the `dayOfWeek` previous to absolute
   * date d, and applying it to d+7 gives the `dayOfWeek` following absolute date d.
   *
   * The instance methods {@link HDate.before}, {@link HDate.onOrBefore},
   * {@link HDate.nearest}, {@link HDate.onOrAfter} and {@link HDate.after}
   * wrap this with those offsets already applied.
   * @param dayOfWeek day of week: Sunday=0, Saturday=6
   * @param absdate R.D. number of days
   * @returns R.D. number of days
   * @example
   * import {HDate} from '@hebcal/hdate';
   * // 733359 is Thursday 13 November 2008
   * HDate.dayOnOrBefore(6, 733359); // 733354 (Saturday 8 November 2008)
   * HDate.dayOnOrBefore(6, 733359 + 6); // 733361 (Saturday 15 November 2008)
   */
  static dayOnOrBefore(dayOfWeek: number, absdate: number): number {
    // Use a floored modulo: R.D. numbers are negative before the common
    // era, and JavaScript's `%` truncates toward zero, which would return
    // a day *after* absdate for those negative inputs.
    return absdate - mod(absdate - dayOfWeek, 7);
  }

  /**
   * Tests if the object is an instance of `HDate`
   * @example
   * HDate.isHDate(new HDate()); // true
   * HDate.isHDate(new Date()); // false
   * HDate.isHDate(null); // false
   * HDate.isHDate(12345); // false
   * HDate.isHDate('15 Cheshvan 5769'); // false
   */
  static isHDate(obj: unknown): obj is HDate {
    if (typeof obj !== 'object' || obj === null) {
      return false;
    }
    const hd = obj as Partial<HDate>;
    return (
      typeof hd.yy === 'number' &&
      typeof hd.mm === 'number' &&
      typeof hd.dd === 'number' &&
      typeof hd.greg === 'function' &&
      typeof hd.abs === 'function'
    );
  }

  /**
   * Construct a new instance of `HDate` from a Gematriya-formatted string.
   *
   * The string must have the form day-month-year, with the month name
   * written in Hebrew script (nikud optional, an optional bet prefix
   * allowed). A year below 1000 is assumed to omit the thousands and has
   * `currentThousands` added to it.
   * @param str Hebrew date in gematriya, e.g. `'כ״ז בְּתַמּוּז תשפ״ג'`
   * @param [currentThousands=5000] added to a year below 1000
   * @returns the parsed Hebrew date
   * @throws {TypeError} if `str` is not a string
   * @throws {RangeError} if `str` is not 3 or 4 space-separated parts,
   *   or the month name is not recognized
   * @example
   * HDate.fromGematriyaString('כ״ז בְּתַמּוּז תשפ״ג').toString(); // '27 Tamuz 5783'
   * HDate.fromGematriyaString('כ׳ סיון תש״ד').toString(); // '20 Sivan 5704'
   * HDate.fromGematriyaString('ה׳ אִיָיר תש״ח').toString(); // '5 Iyyar 5708'
   */
  static fromGematriyaString(str: string, currentThousands = 5000): HDate {
    if (typeof str !== 'string') {
      throw new TypeError(`bad gematriya str: ${str}`);
    }
    const parts = str.split(' ').filter(x => x.length !== 0);
    const numParts = parts.length;
    if (numParts !== 3 && numParts !== 4) {
      throw new RangeError(`cannot parse gematriya str: "${str}"`);
    }
    const day = gematriyaStrToNum(parts[0]);
    const monthStr = numParts === 3 ? parts[1] : parts[1] + ' ' + parts[2];
    const month = monthFromName(monthStr);
    const yearStr = numParts === 3 ? parts[2] : parts[3];
    let year = gematriyaStrToNum(yearStr);
    if (year < 1000) {
      year += currentThousands;
    }
    return new HDate(day, month, year);
  }
}

function standardizeUnits(units: FlexibleTimeUnit): TimeUnit {
  switch (units) {
    case 'd':
      return UNITS_DAY;
    case 'w':
      return UNITS_WEEK;
    case 'M':
      return UNITS_MONTH;
    case 'y':
      return UNITS_YEAR;
  }
  const str = String(units || '')
    .toLowerCase()
    .replace(/s$/, '');
  switch (str) {
    case UNITS_DAY:
    case UNITS_WEEK:
    case UNITS_MONTH:
    case UNITS_YEAR:
      return str;
  }
  throw new TypeError(`Invalid units '${units}'`);
}

function getDayOfTranslation(locale: string): string {
  switch (locale) {
    case 'en':
    case 's':
    case 'a':
    case 'ashkenazi':
      return ' of';
    default:
      break;
  }
  const ofStr = Locale.lookupTranslation('of', locale);
  if (ofStr) {
    return ' ' + ofStr;
  }
  if (locale.startsWith('ashkenazi')) {
    return ' of';
  }
  return '';
}

/**
 * Normalizes an out-of-range day or month in place. Operates on the plain
 * working object used by the constructor, never on an `HDate`.
 * @private
 */
function fix(hd: SimpleHebrewDate): void {
  fixMonth(hd);
  fixDate(hd);
}

function fixDate(hd: SimpleHebrewDate): void {
  if (hd.dd < 1) {
    // Back up to the previous month, then add the length of *that* month
    if (hd.mm === months.TISHREI) {
      hd.yy -= 1; // the year number changes at Tishrei, not Nisan
      hd.mm = months.ELUL;
    } else if (hd.mm === months.NISAN) {
      hd.mm = monthsInYear(hd.yy); // Adar or Adar II of the same year
    } else {
      hd.mm -= 1;
    }
    hd.dd += daysInMonth(hd.mm, hd.yy);
    fix(hd);
  }
  if (hd.dd > daysInMonth(hd.mm, hd.yy)) {
    if (hd.mm === months.ELUL) {
      hd.yy += 1;
    }
    hd.dd -= daysInMonth(hd.mm, hd.yy);
    if (hd.mm === monthsInYear(hd.yy)) {
      hd.mm = 1; // rollover to NISAN
    } else {
      hd.mm += 1;
    }
    fix(hd);
  }
  fixMonth(hd);
}

function fixMonth(hd: SimpleHebrewDate): void {
  if (hd.mm === months.ADAR_II && !isLeapYear(hd.yy)) {
    hd.mm -= 1; // to Adar I
    fix(hd);
  } else if (hd.mm < 1) {
    hd.mm += monthsInYear(hd.yy);
    hd.yy -= 1;
    fix(hd);
  } else if (hd.mm > monthsInYear(hd.yy)) {
    hd.mm -= monthsInYear(hd.yy);
    hd.yy += 1;
    fix(hd);
  }
}

function onOrBefore(day: number, t: HDate, offset: number): HDate {
  return new HDate(HDate.dayOnOrBefore(day, t.abs() + offset));
}
