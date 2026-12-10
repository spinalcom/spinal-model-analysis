/**
 * The arithmetic behind the predictive-maintenance blocks (predictive.algorithms.ts): regular
 * buckets, line fits, and the two models that learn an equipment's normal behaviour.
 *
 * Plain TypeScript, no dependency: a run costs what it reads. A model is a small JSON object kept
 * in an attribute of the equipment (SAVE_PREDICTIVE_MODEL); learning it again only takes the
 * points it has not seen yet (`lastDate`), so a run repeated over the same window changes nothing.
 */

export interface Point {
  date: number;
  value: number;
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export type TimeZoneMode = 'local' | 'utc';

/**
 * A model learned by LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE (a regression), or the
 * savings ledger of IPMVP_TRACK_SAVINGS, as stored.
 */
export type LearnedModel = BaselineModel | RegressionModel | SavingsLedger;

const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  sec: 1000,
  m: MINUTE_MS,
  min: MINUTE_MS,
  h: HOUR_MS,
  hr: HOUR_MS,
  d: DAY_MS,
  j: DAY_MS,
  w: WEEK_MS,
};

/** A duration: "15m", "1h", "30s", "1d", "1w", "500ms" — or a number, of minutes. */
export function parseDuration(value: unknown, label: string): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value * MINUTE_MS;
  if (typeof value === 'string') {
    const match = value.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|hr|d|j|w)?$/);
    if (match) {
      const ms = parseFloat(match[1]) * UNIT_MS[match[2] || 'm'];
      if (ms > 0) return ms;
    }
  }
  throw new Error(`invalid "${label}": expected a duration such as "15m", "1h", "1d" or "1w", got ${JSON.stringify(value)}`);
}

/** A parameter read as a number, or the fallback when it is left empty. */
export function numberParam(value: unknown, label: string, fallback: number): number {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`invalid "${label}": expected a number, got ${JSON.stringify(value)}`);
  return n;
}

/** A choice parameter, case ignored; the fallback when left empty. */
export function choiceParam<T extends string>(value: unknown, label: string, choices: readonly T[], fallback: T): T {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const wanted = String(value).trim().toLowerCase();
  const found = choices.find((choice) => choice.toLowerCase() === wanted);
  if (!found) throw new Error(`invalid "${label}": expected one of ${choices.join(', ')}, got ${JSON.stringify(value)}`);
  return found;
}

/**
 * A timeseries as the blocks receive it ({ date, value }[]), checked, sorted by date, a boolean
 * read as 1 / 0. A point whose value is not a number is left out.
 */
export function toPoints(input: unknown, label: string): Point[] {
  if (!Array.isArray(input)) throw new Error(`${label}: expected a timeseries ({ date, value }[])`);
  const points: Point[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') throw new Error(`${label}: expected a timeseries ({ date, value }[])`);
    const date = Number((item as Point).date);
    const raw = (item as { value: unknown }).value;
    if (!Number.isFinite(date)) throw new Error(`${label}: a point has no date`);
    const value = typeof raw === 'boolean' ? (raw ? 1 : 0) : Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value)) continue;
    points.push({ date, value });
  }
  return points.sort((a, b) => a.date - b.date);
}

/** Whether a value is a timeseries ({ date, value }[]), rather than one value. */
export function isSeries(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => item !== null && typeof item === 'object' && 'date' in item && 'value' in item);
}

/** A number, or a numeric text (an attribute). */
export function toValue(value: unknown, label: string): number {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  throw new Error(`${label}: expected a number, got ${JSON.stringify(value)}`);
}

/** Keeps 8 significant digits: what a model stores. */
const compact = (n: number): number => (Number.isFinite(n) ? Number(n.toPrecision(8)) : n);
/** Keeps 12: the sums a regression is solved from, few, and which a run adds to again and again. */
const compactSum = (n: number): number => (Number.isFinite(n) ? Number(n.toPrecision(12)) : n);

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Regular buckets
// ─────────────────────────────────────────────────────────────────────────────

