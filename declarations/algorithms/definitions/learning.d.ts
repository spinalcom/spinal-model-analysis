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
/**
 * A model learned by LEARN_BASELINE, LEARN_REGRESSION or IPMVP_LEARN_BASELINE (a regression), or the
 * savings ledger of IPMVP_TRACK_SAVINGS, as stored.
 */
export type LearnedModel = BaselineModel | RegressionModel | SavingsLedger;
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
/** Whether an interval is given in calendar months ("month", "3mo"…). */
export declare const isMonthInterval: (value: unknown) => boolean;
/** Intervals of a fixed duration, in the zone (see bucketStartOf). */
export declare function fixedPeriods(intervalMs: number, zone: TimeZoneMode): Periods;
/** Calendar months, `count` at a time, counted from January; their first day at midnight, in the zone. */
export declare function monthPeriods(count: number, zone: TimeZoneMode): Periods;
/** The intervals an "interval" parameter names: a duration ("15m", "1h", "1d", "1w") or months ("month", "3mo"). */
export declare function periodsOf(interval: unknown, zone: TimeZoneMode, label?: string): Periods;
export type Aggregate = 'mean' | 'min' | 'max' | 'sum' | 'first' | 'last' | 'count';
export declare const AGGREGATES: readonly Aggregate[];
export type Fill = 'none' | 'previous' | 'zero';
export declare const FILLS: readonly Fill[];
/** Buckets a resample may fill at most: past this the interval is surely too small for the window. */
export declare const MAX_BUCKETS = 100000;
/** The points grouped into regular buckets, one point per bucket (dated at its start). */
export declare function resample(points: Point[], interval: number | Periods, aggregate?: Aggregate, zone?: TimeZoneMode, fill?: Fill): Point[];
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
/**
 * The rows the target and the measures share: each series combined per interval (the mean, unless
 * `aggregates` says otherwise), kept where all of them have a value; with `until`, only the intervals
 * over by then.
 */
export declare function alignRows(series: Point[][], interval: number | Periods, zone: TimeZoneMode, until?: number, options?: AlignOptions): {
    date: number;
    values: number[];
}[];
/** x solving A·x = b (n×n, row by row), by elimination with partial pivoting; undefined when singular. */
export declare function solveLinear(a: number[], b: number[], n: number): number[] | undefined;
/**
 * The least-squares fit from the sums — coefficients (intercept first), the residual sum of squares
 * and the normal matrix it was solved with — or undefined while there are not enough samples or the
 * measures cannot be told apart.
 */
export declare function fitFromSums(xtx: number[], xty: number[], yty: number, weight: number, size: number): {
    beta: number[];
    rss: number;
    normal: number[];
} | undefined;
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
export declare function learnRegression(previous: RegressionModel | undefined, target: Point[], features: Point[][], options: RegressionOptions, until: number): RegressionModel;
/** The target the regression expects for these measures — undefined while it has no coefficients. */
export declare function regressionAt(model: RegressionModel, measures: number[]): number | undefined;
/** How the series of a regression are combined per interval: the target's, then each measure's. */
export declare function regressionAggregates(model: RegressionModel): Aggregate[];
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
