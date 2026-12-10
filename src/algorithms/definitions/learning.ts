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

/** A model learned by LEARN_BASELINE or LEARN_REGRESSION, as stored. */
export type LearnedModel = BaselineModel | RegressionModel;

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

export type Aggregate = 'mean' | 'min' | 'max' | 'sum' | 'first' | 'last' | 'count';
export const AGGREGATES: readonly Aggregate[] = ['mean', 'min', 'max', 'sum', 'first', 'last', 'count'];
export type Fill = 'none' | 'previous' | 'zero';
export const FILLS: readonly Fill[] = ['none', 'previous', 'zero'];

/** Buckets a resample may fill at most: past this the interval is surely too small for the window. */
export const MAX_BUCKETS = 100_000;

/** The points grouped into regular buckets, one point per bucket (dated at its start). */
export function resample(
  points: Point[],
  intervalMs: number,
  aggregate: Aggregate = 'mean',
  zone: TimeZoneMode = 'local',
  fill: Fill = 'none'
): Point[] {
  if (points.length === 0) return [];
  const bucketOf = bucketStartOf(intervalMs, zone);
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
    let next = bucketOf(start + intervalMs);
    if (next <= start) next = bucketOf(start + intervalMs + HOUR_MS); // a day made longer by a clock change
    start = next;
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
  if (!model || typeof model !== 'object' || (kind !== 'baseline' && kind !== 'regression')) {
    throw new Error(`${label}: expected a model learned by LEARN_BASELINE or LEARN_REGRESSION, got ${JSON.stringify(input).slice(0, 80)}`);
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
  /** The target and the measures are averaged per interval and paired by interval. */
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
}

/**
 * The rows the target and the measures share: each series averaged per interval, kept where all
 * of them have a value; with `until`, only the intervals over by then.
 */
export function alignRows(series: Point[][], intervalMs: number, zone: TimeZoneMode, until?: number): { date: number; values: number[] }[] {
  const tables = series.map((points) => new Map(resample(points, intervalMs, 'mean', zone).map((p) => [p.date, p.value])));
  const rows: { date: number; values: number[] }[] = [];
  for (const [date] of tables[0]) {
    if (until !== undefined && date + intervalMs > until) continue;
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

/** The coefficients and residual spread from the sums, or nulls while they cannot be told. */
function solveRegression(xtx: number[], xty: number[], yty: number, weight: number, size: number): Pick<RegressionModel, 'coefficients' | 'residualStd'> {
  if (weight < size + 1) return { coefficients: null, residualStd: null };
  // A touch of ridge, scaled to the data, keeps two measures that move together solvable.
  let trace = 0;
  for (let i = 1; i < size; i++) trace += xtx[i * size + i];
  const ridge = 1e-9 * (trace / Math.max(1, size - 1) || 1);
  const a = xtx.slice();
  for (let i = 1; i < size; i++) a[i * size + i] += ridge;
  const beta = solveLinear(a, xty, size);
  if (!beta) return { coefficients: null, residualStd: null };
  // Residual sum of squares from the sums: yᵀy − 2βᵀXᵀy + βᵀXᵀXβ.
  let bXy = 0;
  let bXXb = 0;
  for (let i = 0; i < size; i++) {
    bXy += beta[i] * xty[i];
    for (let j = 0; j < size; j++) bXXb += beta[i] * xtx[i * size + j] * beta[j];
  }
  const rss = Math.max(0, yty - 2 * bXy + bXXb);
  const dof = Math.max(1, weight - size);
  return { coefficients: beta.map(compact), residualStd: compact(Math.sqrt(rss / dof)) };
}

export interface RegressionOptions {
  timezone: TimeZoneMode;
  interval: string;
  halfLifeDays: number;
}

/** The regression after learning the intervals of target and measures not learned yet (see alignRows). */
export function learnRegression(
  previous: RegressionModel | undefined,
  target: Point[],
  features: Point[][],
  options: RegressionOptions,
  until: number
): RegressionModel {
  const intervalMs = parseDuration(options.interval, 'interval');
  const k = features.length;
  const size = k + 1;
  const compatible =
    previous && previous.features === k && previous.interval === options.interval && previous.timezone === options.timezone;
  let xtx = compatible ? previous.xtx.slice() : new Array(size * size).fill(0);
  let xty = compatible ? previous.xty.slice() : new Array(size).fill(0);
  let yty = compatible ? previous.yty : 0;
  let weight = compatible ? previous.weight : 0;
  let lastDate = compatible ? previous.lastDate : null;
  let samples = compatible ? previous.samples : 0;

  for (const row of alignRows([target, ...features], intervalMs, options.timezone, until)) {
    if (lastDate !== null && row.date <= lastDate) continue;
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
    lastDate = row.date;
    samples++;
  }

  // Solved from the sums as stored, so that a model learned again with nothing new is the same.
  const stored = { weight: compactSum(weight), xtx: xtx.map(compactSum), xty: xty.map(compactSum), yty: compactSum(yty) };
  return {
    model: 'regression',
    version: MODEL_VERSION,
    features: k,
    timezone: options.timezone,
    interval: options.interval,
    halfLifeDays: options.halfLifeDays,
    lastDate,
    updatedAt: until,
    samples,
    ...stored,
    ...solveRegression(stored.xtx, stored.xty, stored.yty, stored.weight, size),
  };
}

/** The target the regression expects for these measures — undefined while it has no coefficients. */
export function regressionAt(model: RegressionModel, measures: number[]): number | undefined {
  if (!model.coefficients) return undefined;
  if (measures.length !== model.features) {
    throw new Error(`the model was learned from ${model.features} measure(s), ${measures.length} given`);
  }
  return model.coefficients.reduce((acc, c, i) => acc + c * (i === 0 ? 1 : measures[i - 1]), 0);
}