function startOfDay(t: number, zone: TimeZoneMode): number {
  const d = new Date(t);
  if (zone === 'utc') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** The calendar day of `t` as a number of days since 1970-01-01, in the zone. */
function dayNumber(t: number, zone: TimeZoneMode): number {
  const d = new Date(t);
  return zone === 'utc'
    ? Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS)
    : Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** Midnight, in the zone, of a day numbered as dayNumber() does. */
function dayStart(day: number, zone: TimeZoneMode): number {
  const d = new Date(day * DAY_MS);
  return zone === 'utc'
    ? d.getTime()
    : new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
}

/** 1970-01-05 was a Monday: buckets of whole weeks start on Mondays. */
const FIRST_MONDAY = 4;

/**
 * The start of the bucket holding `t`, for buckets of `intervalMs`:
 * - an interval that divides a day ("15m", "1h", "6h") starts at midnight, in the zone;
 * - whole days ("1d", "7d") start at midnight — whole weeks on a Monday;
 * - any other interval is counted from 1970-01-01 UTC.
 */
export function bucketStartOf(intervalMs: number, zone: TimeZoneMode): (t: number) => number {
  if (intervalMs <= DAY_MS && DAY_MS % intervalMs === 0) {
    return (t) => {
      const midnight = startOfDay(t, zone);
      return midnight + Math.floor((t - midnight) / intervalMs) * intervalMs;
    };
  }
  if (intervalMs % DAY_MS === 0) {
    const days = intervalMs / DAY_MS;
    return (t) => {
      const day = dayNumber(t, zone);
      return dayStart(Math.floor((day - FIRST_MONDAY) / days) * days + FIRST_MONDAY, zone);
    };
  }
  return (t) => Math.floor(t / intervalMs) * intervalMs;
}

/**
 * Regular intervals of time: fixed durations ("15m", "1h", "1d", "1w", see bucketStartOf) or calendar
 * months ("month", "3mo" for quarters, "12mo" for years, starting in January).
 */
export interface Periods {
  /** The start of the interval holding `t`. */
  start(t: number): number;
  /** The start of the interval after the one that starts at `start`. */
  next(start: number): number;
  /** About how long an interval is, ms (a month: 30 days) — to tell monthly data from hourly. */
  typicalMs: number;
}

const MONTHS = /^(\d+)?\s*(mo|mos|month|months|mois)$/;

/** Whether an interval is given in calendar months ("month", "3mo"…). */
export const isMonthInterval = (value: unknown): boolean => typeof value === 'string' && MONTHS.test(value.trim().toLowerCase());

/** Intervals of a fixed duration, in the zone (see bucketStartOf). */
export function fixedPeriods(intervalMs: number, zone: TimeZoneMode): Periods {
  const start = bucketStartOf(intervalMs, zone);
  return {
    start,
    next: (from) => {
      let next = start(from + intervalMs);
      if (next <= from) next = start(from + intervalMs + HOUR_MS); // a day made longer by a clock change
      return next;
    },
    typicalMs: intervalMs,
  };
}

/** Calendar months, `count` at a time, counted from January; their first day at midnight, in the zone. */
export function monthPeriods(count: number, zone: TimeZoneMode): Periods {
  const indexOf = (t: number): number => {
    const d = new Date(t);
    return zone === 'utc' ? d.getUTCFullYear() * 12 + d.getUTCMonth() : d.getFullYear() * 12 + d.getMonth();
  };
  const startOf = (index: number): number => {
    const year = Math.floor(index / 12);
    const month = index - year * 12;
    return zone === 'utc' ? Date.UTC(year, month, 1) : new Date(year, month, 1).getTime();
  };
  return {
    start: (t) => startOf(Math.floor(indexOf(t) / count) * count),
    next: (from) => startOf(Math.floor(indexOf(from) / count) * count + count),
    typicalMs: count * 30 * DAY_MS,
  };
}

/** The intervals an "interval" parameter names: a duration ("15m", "1h", "1d", "1w") or months ("month", "3mo"). */
export function periodsOf(interval: unknown, zone: TimeZoneMode, label = 'interval'): Periods {
  if (typeof interval === 'string') {
    const months = interval.trim().toLowerCase().match(MONTHS);
    if (months) {
      const count = months[1] ? parseInt(months[1], 10) : 1;
      if (count > 0) return monthPeriods(count, zone);
    }
  }
  try {
    return fixedPeriods(parseDuration(interval, label), zone);
  } catch {
    throw new Error(`invalid "${label}": expected a duration such as "15m", "1h", "1d" or "1w", or "month", got ${JSON.stringify(interval)}`);
  }
}

export type Aggregate = 'mean' | 'min' | 'max' | 'sum' | 'first' | 'last' | 'count';
export const AGGREGATES: readonly Aggregate[] = ['mean', 'min', 'max', 'sum', 'first', 'last', 'count'];
export type Fill = 'none' | 'previous' | 'zero';
export const FILLS: readonly Fill[] = ['none', 'previous', 'zero'];

/** Buckets a resample may fill at most: past this the interval is surely too small for the window. */
export const MAX_BUCKETS = 100_000;

/** The points grouped into regular buckets, one point per bucket (dated at its start). */
export function resample(
  points: Point[],
  interval: number | Periods,
  aggregate: Aggregate = 'mean',
  zone: TimeZoneMode = 'local',
  fill: Fill = 'none'
): Point[] {
  if (points.length === 0) return [];
  const periods = typeof interval === 'number' ? fixedPeriods(interval, zone) : interval;
  const bucketOf = periods.start;
  const groups = new Map<number, number[]>();
  for (const point of points) {
    const start = bucketOf(point.date);
    let values = groups.get(start);
    if (!values) groups.set(start, (values = []));
    values.push(point.value);
  }
  const reduce = (values: number[]): number => {
    switch (aggregate) {
      case 'min': return Math.min(...values);
      case 'max': return Math.max(...values);
      case 'sum': return values.reduce((a, b) => a + b, 0);
      case 'first': return values[0];
      case 'last': return values[values.length - 1];
      case 'count': return values.length;
      default: return values.reduce((a, b) => a + b, 0) / values.length;
    }
  };
  const starts = [...groups.keys()].sort((a, b) => a - b);
  if (fill === 'none') return starts.map((date) => ({ date, value: reduce(groups.get(date) as number[]) }));

  const out: Point[] = [];
  const last = starts[starts.length - 1];
  let previous: number | undefined;
  for (let start = starts[0]; start <= last;) {
    const values = groups.get(start);
    if (values) previous = reduce(values);
    const value = values ? (previous as number) : fill === 'zero' || aggregate === 'sum' || aggregate === 'count' ? 0 : (previous as number);
    out.push({ date: start, value });
    if (out.length > MAX_BUCKETS) {
      throw new Error(`more than ${MAX_BUCKETS} buckets to fill: choose a longer interval, or "fill": "none"`);
    }
    start = periods.next(start);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Line fits
// ─────────────────────────────────────────────────────────────────────────────

export type FitMethod = 'least-squares' | 'theil-sen';
export const FIT_METHODS: readonly FitMethod[] = ['least-squares', 'theil-sen'];

/** A line through a series: value = intercept + slope × (t − t0), slope per ms. */
export interface LineFit {
  slope: number;
  intercept: number;
  t0: number;
  /** Share of the variance the line explains, 0 to 1 (0 for a line that explains none of it). */
  r2: number;
  n: number;
}

export const valueOnLine = (fit: LineFit, t: number): number => fit.intercept + fit.slope * (t - fit.t0);

/** Theil–Sen compares every pair of points: past this many points, consecutive points are averaged first. */
const THEIL_SEN_MAX_POINTS = 200;

/** The series in at most `max` points, each the mean of consecutive points (dates and values). */
function thin(points: Point[], max: number): Point[] {
  if (points.length <= max) return points;
  const out: Point[] = [];
  for (let g = 0; g < max; g++) {
    const from = Math.floor((g * points.length) / max);
    const to = Math.floor(((g + 1) * points.length) / max);
    let date = 0;
    let value = 0;
    for (let i = from; i < to; i++) {
      date += points[i].date;
      value += points[i].value;
    }
    out.push({ date: date / (to - from), value: value / (to - from) });
  }
  return out;
}

/** The line through the points, or undefined with fewer than 2 points or no time between them. */
export function fitLine(points: Point[], method: FitMethod = 'least-squares'): LineFit | undefined {
  const n = points.length;
  if (n < 2) return undefined;
  const t0 = points.reduce((acc, p) => acc + p.date, 0) / n;
  const meanY = points.reduce((acc, p) => acc + p.value, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.date - t0) ** 2;
    sxy += (p.date - t0) * (p.value - meanY);
  }
  if (sxx === 0) return undefined;

  let slope: number;
  let intercept: number;
  if (method === 'theil-sen') {
    const sample = thin(points, THEIL_SEN_MAX_POINTS);
    const slopes: number[] = [];
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < sample.length; j++) {
        const dt = sample[j].date - sample[i].date;
        if (dt !== 0) slopes.push((sample[j].value - sample[i].value) / dt);
      }
    }
    if (slopes.length === 0) return undefined;
    slope = median(slopes.sort((a, b) => a - b));
    intercept = median(points.map((p) => p.value - slope * (p.date - t0)).sort((a, b) => a - b));
  } else {
    slope = sxy / sxx;
    intercept = meanY;
  }

  let ssRes = 0;
  let ssTot = 0;
  for (const p of points) {
    ssRes += (p.value - (intercept + slope * (p.date - t0))) ** 2;
    ssTot += (p.value - meanY) ** 2;
  }
  const r2 = ssTot === 0 ? (ssRes === 0 ? 1 : 0) : Math.max(0, 1 - ssRes / ssTot);
  return { slope, intercept, t0, r2, n };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Scores against a window
// ─────────────────────────────────────────────────────────────────────────────

/** A spread (std or scaled MAD) this small, next to the values, counts as none. */
const tinySpread = (center: number): number => 1e-9 * Math.max(1, Math.abs(center));

/** Center and spread of a sample: median and MAD × 1.4826 (robust), else mean and standard deviation. */
export function centerAndSpread(values: number[], robust: boolean): { center: number; spread: number } {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const std = Math.sqrt(values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length);
  if (!robust) return { center: mean, spread: std };
  const sorted = [...values].sort((a, b) => a - b);
  const center = median(sorted);
  const mad = median(values.map((v) => Math.abs(v - center)).sort((a, b) => a - b)) * 1.4826;
  // Over half the values equal: the MAD is 0 though the rest vary — the standard deviation tells.
  return { center, spread: mad > tinySpread(center) ? mad : std };
}

/** (value − center) / spread, the spread no smaller than minStd (when given). */
export function zScore(value: number, center: number, spread: number, minStd = 0): number {
  const scale = Math.max(spread, minStd, tinySpread(center));
  return (value - center) / scale;
}

export type Reduce = 'mean' | 'last' | 'maxAbs';
export const REDUCES: readonly Reduce[] = ['mean', 'last', 'maxAbs'];

/** One score out of several, in time order: their mean, the last one, or the farthest from 0. */
export function reduceScores(scores: number[], reduce: Reduce): number {
  if (scores.length === 0) return 0;
  if (reduce === 'last') return scores[scores.length - 1];
  if (reduce === 'maxAbs') return scores.reduce((best, s) => (Math.abs(s) > Math.abs(best) ? s : best), 0);
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Learned models: shared
// ─────────────────────────────────────────────────────────────────────────────

export const MODEL_VERSION = 1;

/** The factor a weight learned `elapsedMs` ago keeps, for a half-life in days (0: it keeps it all). */
export function decay(elapsedMs: number, halfLifeDays: number): number {
  if (!(halfLifeDays > 0) || !(elapsedMs > 0)) return 1;
  return Math.pow(0.5, elapsedMs / (halfLifeDays * DAY_MS));
}

/**
 * A model as a block receives it: the object a block gave, or its JSON (an attribute read with
 * GET_ATTRIBUTE). Nothing (null, blank) is no model yet: learning starts from scratch.
 */
export function readModel(input: unknown, label: string): LearnedModel | undefined {
  if (input === null || input === undefined) return undefined;
  let model: unknown = input;
  if (typeof input === 'string') {
    if (input.trim() === '' || input.trim() === 'null') return undefined;
    try {
      model = JSON.parse(input);
    } catch {
      throw new Error(`${label}: the model is not valid JSON`);
    }
  }
  if (Array.isArray(model)) {
    // A single model wired with other inputs arrives alone; a list here is a wiring mistake.
    throw new Error(`${label}: expected one model, got a list`);
  }
  const kind = (model as { model?: unknown })?.model;
  if (!model || typeof model !== 'object' || (kind !== 'baseline' && kind !== 'regression' && kind !== 'savings')) {
    throw new Error(
      `${label}: expected a model learned by LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE, or the ledger of ` +
      `IPMVP_TRACK_SAVINGS, got ${JSON.stringify(input).slice(0, 80)}`
    );
  }
  if ((model as LearnedModel).version !== MODEL_VERSION) {
    throw new Error(`${label}: model version ${(model as LearnedModel).version} is not supported (expected ${MODEL_VERSION})`);
  }
  return model as LearnedModel;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Baseline: the normal value and spread, per hour of the day or of the week
// ─────────────────────────────────────────────────────────────────────────────

export type Seasonality = 'none' | 'hourOfDay' | 'hourOfWeek';
export const SEASONALITIES: readonly Seasonality[] = ['none', 'hourOfDay', 'hourOfWeek'];

/** A bucket of a baseline: [weight, mean, sum of squared deviations (weighted), time of its last point]. */
export type BaselineBucket = [number, number, number, number];

export interface BaselineModel {
  model: 'baseline';
  version: number;
  seasonality: Seasonality;
  timezone: TimeZoneMode;
  /** The values learned are the means of this interval. */
  interval: string;
  halfLifeDays: number;
  /** A value farther than this many standard deviations from its bucket is learned as if at that distance; 0: as is. */
  clampZ: number;
  /** The start of the last interval learned: earlier ones are not learned again. */
  lastDate: number | null;
  /** The run time it was last learned at. */
  updatedAt: number;
  /** Intervals learned, in all. */
  samples: number;
  /** One per hour of the day / of the week (Monday 00:00 first), or one. */
  buckets: (BaselineBucket | null)[];
}

const BUCKET_COUNT: Record<Seasonality, number> = { none: 1, hourOfDay: 24, hourOfWeek: 168 };

/** The bucket of a time: its hour of the day, or of the week from Monday 00:00, in the zone. */
export function seasonBucket(seasonality: Seasonality, zone: TimeZoneMode, t: number): number {
  if (seasonality === 'none') return 0;
  const d = new Date(t);
  const hour = zone === 'utc' ? d.getUTCHours() : d.getHours();
  if (seasonality === 'hourOfDay') return hour;
  const weekday = ((zone === 'utc' ? d.getUTCDay() : d.getDay()) + 6) % 7;
  return weekday * 24 + hour;
}

/** Learning only counts a bucket as known — and stops clamping — from this many samples. */
export const BASELINE_WARM_SAMPLES = 10;

export interface BaselineOptions {
  seasonality: Seasonality;
  timezone: TimeZoneMode;
  interval: string;
  halfLifeDays: number;
  clampZ: number;
}

/**
 * The baseline after learning the points: averaged per interval, the intervals that ended by
 * `until` (the run's time) and that start after the last one learned. A model learned with
 * another seasonality, time zone or interval cannot go on: learning starts again.
 */
export function learnBaseline(previous: BaselineModel | undefined, points: Point[], options: BaselineOptions, until: number): BaselineModel {
  const intervalMs = parseDuration(options.interval, 'interval');
  const compatible =
    previous &&
    previous.seasonality === options.seasonality &&
    previous.timezone === options.timezone &&
    previous.interval === options.interval &&
    previous.buckets.length === BUCKET_COUNT[options.seasonality];
  const buckets: (BaselineBucket | null)[] = compatible
    ? previous.buckets.map((b) => (b ? [...b] as BaselineBucket : null))
    : new Array(BUCKET_COUNT[options.seasonality]).fill(null);
  let lastDate = compatible ? previous.lastDate : null;
  let samples = compatible ? previous.samples : 0;

  for (const interval of resample(points, intervalMs, 'mean', options.timezone)) {
    if (interval.date + intervalMs > until) continue; // not over yet: learned at a later run
    if (lastDate !== null && interval.date <= lastDate) continue; // learned already
    const index = seasonBucket(options.seasonality, options.timezone, interval.date);
    const bucket = buckets[index] ?? [0, 0, 0, interval.date];
    const kept = decay(interval.date - bucket[3], options.halfLifeDays);
    let [weight, mean, m2] = [bucket[0] * kept, bucket[1], bucket[2] * kept];

    let value = interval.value;
    if (options.clampZ > 0 && weight >= BASELINE_WARM_SAMPLES) {
      const std = Math.sqrt(m2 / weight);
      if (std > tinySpread(mean)) value = Math.min(mean + options.clampZ * std, Math.max(mean - options.clampZ * std, value));
    }
    weight += 1;
    const delta = value - mean;
    mean += delta / weight;
    m2 += delta * (value - mean);

    buckets[index] = [compact(weight), compact(mean), compact(Math.max(0, m2)), interval.date];
    lastDate = interval.date;
    samples++;
  }

  return {
    model: 'baseline',
    version: MODEL_VERSION,
    seasonality: options.seasonality,
    timezone: options.timezone,
    interval: options.interval,
    halfLifeDays: options.halfLifeDays,
    clampZ: options.clampZ,
    lastDate,
    updatedAt: until,
    samples,
    buckets,
  };
}

/** What the baseline expects at a time — undefined while its bucket has fewer than `minSamples`. */
export function baselineAt(model: BaselineModel, t: number, minSamples = 1): { mean: number; std: number; weight: number } | undefined {
  const bucket = model.buckets[seasonBucket(model.seasonality, model.timezone, t)];
  if (!bucket || bucket[0] < Math.max(minSamples, 1e-9)) return undefined;
  return { mean: bucket[1], std: Math.sqrt(bucket[2] / bucket[0]), weight: bucket[0] };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Regression: the value expected from other measures (an expected-behaviour model)
// ─────────────────────────────────────────────────────────────────────────────

export interface RegressionModel {
  model: 'regression';
  version: number;
  /** How many measures explain the target. */
  features: number;
  timezone: TimeZoneMode;
  /** The target and the measures are combined per interval (see aggregate) and paired by interval. */
  interval: string;
  halfLifeDays: number;
  lastDate: number | null;
  updatedAt: number;
  samples: number;
  /** The weighted sums the fit is solved from: XᵀX (row by row), Xᵀy and yᵀy, X starting with a column of 1. */
  weight: number;
  xtx: number[];
  xty: number[];
  yty: number;
  /** Intercept, then one coefficient per measure. Null until there are enough samples. */
  coefficients: number[] | null;
  /** Standard deviation of what the fit does not explain. */
  residualStd: number | null;
  /** How the points of an interval are combined: the target's (absent: mean), and the measures' (absent: mean). */
  aggregate?: Aggregate;
  measuresAggregate?: Aggregate;
  /** Sums over consecutive intervals, from which the autocorrelation of the residuals is told (IPMVP baselines). */
  lag?: LagSums;
  /** Set on an IPMVP baseline (IPMVP_LEARN_BASELINE): its period, and the names of its variables. */
  ipmvp?: IpmvpInfo;
}

/**
 * The sums that give the lag-1 autocorrelation of the residuals without keeping them: for each pair of
 * consecutive intervals learned (t−1, t), e_t·e_{t−1} = y_t·y_{t−1} − β·(x_t·y_{t−1} + x_{t−1}·y_t) +
 * βᵀ·(x_t·x_{t−1}ᵀ)·β, so Σ e_t·e_{t−1} follows from three sums and the final coefficients.
 */
export interface LagSums {
  /** Pairs of consecutive intervals learned. */
  pairs: number;
  /** Σ y_t·y_{t−1}. */
  yy: number;
  /** Σ (x_t·y_{t−1} + x_{t−1}·y_t), one per column of X. */
  xy: number[];
  /** Σ x_t·x_{t−1}ᵀ, row by row. */
  xx: number[];
  /** The last interval learned, [date, y, measure…]: paired with the next one when it follows it. */
  last: number[] | null;
}

export interface IpmvpInfo {
  /** The baseline period: only the intervals wholly within [from, to) are learned. Null: unbounded. */
  from: number | null;
  to: number | null;
  /** The names of the variables, in the order they are wired (for the statistics). */
  variables: string[];
}

export interface AlignOptions {
  /** How each series is combined per interval, one per series (default: the mean). */
  aggregates?: readonly Aggregate[];
  /**
   * The series must hold at most one point per interval — they were computed per interval already
   * (TIMESERIES_CONSUMPTION, TIMESERIES_DEGREE_DAYS…) — named here, one per series, for the error.
   */
  onePerInterval?: readonly string[];
}

/** 2025-02-01, or 2025-02-01 14:00: a date for a message, in the zone. */
const dateLabel = (t: number, zone: TimeZoneMode): string => {
  const iso = zone === 'utc' ? new Date(t).toISOString() : new Date(t - new Date(t).getTimezoneOffset() * MINUTE_MS).toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
};

/**
 * The rows the target and the measures share: each series combined per interval (the mean, unless
 * `aggregates` says otherwise), kept where all of them have a value; with `until`, only the intervals
 * over by then.
 */
export function alignRows(
  series: Point[][],
  interval: number | Periods,
  zone: TimeZoneMode,
  until?: number,
  options: AlignOptions = {}
): { date: number; values: number[] }[] {
  const periods = typeof interval === 'number' ? fixedPeriods(interval, zone) : interval;
  const tables = series.map((points, i) => {
    const name = options.onePerInterval?.[i];
    if (name !== undefined) {
      const seen = new Map<number, number>();
      for (const point of points) {
        const start = periods.start(point.date);
        const count = (seen.get(start) ?? 0) + 1;
        if (count > 1) {
          throw new Error(
            `${name} has several points in the interval of ${dateLabel(start, zone)}: give one point per interval — ` +
            'the energy and each variable computed with the same "interval" as the baseline'
          );
        }
        seen.set(start, count);
      }
    }
    return new Map(resample(points, periods, options.aggregates?.[i] ?? 'mean', zone).map((p) => [p.date, p.value]));
  });
  const rows: { date: number; values: number[] }[] = [];
  for (const [date] of tables[0]) {
    if (until !== undefined && periods.next(date) > until) continue;
    const values = tables.map((table) => table.get(date));
    if (values.every((v) => v !== undefined)) rows.push({ date, values: values as number[] });
  }
  return rows.sort((a, b) => a.date - b.date);
}

/** x solving A·x = b (n×n, row by row), by elimination with partial pivoting; undefined when singular. */
export function solveLinear(a: number[], b: number[], n: number): number[] | undefined {
  const m = a.slice();
  const v = b.slice();
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(m[row * n + col]) > Math.abs(m[pivot * n + col])) pivot = row;
    if (Math.abs(m[pivot * n + col]) < 1e-12) return undefined;
    if (pivot !== col) {
      for (let k = 0; k < n; k++) [m[col * n + k], m[pivot * n + k]] = [m[pivot * n + k], m[col * n + k]];
      [v[col], v[pivot]] = [v[pivot], v[col]];
    }
    for (let row = col + 1; row < n; row++) {
      const f = m[row * n + col] / m[col * n + col];
      if (f === 0) continue;
      for (let k = col; k < n; k++) m[row * n + k] -= f * m[col * n + k];
      v[row] -= f * v[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = v[row];
    for (let k = row + 1; k < n; k++) sum -= m[row * n + k] * x[k];
    x[row] = sum / m[row * n + row];
  }
  return x.every(Number.isFinite) ? x : undefined;
}

/** XᵀX with a touch of ridge on the measures' diagonal, scaled to the data: two measures that move together stay solvable. */
function ridged(xtx: number[], size: number): number[] {
  let trace = 0;
  for (let i = 1; i < size; i++) trace += xtx[i * size + i];
  const ridge = 1e-9 * (trace / Math.max(1, size - 1) || 1);
  const a = xtx.slice();
  for (let i = 1; i < size; i++) a[i * size + i] += ridge;
  return a;
}

/**
 * The least-squares fit from the sums — coefficients (intercept first), the residual sum of squares
 * and the normal matrix it was solved with — or undefined while there are not enough samples or the
 * measures cannot be told apart.
 */
export function fitFromSums(
  xtx: number[],
  xty: number[],
  yty: number,
  weight: number,
  size: number
): { beta: number[]; rss: number; normal: number[] } | undefined {
  if (weight < size + 1) return undefined;
  const normal = ridged(xtx, size);
  const beta = solveLinear(normal, xty, size);
  if (!beta) return undefined;
  // Residual sum of squares from the sums: yᵀy − 2βᵀXᵀy + βᵀXᵀXβ.
  let bXy = 0;
  let bXXb = 0;
  for (let i = 0; i < size; i++) {
    bXy += beta[i] * xty[i];
    for (let j = 0; j < size; j++) bXXb += beta[i] * xtx[i * size + j] * beta[j];
  }
  return { beta, rss: Math.max(0, yty - 2 * bXy + bXXb), normal };
}

/** The coefficients and residual spread from the sums, or nulls while they cannot be told. */
function solveRegression(xtx: number[], xty: number[], yty: number, weight: number, size: number): Pick<RegressionModel, 'coefficients' | 'residualStd'> {
  const fit = fitFromSums(xtx, xty, yty, weight, size);
  if (!fit) return { coefficients: null, residualStd: null };
  const dof = Math.max(1, weight - size);
  return { coefficients: fit.beta.map(compact), residualStd: compact(Math.sqrt(fit.rss / dof)) };
}

export interface RegressionOptions {
  timezone: TimeZoneMode;
  interval: string;
  halfLifeDays: number;
  /** How the points of an interval are combined: the target's and the measures' (default mean). */
  aggregate?: Aggregate;
  measuresAggregate?: Aggregate;
  /** Keep the sums of consecutive intervals (LagSums), for the autocorrelation of the residuals. */
  lag?: boolean;
  /** The series must hold one point per interval (see AlignOptions): the target's name, then each measure's. */
  onePerInterval?: readonly string[];
  /** An IPMVP baseline: learn only within its period. */
  ipmvp?: IpmvpInfo;
}

/** The regression after learning the intervals of target and measures not learned yet (see alignRows). */
export function learnRegression(
  previous: RegressionModel | undefined,
  target: Point[],
  features: Point[][],
  options: RegressionOptions,
  until: number
): RegressionModel {
  const periods = periodsOf(options.interval, options.timezone);
  const k = features.length;
  const size = k + 1;
  const aggregate = options.aggregate ?? 'mean';
  const measuresAggregate = options.measuresAggregate ?? 'mean';
  const compatible =
    previous &&
    previous.features === k &&
    previous.interval === options.interval &&
    previous.timezone === options.timezone &&
    (previous.aggregate ?? 'mean') === aggregate &&
    (previous.measuresAggregate ?? 'mean') === measuresAggregate &&
    Boolean(previous.ipmvp) === Boolean(options.ipmvp);
  let xtx = compatible ? previous.xtx.slice() : new Array(size * size).fill(0);
  let xty = compatible ? previous.xty.slice() : new Array(size).fill(0);
  let yty = compatible ? previous.yty : 0;
  let weight = compatible ? previous.weight : 0;
  let lastDate = compatible ? previous.lastDate : null;
  let samples = compatible ? previous.samples : 0;
  const lag: LagSums | undefined = options.lag
    ? compatible && previous.lag
      ? { ...previous.lag, xy: previous.lag.xy.slice(), xx: previous.lag.xx.slice() }
      : { pairs: 0, yy: 0, xy: new Array(size).fill(0), xx: new Array(size * size).fill(0), last: null }
    : undefined;
  const from = options.ipmvp?.from ?? null;
  const to = options.ipmvp?.to ?? null;

  const aggregates = [aggregate, ...features.map(() => measuresAggregate)];
  for (const row of alignRows([target, ...features], periods, options.timezone, until, { aggregates, onePerInterval: options.onePerInterval })) {
    if (lastDate !== null && row.date <= lastDate) continue;
    if (from !== null && row.date < from) continue;
    if (to !== null && periods.next(row.date) > to) continue;
    const kept = lastDate === null ? 1 : decay(row.date - lastDate, options.halfLifeDays);
    if (kept !== 1) {
      xtx = xtx.map((v) => v * kept);
      xty = xty.map((v) => v * kept);
      yty *= kept;
      weight *= kept;
    }
    const [y, ...measures] = row.values;
    const x = [1, ...measures];
    for (let i = 0; i < size; i++) {
      xty[i] += x[i] * y;
      for (let j = 0; j < size; j++) xtx[i * size + j] += x[i] * x[j];
    }
    yty += y * y;
    weight += 1;
    if (lag) {
      const last = lag.last;
      if (last && periods.next(last[0]) === row.date) {
        const yPrev = last[1];
        const xPrev = [1, ...last.slice(2)];
        lag.yy += y * yPrev;
        for (let i = 0; i < size; i++) {
          lag.xy[i] += x[i] * yPrev + xPrev[i] * y;
          for (let j = 0; j < size; j++) lag.xx[i * size + j] += x[i] * xPrev[j];
        }
        lag.pairs++;
      }
      lag.last = [row.date, y, ...measures];
    }
    lastDate = row.date;
    samples++;
  }

  // Solved from the sums as stored, so that a model learned again with nothing new is the same.
  const stored = { weight: compactSum(weight), xtx: xtx.map(compactSum), xty: xty.map(compactSum), yty: compactSum(yty) };
  const learnedNothing = compatible && samples === previous.samples;
  const model: RegressionModel = {
    model: 'regression',
    version: MODEL_VERSION,
    features: k,
    timezone: options.timezone,
    interval: options.interval,
    halfLifeDays: options.halfLifeDays,
    lastDate,
    // An IPMVP baseline keeps its date while it learns nothing — once its period is over, it no longer changes.
    updatedAt: options.ipmvp && learnedNothing ? previous.updatedAt : until,
    samples,
    ...stored,
    ...solveRegression(stored.xtx, stored.xty, stored.yty, stored.weight, size),
  };
  if (aggregate !== 'mean') model.aggregate = aggregate;
  if (measuresAggregate !== 'mean') model.measuresAggregate = measuresAggregate;
  if (lag) {
    model.lag = {
      pairs: lag.pairs,
      yy: compactSum(lag.yy),
      xy: lag.xy.map(compactSum),
      xx: lag.xx.map(compactSum),
      last: lag.last ? lag.last.map(compactSum) : null,
    };
  }
  if (options.ipmvp) model.ipmvp = { from, to, variables: [...options.ipmvp.variables] };
  return model;
}

/** The target the regression expects for these measures — undefined while it has no coefficients. */
export function regressionAt(model: RegressionModel, measures: number[]): number | undefined {
  if (!model.coefficients) return undefined;
  if (measures.length !== model.features) {
    throw new Error(`the model was learned from ${model.features} measure(s), ${measures.length} given`);
  }
  return model.coefficients.reduce((acc, c, i) => acc + c * (i === 0 ? 1 : measures[i - 1]), 0);
}

/** How the series of a regression are combined per interval: the target's, then each measure's. */
export function regressionAggregates(model: RegressionModel): Aggregate[] {
  return [model.aggregate ?? 'mean', ...new Array(model.features).fill(model.measuresAggregate ?? 'mean')];
}

// ─────────────────────────────────────────────────────────────────────────────
//  Savings ledger (IPMVP_TRACK_SAVINGS): the adjusted baseline and the measure, per interval
// ─────────────────────────────────────────────────────────────────────────────

/** What the uncertainty of savings needs from the baseline (ASHRAE Guideline 14, Annex B). */
export interface BaselineSnapshot {
  /** Intervals learned (n) and parameters of the model (p). */
  n: number;
  p: number;
  /** CV(RMSE), as a fraction (not %). */
  cvrmse: number;
  /** Lag-1 autocorrelation of the residuals, 0 to 0.99. */
  rho: number;
}

/** One reporting interval: [start, adjusted baseline, measured]. */
export type LedgerRow = [number, number, number];

export interface SavingsLedger {
  model: 'savings';
  version: number;
  /** The baseline's interval and clock: the rows are its intervals. */
  interval: string;
  timezone: TimeZoneMode;
  /** The reporting period: intervals wholly within [from, to). */
  from: number | null;
  to: number | null;
  /** The baseline's statistics when the rows were last tracked, for the uncertainty. */
  baseline: BaselineSnapshot | null;
  /** By date, one per interval tracked: tracking it again replaces it. */
  rows: LedgerRow[];
  updatedAt: number;
}
