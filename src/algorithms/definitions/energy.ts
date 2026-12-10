/**
 * The arithmetic behind the energy and IPMVP blocks (ipmvp.algorithms.ts): energy per interval from a
 * meter, degree-days, the calendar, and the measurement and verification of savings — the statistics
 * of a baseline (ASHRAE Guideline 14), the savings ledger and its uncertainty.
 *
 * Plain TypeScript, no dependency. The baseline itself is a regression learned from sums
 * (learning.ts, learnRegression with `ipmvp`): it learns one interval at a time, night after night,
 * and the statistics follow from the same sums.
 *
 * An interval counts only when the readings cover it — one at or before its start, one at or after
 * its end — so a window that starts in the middle of a day never gives a short day: the partial
 * intervals at the edges of a window are left out, and the next run, whose window covers them, gives
 * them whole.
 */
import {
  DAY_MS,
  HOUR_MS,
  MAX_BUCKETS,
  BaselineSnapshot,
  LedgerRow,
  Periods,
  Point,
  RegressionModel,
  SavingsLedger,
  TimeZoneMode,
  alignRows,
  fitFromSums,
  fixedPeriods,
  monthPeriods,
  periodsOf,
  regressionAggregates,
  regressionAt,
  solveLinear,
} from './learning';

export const SAVINGS_VERSION = 1;

const compact = (n: number): number => (Number.isFinite(n) ? Number(n.toPrecision(8)) : n);

// ─────────────────────────────────────────────────────────────────────────────
//  Dates
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A date parameter: "2025-01-01" (midnight, in the zone), "01/01/2025" (day first), an ISO date and time,
 * or epoch ms.
 */
export function parseDate(value: unknown, label: string, zone: TimeZoneMode): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const text = value.trim();
    const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const french = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const day = iso ? [+iso[1], +iso[2], +iso[3]] : french ? [+french[3], +french[2], +french[1]] : undefined;
    if (day) {
      const [year, month, date] = day;
      const t = zone === 'utc' ? Date.UTC(year, month - 1, date) : new Date(year, month - 1, date).getTime();
      const d = new Date(t);
      const same = zone === 'utc'
        ? d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === date
        : d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === date;
      if (same) return t;
    } else if (/^\d+$/.test(text)) {
      return Number(text);
    } else if (text !== '') {
      const parsed = Date.parse(text);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  throw new Error(`invalid "${label}": expected a date such as "2025-01-01", got ${JSON.stringify(value)}`);
}

/** The calendar day of `t` in the zone, as "YYYY-MM-DD", and its weekday (1 Monday … 7 Sunday). */
function calendarDay(t: number, zone: TimeZoneMode): { key: string; weekday: number } {
  const d = new Date(t);
  const [year, month, date, day] = zone === 'utc'
    ? [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCDay()]
    : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getDay()];
  const pad = (n: number) => String(n).padStart(2, '0');
  return { key: `${year}-${pad(month)}-${pad(date)}`, weekday: day === 0 ? 7 : day };
}

// ─────────────────────────────────────────────────────────────────────────────
//  A series read as a line between its points
// ─────────────────────────────────────────────────────────────────────────────

/** The index of the last point at or before `t` (−1 when all are after it). */
function pointAtOrBefore(points: Point[], t: number): number {
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].date <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Calls `fn(a, b, from, to)` for each segment between consecutive points, clipped to [s, e]. */
function eachSegment(points: Point[], s: number, e: number, fn: (a: Point, b: Point, from: number, to: number) => void): void {
  for (let i = Math.max(0, pointAtOrBefore(points, s)); i < points.length - 1 && points[i].date < e; i++) {
    const a = points[i];
    const b = points[i + 1];
    const from = Math.max(s, a.date);
    const to = Math.min(e, b.date);
    if (to > from && b.date > a.date) fn(a, b, from, to);
  }
}

const valueOnSegment = (a: Point, b: Point, t: number): number => a.value + ((b.value - a.value) * (t - a.date)) / (b.date - a.date);

