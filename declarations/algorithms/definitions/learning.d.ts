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
export declare const MINUTE_MS = 60000;
export declare const HOUR_MS: number;
export declare const DAY_MS: number;
export declare const WEEK_MS: number;
export type TimeZoneMode = 'local' | 'utc';
/** A model learned by LEARN_BASELINE or LEARN_REGRESSION, as stored. */
export type LearnedModel = BaselineModel | RegressionModel;
/** A duration: "15m", "1h", "30s", "1d", "1w", "500ms" — or a number, of minutes. */
export declare function parseDuration(value: unknown, label: string): number;
/** A parameter read as a number, or the fallback when it is left empty. */
export declare function numberParam(value: unknown, label: string, fallback: number): number;
/** A choice parameter, case ignored; the fallback when left empty. */
export declare function choiceParam<T extends string>(value: unknown, label: string, choices: readonly T[], fallback: T): T;
/**
 * A timeseries as the blocks receive it ({ date, value }[]), checked, sorted by date, a boolean
 * read as 1 / 0. A point whose value is not a number is left out.
 */
export declare function toPoints(input: unknown, label: string): Point[];
/** Whether a value is a timeseries ({ date, value }[]), rather than one value. */
export declare function isSeries(value: unknown): boolean;
/** A number, or a numeric text (an attribute). */
export declare function toValue(value: unknown, label: string): number;
/**
 * The start of the bucket holding `t`, for buckets of `intervalMs`:
 * - an interval that divides a day ("15m", "1h", "6h") starts at midnight, in the zone;
 * - whole days ("1d", "7d") start at midnight — whole weeks on a Monday;
 * - any other interval is counted from 1970-01-01 UTC.
 */
export declare function bucketStartOf(intervalMs: number, zone: TimeZoneMode): (t: number) => number;
export type Aggregate = 'mean' | 'min' | 'max' | 'sum' | 'first' | 'last' | 'count';
export declare const AGGREGATES: readonly Aggregate[];
export type Fill = 'none' | 'previous' | 'zero';
export declare const FILLS: readonly Fill[];
/** Buckets a resample may fill at most: past this the interval is surely too small for the window. */
export declare const MAX_BUCKETS = 100000;
/** The points grouped into regular buckets, one point per bucket (dated at its start). */
export declare function resample(points: Point[], intervalMs: number, aggregate?: Aggregate, zone?: TimeZoneMode, fill?: Fill): Point[];
export type FitMethod = 'least-squares' | 'theil-sen';
export declare const FIT_METHODS: readonly FitMethod[];
/** A line through a series: value = intercept + slope × (t − t0), slope per ms. */
export interface LineFit {
    slope: number;
    intercept: number;
    t0: number;
    /** Share of the variance the line explains, 0 to 1 (0 for a line that explains none of it). */
    r2: number;
    n: number;
}
export declare const valueOnLine: (fit: LineFit, t: number) => number;
/** The line through the points, or undefined with fewer than 2 points or no time between them. */
export declare function fitLine(points: Point[], method?: FitMethod): LineFit | undefined;
/** Center and spread of a sample: median and MAD × 1.4826 (robust), else mean and standard deviation. */
export declare function centerAndSpread(values: number[], robust: boolean): {
    center: number;
    spread: number;
};
/** (value − center) / spread, the spread no smaller than minStd (when given). */
export declare function zScore(value: number, center: number, spread: number, minStd?: number): number;
export type Reduce = 'mean' | 'last' | 'maxAbs';
export declare const REDUCES: readonly Reduce[];
/** One score out of several, in time order: their mean, the last one, or the farthest from 0. */
export declare function reduceScores(scores: number[], reduce: Reduce): number;
export declare const MODEL_VERSION = 1;
/** The factor a weight learned `elapsedMs` ago keeps, for a half-life in days (0: it keeps it all). */
export declare function decay(elapsedMs: number, halfLifeDays: number): number;
/**
 * A model as a block receives it: the object a block gave, or its JSON (an attribute read with
 * GET_ATTRIBUTE). Nothing (null, blank) is no model yet: learning starts from scratch.
 */
export declare function readModel(input: unknown, label: string): LearnedModel | undefined;
export type Seasonality = 'none' | 'hourOfDay' | 'hourOfWeek';
export declare const SEASONALITIES: readonly Seasonality[];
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
/** The bucket of a time: its hour of the day, or of the week from Monday 00:00, in the zone. */
export declare function seasonBucket(seasonality: Seasonality, zone: TimeZoneMode, t: number): number;
/** Learning only counts a bucket as known — and stops clamping — from this many samples. */
export declare const BASELINE_WARM_SAMPLES = 10;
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
export declare function learnBaseline(previous: BaselineModel | undefined, points: Point[], options: BaselineOptions, until: number): BaselineModel;
/** What the baseline expects at a time — undefined while its bucket has fewer than `minSamples`. */
export declare function baselineAt(model: BaselineModel, t: number, minSamples?: number): {
    mean: number;
    std: number;
    weight: number;
} | undefined;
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
export declare function alignRows(series: Point[][], intervalMs: number, zone: TimeZoneMode, until?: number): {
    date: number;
    values: number[];
}[];
/** x solving A·x = b (n×n, row by row), by elimination with partial pivoting; undefined when singular. */
export declare function solveLinear(a: number[], b: number[], n: number): number[] | undefined;
export interface RegressionOptions {
    timezone: TimeZoneMode;
    interval: string;
    halfLifeDays: number;
}
/** The regression after learning the intervals of target and measures not learned yet (see alignRows). */
export declare function learnRegression(previous: RegressionModel | undefined, target: Point[], features: Point[][], options: RegressionOptions, until: number): RegressionModel;
/** The target the regression expects for these measures — undefined while it has no coefficients. */
export declare function regressionAt(model: RegressionModel, measures: number[]): number | undefined;
