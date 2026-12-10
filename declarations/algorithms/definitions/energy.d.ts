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
import { BaselineSnapshot, LedgerRow, Periods, Point, RegressionModel, SavingsLedger, TimeZoneMode } from './learning';
export declare const SAVINGS_VERSION = 1;
/**
 * A date parameter: "2025-01-01" (midnight, in the zone), "01/01/2025" (day first), an ISO date and time,
 * or epoch ms.
 */
export declare function parseDate(value: unknown, label: string, zone: TimeZoneMode): number;
export type MeterSource = 'index' | 'power';
export declare const METER_SOURCES: readonly MeterSource[];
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
export declare function consumptionPerInterval(points: Point[], periods: Periods, options: ConsumptionOptions): Point[];
export type DegreeDayKind = 'heating' | 'cooling';
export declare const DEGREE_DAY_KINDS: readonly DegreeDayKind[];
export type DegreeDayMethod = 'mean' | 'minmax' | 'hourly';
export declare const DEGREE_DAY_METHODS: readonly DegreeDayMethod[];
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
export declare function degreeDaysPerInterval(points: Point[], periods: Periods, options: DegreeDayOptions): Point[];
/** Weekdays (1 Monday … 7 Sunday) from "mon-fri", "lun,mar,mer", "1-5"… */
export declare function parseWeekdays(value: unknown, label: string): Set<number>;
/** Easter Sunday of a year (Gregorian calendar), as [month (1–12), day]. */
export declare function easterSunday(year: number): [number, number];
export type PublicHolidays = 'none' | 'france' | 'france-alsace-moselle';
export declare const PUBLIC_HOLIDAYS: readonly PublicHolidays[];
/** The public holidays of a year, as "YYYY-MM-DD". */
export declare function publicHolidays(year: number, which: PublicHolidays): string[];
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
export declare function dayTypes(points: Point[], options: DayTypeOptions): Point[];
/** Dates from a "holidays" parameter: "2025-12-24, 2025-12-31" or "24/12/2025; 31/12/2025", one per item. */
export declare function parseHolidays(value: unknown, label: string, zone: TimeZoneMode): Set<string>;
/** P(|T| ≤ t) for Student's t with `dof` degrees of freedom. */
export declare function studentTwoSided(t: number, dof: number): number;
/** t such that P(|T| ≤ t) = confidence: e.g. 1.812 for 90 % with 10 degrees of freedom. */
export declare function studentT(confidence: number, dof: number): number;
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
    thresholds: {
        maxCvrmse: number;
        maxNmbe: number;
        minR2: number;
        minTStat: number;
    };
    checks: {
        cvrmse: boolean;
        nmbe: boolean;
        r2: boolean;
        tStats: boolean;
    };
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
export declare function defaultThresholds(periods: Periods): Required<StatisticsThresholds>;
/** The variables' names, as stored, or "variable 1"… */
export declare const variableNames: (model: RegressionModel) => string[];
/** The statistics of a regression learned from sums, at the run's time. */
export declare function baselineStatistics(model: RegressionModel, referenceTime: number, thresholds?: StatisticsThresholds): BaselineStatistics;
/** A model as IPMVP_TRACK_SAVINGS and IPMVP_ADJUSTED_BASELINE need it: an IPMVP baseline. */
export declare function asIpmvpBaseline(model: unknown, label: string): RegressionModel;
/**
 * The adjusted baseline of each interval the energy and the variables share, over by `until` (when
 * given): what the baseline expects for that interval's variables (+ `adjustment`), next to the energy measured.
 */
export declare function adjustedRows(model: RegressionModel, energy: Point[], variables: Point[][], until: number | undefined, adjustment: number): {
    date: number;
    adjusted: number | undefined;
    measured: number;
}[];
export interface TrackOptions {
    /** The reporting period: intervals wholly within [from, to). from: the end of the baseline period when null. */
    from: number | null;
    to: number | null;
    /** Non-routine adjustment: energy added to the adjusted baseline of each interval (may be negative). */
    adjustment: number;
}
/**
 * The ledger after tracking the reporting intervals over by `until`: for each, the adjusted baseline
 * and the energy measured, replacing what was tracked for it before — so tracking a window again
 * changes nothing, and night after night gives the ledger tracked at once.
 */
export declare function trackSavings(previous: SavingsLedger | undefined, model: RegressionModel, energy: Point[], variables: Point[][], options: TrackOptions, until: number): SavingsLedger;
export type LedgerRange = 'all' | 'last' | 'currentMonth' | 'previousMonth' | 'currentYear' | 'previousYear';
export declare const LEDGER_RANGES: readonly LedgerRange[];
/** The rows of the ledger in a range, relative to the run's time, in the ledger's clock; then within [from, to) when given. */
export declare function ledgerRows(ledger: SavingsLedger, range: LedgerRange, referenceTime: number, from?: number, to?: number): LedgerRow[];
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
export declare function savingsSummary(rows: LedgerRow[], baseline: BaselineSnapshot | null, confidence: number): SavingsSummary;