/** ∫ of the line through the points over [s, e], value × ms. */
function integral(points: Point[], s: number, e: number): number {
  let total = 0;
  eachSegment(points, s, e, (a, b, from, to) => {
    total += ((valueOnSegment(a, b, from) + valueOnSegment(a, b, to)) / 2) * (to - from);
  });
  return total;
}

/** Whether the points cover [s, e]: one at or before s, one at or after e, and no gap longer than maxGapMs in between. */
function covers(points: Point[], s: number, e: number, maxGapMs: number): boolean {
  if (points.length === 0 || points[0].date > s || points[points.length - 1].date < e) return false;
  let ok = true;
  if (maxGapMs > 0) {
    eachSegment(points, s, e, (a, b) => {
      if (b.date - a.date > maxGapMs) ok = false;
    });
  }
  return ok;
}

/** The starts of the intervals from the one holding `from` to the one holding `to`. */
function intervalStarts(periods: Periods, from: number, to: number): number[] {
  const starts: number[] = [];
  for (let start = periods.start(from); start <= to; start = periods.next(start)) {
    starts.push(start);
    if (starts.length > MAX_BUCKETS) throw new Error(`more than ${MAX_BUCKETS} intervals: choose a longer interval`);
  }
  return starts;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Energy per interval, from a meter
// ─────────────────────────────────────────────────────────────────────────────

export type MeterSource = 'index' | 'power';
export const METER_SOURCES: readonly MeterSource[] = ['index', 'power'];

export interface ConsumptionOptions {
  source: MeterSource;
  /** Power only: readings further apart than this are not integrated across (0: always). */
  maxGapMs: number;
  /** Multiplies the result: a pulse weight, 0.001 for W → kW… */
  factor: number;
  /** Also give the intervals the readings only partly cover, with what they cover. */
  partial: boolean;
}

/**
 * The energy of each interval, dated at its start.
 * - index: a counter that only grows (kWh, m³…). Each step between two readings is spread over its
 *   time, so a day gets its share of a step that spans midnight. A reading lower than the one before
 *   is a counter that restarted from 0 (a meter replaced, a rollover): the step counts as the new
 *   reading.
 * - power: an instantaneous power, integrated over time (the line between readings), in value × hour:
 *   kW gives kWh. Readings more than `maxGapMs` apart are not integrated across.
 */
export function consumptionPerInterval(points: Point[], periods: Periods, options: ConsumptionOptions): Point[] {
  if (points.length < 2) return [];
  const first = points[0].date;
  const last = points[points.length - 1].date;
  const starts = intervalStarts(periods, first, last);
  const energy = new Map<number, number>(starts.map((start) => [start, 0]));
  const gapped = new Set<number>();
  const add = (from: number, to: number, amount: (s: number, e: number) => number, gap: boolean) => {
    for (let start = periods.start(from); start < to; start = periods.next(start)) {
      const end = periods.next(start);
      const s = Math.max(start, from);
      const e = Math.min(end, to);
      if (e <= s) continue;
      if (gap) gapped.add(start);
      else energy.set(start, (energy.get(start) ?? 0) + amount(s, e));
    }
  };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const span = b.date - a.date;
    if (span <= 0) continue;
    if (options.source === 'index') {
      const step = b.value >= a.value ? b.value - a.value : Math.max(0, b.value);
      add(a.date, b.date, (s, e) => (step * (e - s)) / span, false);
    } else {
      const gap = options.maxGapMs > 0 && span > options.maxGapMs;
      add(a.date, b.date, (s, e) => ((valueOnSegment(a, b, s) + valueOnSegment(a, b, e)) / 2) * (e - s) / HOUR_MS, gap);
    }
  }

  const out: Point[] = [];
  for (const start of starts) {
    const end = periods.next(start);
    const whole = first <= start && last >= end && !gapped.has(start);
    if (!whole && !options.partial) continue;
    out.push({ date: start, value: (energy.get(start) ?? 0) * options.factor });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Degree-days
// ─────────────────────────────────────────────────────────────────────────────

export type DegreeDayKind = 'heating' | 'cooling';
export const DEGREE_DAY_KINDS: readonly DegreeDayKind[] = ['heating', 'cooling'];
export type DegreeDayMethod = 'mean' | 'minmax' | 'hourly';
export const DEGREE_DAY_METHODS: readonly DegreeDayMethod[] = ['mean', 'minmax', 'hourly'];

export interface DegreeDayOptions {
  kind: DegreeDayKind;
  base: number;
  method: DegreeDayMethod;
  maxGapMs: number;
  timezone: TimeZoneMode;
}

/**
 * The degree-days of each interval, dated at its start: per day, how far the outdoor temperature was
 * below the base (heating) or above it (cooling), summed over the interval's days.
 * - mean: from the day's mean temperature — the time-weighted mean of the line between readings;
 * - minmax: from (min + max) / 2 of the day's readings, the Météo-France convention;
 * - hourly: each hour's mean counted on its own, / 24 — a mild day with cold hours still counts.
 * A day counts only when the readings cover it (see covers); an interval of several days only when
 * all of its days do.
 */
export function degreeDaysPerInterval(points: Point[], periods: Periods, options: DegreeDayOptions): Point[] {
  if (points.length < 2) return [];
  const days = fixedPeriods(DAY_MS, options.timezone);
  const gap = (t: number) => (options.kind === 'heating' ? Math.max(0, options.base - t) : Math.max(0, t - options.base));
  const dayValue = (s: number, e: number): number | undefined => {
    if (!covers(points, s, e, options.maxGapMs)) return undefined;
    if (options.method === 'hourly') {
      let total = 0;
      for (let h = s; h < e; h += HOUR_MS) {
        const to = Math.min(e, h + HOUR_MS);
        total += (gap(integral(points, h, to) / (to - h)) * (to - h)) / HOUR_MS;
      }
      return total / 24;
    }
    if (options.method === 'minmax') {
      let min = Infinity;
      let max = -Infinity;
      eachSegment(points, s, e, (a, b, from, to) => {
        for (const v of [valueOnSegment(a, b, from), valueOnSegment(a, b, to)]) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      });
      for (let i = Math.max(0, pointAtOrBefore(points, s)); i < points.length && points[i].date <= e; i++) {
        if (points[i].date < s) continue;
        min = Math.min(min, points[i].value);
        max = Math.max(max, points[i].value);
      }
      return gap((min + max) / 2);
    }
    return gap(integral(points, s, e) / (e - s));
  };

  const out: Point[] = [];
  for (const start of intervalStarts(periods, points[0].date, points[points.length - 1].date)) {
    const end = periods.next(start);
    let total = 0;
    let whole = true;
    for (let day = days.start(start); day < end; day = days.next(day)) {
      const value = dayValue(day, days.next(day));
      if (value === undefined) {
        whole = false;
        break;
      }
      total += value;
    }
    if (whole) out.push({ date: start, value: total });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
//  The calendar
// ─────────────────────────────────────────────────────────────────────────────

const WEEKDAYS: Record<string, number> = {
  mon: 1, monday: 1, lun: 1, lundi: 1,
  tue: 2, tuesday: 2, mar: 2, mardi: 2,
  wed: 3, wednesday: 3, mer: 3, mercredi: 3,
  thu: 4, thursday: 4, jeu: 4, jeudi: 4,
  fri: 5, friday: 5, ven: 5, vendredi: 5,
  sat: 6, saturday: 6, sam: 6, samedi: 6,
  sun: 7, sunday: 7, dim: 7, dimanche: 7,
};

const weekdayOf = (token: string, label: string): number => {
  const text = token.trim().toLowerCase();
  const n = /^[1-7]$/.test(text) ? Number(text) : WEEKDAYS[text];
  if (!n) throw new Error(`invalid "${label}": unknown day ${JSON.stringify(token)} — use mon…sun, lun…dim or 1 (Monday)…7`);
  return n;
};

/** Weekdays (1 Monday … 7 Sunday) from "mon-fri", "lun,mar,mer", "1-5"… */
export function parseWeekdays(value: unknown, label: string): Set<number> {
  const text = String(value ?? '').trim();
  const days = new Set<number>();
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const range = part.split('-');
    if (range.length === 2) {
      const from = weekdayOf(range[0], label);
      const to = weekdayOf(range[1], label);
      for (let d = from; ; d = (d % 7) + 1) {
        days.add(d);
        if (d === to) break;
      }
    } else days.add(weekdayOf(part, label));
  }
  if (days.size === 0) throw new Error(`invalid "${label}": no day given`);
  return days;
}

/** Easter Sunday of a year (Gregorian calendar), as [month (1–12), day]. */
export function easterSunday(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

export type PublicHolidays = 'none' | 'france' | 'france-alsace-moselle';
export const PUBLIC_HOLIDAYS: readonly PublicHolidays[] = ['none', 'france', 'france-alsace-moselle'];

/** The public holidays of a year, as "YYYY-MM-DD". */
export function publicHolidays(year: number, which: PublicHolidays): string[] {
  if (which === 'none') return [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const key = (month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
  const [em, ed] = easterSunday(year);
  const easter = Date.UTC(year, em - 1, ed);
  const fromEaster = (days: number) => {
    const d = new Date(easter + days * DAY_MS);
    return key(d.getUTCMonth() + 1, d.getUTCDate());
  };
  const days = [
    key(1, 1), fromEaster(1), key(5, 1), key(5, 8), fromEaster(39), fromEaster(50),
    key(7, 14), key(8, 15), key(11, 1), key(11, 11), key(12, 25),
  ];
  if (which === 'france-alsace-moselle') days.push(fromEaster(-2), key(12, 26));
  return days.sort();
}

export interface DayTypeOptions {
  days: Set<number>;
  holidays: Set<string>;
  publicHolidays: PublicHolidays;
  timezone: TimeZoneMode;
  /** Count the working days of the interval holding each point, instead of 1 / 0 for its day. */
  periods?: Periods;
}

/**
 * 1 for each point dated on one of `days` and not a holiday, else 0 — at the point's date; with
 * `periods`, the number of such days in the interval holding the point.
 */
export function dayTypes(points: Point[], options: DayTypeOptions): Point[] {
  const years = new Map<number, Set<string>>();
  const holidaysOf = (year: number) => {
    let set = years.get(year);
    if (!set) years.set(year, (set = new Set(publicHolidays(year, options.publicHolidays))));
    return set;
  };
  const working = (t: number): number => {
    const { key, weekday } = calendarDay(t, options.timezone);
    const holiday = options.holidays.has(key) || holidaysOf(Number(key.slice(0, 4))).has(key);
    return options.days.has(weekday) && !holiday ? 1 : 0;
  };
  const periods = options.periods;
  if (!periods) return points.map((point) => ({ date: point.date, value: working(point.date) }));
  const days = fixedPeriods(DAY_MS, options.timezone);
  return points.map((point) => {
    const start = periods.start(point.date);
    const end = periods.next(start);
    let count = 0;
    for (let day = days.start(start); day < end; day = days.next(day)) count += working(day);
    return { date: point.date, value: count };
  });
}

/** Dates from a "holidays" parameter: "2025-12-24, 2025-12-31" or "24/12/2025; 31/12/2025", one per item. */
export function parseHolidays(value: unknown, label: string, zone: TimeZoneMode): Set<string> {
  const text = String(value ?? '').trim();
  const out = new Set<string>();
  for (const item of text.split(/[,;\n]+/).map((part) => part.trim()).filter(Boolean)) {
    out.add(calendarDay(parseDate(item, label, zone), zone).key);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Student's t
// ─────────────────────────────────────────────────────────────────────────────

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const z = x - 1;
  let a = LANCZOS[0];
  const t = z + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** The continued fraction of the incomplete beta function (Lentz). */
function betaFraction(a: number, b: number, x: number): number {
  const TINY = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 3e-14) break;
  }
  return h;
}

/** The regularized incomplete beta function I_x(a, b). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(a, b, x)) / a : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

/** P(|T| ≤ t) for Student's t with `dof` degrees of freedom. */
export function studentTwoSided(t: number, dof: number): number {
  return 1 - incompleteBeta(dof / (dof + t * t), dof / 2, 0.5);
}

/** t such that P(|T| ≤ t) = confidence: e.g. 1.812 for 90 % with 10 degrees of freedom. */
export function studentT(confidence: number, dof: number): number {
  if (!(dof > 0) || !(confidence > 0 && confidence < 1)) return NaN;
  let hi = 1;
  while (studentTwoSided(hi, dof) < confidence && hi < 1e6) hi *= 2;
  let lo = 0;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (studentTwoSided(mid, dof) < confidence) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ─────────────────────────────────────────────────────────────────────────────
//  The statistics of a baseline (ASHRAE Guideline 14)
// ─────────────────────────────────────────────────────────────────────────────

export interface CoefficientStatistics {
  name: string;
  value: number;
  standardError: number | null;
  tStat: number | null;
}

export interface BaselineStatistics {
  interval: string;
  baselineStart: number | null;
  baselineEnd: number | null;
  /** Whether the baseline period is over at the run's time: the model no longer changes. */
  complete: boolean;
  /** Intervals learned (n), parameters of the model (p: the constant and one per variable). */
  samples: number;
  parameters: number;
  /** The mean energy of an interval of the baseline period. */
  meanEnergy: number | null;
  r2: number | null;
  adjustedR2: number | null;
  rmse: number | null;
  /** CV(RMSE) and NMBE, in %. */
  cvrmse: number | null;
  nmbe: number | null;
  /** Lag-1 autocorrelation of the residuals (0 to 0.99), and the effective number of samples n' = n·(1 − ρ)/(1 + ρ). */
  autocorrelation: number | null;
  effectiveSamples: number | null;
  coefficients: CoefficientStatistics[];
  thresholds: { maxCvrmse: number; maxNmbe: number; minR2: number; minTStat: number };
  checks: { cvrmse: boolean; nmbe: boolean; r2: boolean; tStats: boolean };
  /** The period is over and every check passes. */
  valid: boolean;
}

export interface StatisticsThresholds {
  maxCvrmse?: number;
  maxNmbe?: number;
  minR2?: number;
  minTStat?: number;
}

/**
 * Guideline 14's limits for a baseline: CV(RMSE) ≤ 15 % and |NMBE| ≤ 5 % for monthly data, 30 % and
 * 10 % for hourly — used here for any interval shorter than a month. R² ≥ 0.75 and |t| ≥ 2 are common
 * practice (IPMVP's statistics guide), not limits of the guideline.
 */
export function defaultThresholds(periods: Periods): Required<StatisticsThresholds> {
  const monthly = periods.typicalMs >= 28 * DAY_MS;
  return { maxCvrmse: monthly ? 15 : 30, maxNmbe: monthly ? 5 : 10, minR2: 0.75, minTStat: 2 };
}

/** The variables' names, as stored, or "variable 1"… */
export const variableNames = (model: RegressionModel): string[] =>
  Array.from({ length: model.features }, (_, i) => model.ipmvp?.variables[i] || `variable ${i + 1}`);

/** The statistics of a regression learned from sums, at the run's time. */
export function baselineStatistics(model: RegressionModel, referenceTime: number, thresholds: StatisticsThresholds = {}): BaselineStatistics {
  const periods = periodsOf(model.interval, model.timezone);
  const limits = { ...defaultThresholds(periods), ...Object.fromEntries(Object.entries(thresholds).filter(([, v]) => v !== undefined)) };
  const size = model.features + 1;
  const n = model.weight;
  const to = model.ipmvp?.to ?? null;
  const names = ['constant', ...variableNames(model)];
  const base: BaselineStatistics = {
    interval: model.interval,
    baselineStart: model.ipmvp?.from ?? null,
    baselineEnd: to,
    complete: to !== null && referenceTime >= to,
    samples: model.samples,
    parameters: size,
    meanEnergy: n > 0 ? compact(model.xty[0] / n) : null,
    r2: null,
    adjustedR2: null,
    rmse: null,
    cvrmse: null,
    nmbe: null,
    autocorrelation: null,
    effectiveSamples: null,
    coefficients: (model.coefficients ?? []).map((value, i) => ({ name: names[i], value, standardError: null, tStat: null })),
    thresholds: limits,
    checks: { cvrmse: false, nmbe: false, r2: false, tStats: false },
    valid: false,
  };
  const fit = fitFromSums(model.xtx, model.xty, model.yty, n, size);
  if (!fit) return base;

  const { beta, rss, normal } = fit;
  const mean = model.xty[0] / n;
  const sst = Math.max(0, model.yty - n * mean * mean);
  const dof = n - size;
  const r2 = sst > 0 ? Math.min(1, Math.max(0, 1 - rss / sst)) : rss === 0 ? 1 : 0;
  const sigma2 = rss / dof;
  const rmse = Math.sqrt(sigma2);
  // Σ(y − ŷ) = Σy − β·Σx, Σx being the first row of XᵀX.
  let residualSum = model.xty[0];
  for (let j = 0; j < size; j++) residualSum -= beta[j] * model.xtx[j];
  const cvrmse = mean !== 0 ? (rmse / Math.abs(mean)) * 100 : null;
  const nmbe = mean !== 0 ? (residualSum / (dof * Math.abs(mean))) * 100 : null;

  const coefficients = beta.map((value, j) => {
    const unit = new Array(size).fill(0);
    unit[j] = 1;
    const column = solveLinear(normal, unit, size);
    const variance = column ? sigma2 * column[j] : NaN;
    const standardError = variance >= 0 ? Math.sqrt(variance) : NaN;
    return {
      name: names[j],
      value: compact(value),
      standardError: Number.isFinite(standardError) ? compact(standardError) : null,
      tStat: Number.isFinite(standardError) && standardError > 0 ? compact(value / standardError) : null,
    };
  });

  let rho = 0;
  const lag = model.lag;
  if (lag && lag.pairs >= 2 && rss > 0) {
    let lagged = lag.yy;
    for (let i = 0; i < size; i++) {
      lagged -= beta[i] * lag.xy[i];
      for (let j = 0; j < size; j++) lagged += beta[i] * lag.xx[i * size + j] * beta[j];
    }
    rho = Math.min(0.99, Math.max(0, lagged / lag.pairs / (rss / n)));
  }

  const checks = {
    cvrmse: cvrmse !== null && cvrmse <= limits.maxCvrmse,
    nmbe: nmbe !== null && Math.abs(nmbe) <= limits.maxNmbe,
    r2: r2 >= limits.minR2,
    tStats: coefficients.slice(1).every((c) => c.tStat !== null && Math.abs(c.tStat) >= limits.minTStat),
  };
  return {
    ...base,
    r2: compact(r2),
    adjustedR2: dof > 0 ? compact(1 - ((1 - r2) * (n - 1)) / dof) : null,
    rmse: compact(rmse),
    cvrmse: cvrmse === null ? null : compact(cvrmse),
    nmbe: nmbe === null ? null : compact(nmbe),
    autocorrelation: compact(rho),
    effectiveSamples: compact((n * (1 - rho)) / (1 + rho)),
    coefficients,
    checks,
    valid: base.complete && checks.cvrmse && checks.nmbe && checks.r2 && checks.tStats,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  The savings ledger
// ─────────────────────────────────────────────────────────────────────────────

/** A model as IPMVP_TRACK_SAVINGS and IPMVP_ADJUSTED_BASELINE need it: an IPMVP baseline. */
export function asIpmvpBaseline(model: unknown, label: string): RegressionModel {
  const m = model as RegressionModel | undefined;
  if (!m || m.model !== 'regression' || !m.ipmvp) {
    throw new Error(`${label}: expected a baseline learned by IPMVP_LEARN_BASELINE`);
  }
  return m;
}

/**
 * The adjusted baseline of each interval the energy and the variables share, over by `until` (when
 * given): what the baseline expects for that interval's variables (+ `adjustment`), next to the energy measured.
 */
export function adjustedRows(
  model: RegressionModel,
  energy: Point[],
  variables: Point[][],
  until: number | undefined,
  adjustment: number
): { date: number; adjusted: number | undefined; measured: number }[] {
  if (variables.length !== model.features) {
    throw new Error(`the baseline was learned with ${model.features} variable(s), ${variables.length} wired`);
  }
  const periods = periodsOf(model.interval, model.timezone);
  const names = ['the energy', ...variableNames(model).map((name) => `the variable « ${name} »`)];
  return alignRows([energy, ...variables], periods, model.timezone, until, { aggregates: regressionAggregates(model), onePerInterval: names }).map((row) => {
    const expected = regressionAt(model, row.values.slice(1));
    return { date: row.date, adjusted: expected === undefined ? undefined : expected + adjustment, measured: row.values[0] };
  });
}

export interface TrackOptions {
  /** The reporting period: intervals wholly within [from, to). from: the end of the baseline period when null. */
  from: number | null;
  to: number | null;
  /** Non-routine adjustment: energy added to the adjusted baseline of each interval (may be negative). */
  adjustment: number;
}

const snapshotOf = (model: RegressionModel, referenceTime: number): BaselineSnapshot | null => {
  const stats = baselineStatistics(model, referenceTime);
  if (stats.cvrmse === null || stats.autocorrelation === null) return null;
  return { n: compact(model.weight), p: stats.parameters, cvrmse: compact(stats.cvrmse / 100), rho: stats.autocorrelation };
};

/**
 * The ledger after tracking the reporting intervals over by `until`: for each, the adjusted baseline
 * and the energy measured, replacing what was tracked for it before — so tracking a window again
 * changes nothing, and night after night gives the ledger tracked at once.
 */
export function trackSavings(
  previous: SavingsLedger | undefined,
  model: RegressionModel,
  energy: Point[],
  variables: Point[][],
  options: TrackOptions,
  until: number
): SavingsLedger {
  if (previous && (previous.interval !== model.interval || previous.timezone !== model.timezone)) {
    throw new Error(
      `the ledger was kept per "${previous.interval}" (${previous.timezone}), the baseline is per "${model.interval}" ` +
      `(${model.timezone}): keep this baseline's savings in another attribute`
    );
  }
  const from = options.from ?? model.ipmvp?.to ?? null;
  if (from === null) throw new Error('no reporting period: set "reportingStart", or give the baseline an end');
  const to = options.to;
  const periods = periodsOf(model.interval, model.timezone);
  const rows = new Map<number, LedgerRow>((previous?.rows ?? []).map((row) => [row[0], row]));
  for (const row of adjustedRows(model, energy, variables, until, options.adjustment)) {
    if (row.date < from || (to !== null && periods.next(row.date) > to)) continue;
    if (row.adjusted === undefined) throw new Error('the baseline has no coefficients yet: it has not learned enough intervals');
    rows.set(row.date, [row.date, compact(row.adjusted), compact(row.measured)]);
  }
  const sorted = [...rows.values()].sort((a, b) => a[0] - b[0]);
  const baseline = snapshotOf(model, until);
  const ledger: SavingsLedger = {
    model: 'savings',
    version: SAVINGS_VERSION,
    interval: model.interval,
    timezone: model.timezone,
    from,
    to,
    baseline,
    rows: sorted,
    updatedAt: until,
  };
  // Nothing new: the same ledger, so that saving it writes nothing.
  if (previous && JSON.stringify({ ...previous, updatedAt: 0 }) === JSON.stringify({ ...ledger, updatedAt: 0 })) return previous;
  return ledger;
}

export type LedgerRange = 'all' | 'last' | 'currentMonth' | 'previousMonth' | 'currentYear' | 'previousYear';
export const LEDGER_RANGES: readonly LedgerRange[] = ['all', 'last', 'currentMonth', 'previousMonth', 'currentYear', 'previousYear'];

/** The rows of the ledger in a range, relative to the run's time, in the ledger's clock; then within [from, to) when given. */
export function ledgerRows(ledger: SavingsLedger, range: LedgerRange, referenceTime: number, from?: number, to?: number): LedgerRow[] {
  let rows = ledger.rows;
  if (range === 'last') rows = rows.slice(-1);
  else if (range !== 'all') {
    const periods = monthPeriods(range.endsWith('Month') ? 1 : 12, ledger.timezone);
    const current = periods.start(referenceTime);
    const start = range.startsWith('previous') ? periods.start(current - 1) : current;
    const end = periods.next(start);
    rows = rows.filter((row) => row[0] >= start && row[0] < end);
  }
  if (from !== undefined) rows = rows.filter((row) => row[0] >= from);
  if (to !== undefined) rows = rows.filter((row) => row[0] < to);
  return rows;
}

export interface SavingsSummary {
  intervals: number;
  adjustedBaseline: number;
  measured: number;
  /** Avoided energy: adjusted baseline − measured. Positive: energy saved. */
  savings: number;
  /** Savings / adjusted baseline, %. */
  percent: number | null;
  /** The savings' uncertainty at the confidence, in energy (ASHRAE Guideline 14), and as a % of the savings. */
  uncertainty: number | null;
  uncertaintyPercent: number | null;
}

/**
 * Totals over rows, and their uncertainty (ASHRAE Guideline 14, Annex B, after Reddy and Claridge):
 * ΔE_save = t × 1.26 × CV(RMSE) × √((n / n′) × (1 + 2 / n′) / m) × E_adjusted baseline, with n the
 * baseline's intervals, n′ = n·(1 − ρ)/(1 + ρ) for autocorrelated residuals, m the reporting intervals
 * and t Student's t at the confidence with n − p degrees of freedom. Guideline 14 asks for an
 * uncertainty below 50 % of the savings at 68 % confidence.
 */
export function savingsSummary(rows: LedgerRow[], baseline: BaselineSnapshot | null, confidence: number): SavingsSummary {
  const m = rows.length;
  const adjustedBaseline = rows.reduce((acc, row) => acc + row[1], 0);
  const measured = rows.reduce((acc, row) => acc + row[2], 0);
  const savings = adjustedBaseline - measured;
  let uncertainty: number | null = null;
  if (m > 0 && baseline && baseline.n > baseline.p) {
    const nPrime = (baseline.n * (1 - baseline.rho)) / (1 + baseline.rho);
    const t = studentT(confidence, baseline.n - baseline.p);
    const fraction = t * 1.26 * baseline.cvrmse * Math.sqrt((baseline.n / nPrime) * (1 + 2 / nPrime) / m);
    if (Number.isFinite(fraction)) uncertainty = Math.abs(fraction * adjustedBaseline);
  }
  return {
    intervals: m,
    adjustedBaseline: compact(adjustedBaseline),
    measured: compact(measured),
    savings: compact(savings),
    percent: adjustedBaseline !== 0 ? compact((savings / adjustedBaseline) * 100) : null,
    uncertainty: uncertainty === null ? null : compact(uncertainty),
    uncertaintyPercent: uncertainty !== null && savings !== 0 ? compact((uncertainty / Math.abs(savings)) * 100) : null,
  };
}
