import { AnalysisRunStats, RunDurations } from './runStats';
/**
 * The run health of one analysis, worked out from what it keeps: its triggers, its run statistics
 * (runStats), since when it is as it is, whether a run is in progress, and which organs run it.
 * A pure function of those and of the time — AnalysisHealthService reads them from the graph.
 *
 * What it tells, the most serious first:
 * - stuck            a run in progress since far longer than its runs take (or its process died);
 * - organ-down       every organ that runs it stopped giving signs of life;
 * - unassigned       the organs run only what they are assigned, and none is assigned this one;
 * - failing          its last run is in error;
 * - late             a run was due (its interval, its CRON time) and did not happen;
 * - no-trigger       it is Active but nothing triggers it;
 * - no-work-node     its last run found no work node to run on;
 * - stopped-writing  its runs wrote at each run, and no longer write anything;
 * - partial          its last run had blocks in error or skipped;
 * - overlapping      its triggers are skipped again and again: its runs outlast its interval;
 * - never-ran        no run of it was ever counted.
 */
export type HealthProblemCode = 'unreadable' | 'stuck' | 'organ-down' | 'unassigned' | 'failing' | 'late' | 'no-trigger' | 'no-work-node' | 'stopped-writing' | 'partial' | 'overlapping' | 'never-ran';
export type HealthSeverity = 'error' | 'warning' | 'info';
export interface HealthProblem {
    code: HealthProblemCode;
    severity: HealthSeverity;
    /** In English, for logs and API readers; a client words its own from `code` and `data`. */
    message: string;
    /** The figures behind it: times in epoch ms, durations in ms, counts. */
    data?: Record<string, number | string | string[] | undefined>;
}
/** The thresholds of the diagnosis. */
export declare const HEALTH_THRESHOLDS: {
    /** An interval trigger is late after this many of its periods without a run… */
    lateIntervals: number;
    /** … plus a grace for the organ's sync and a run that takes time: this long (ms) at least… */
    lateGraceMs: number;
    /** … or this many times what its runs usually take (their 95th percentile). */
    lateDurations: number;
    /** A run in progress is taken for stuck after this many times its longest recent run… */
    stuckDurations: number;
    /** … and never before this long (ms). */
    stuckMinMs: number;
    /** "No longer writes": this many runs in a row wrote nothing… */
    emptyRuns: number;
    /** … after at least this many runs in a row that wrote. */
    writingRunsBefore: number;
    /** "Overlapping": at least this many triggers skipped… */
    overlapSkips: number;
    /** … over this many last runs. */
    overlapRuns: number;
};
/** A trigger, as far as the health is concerned. */
export interface HealthTrigger {
    id?: string;
    type: string;
    intervalTimeMs?: number;
    cronExpression?: string;
    blockRef?: string;
}
/** When the analysis is expected to run, from its time triggers. */
export interface HealthSchedule {
    /** The time trigger it is expected by — the most frequent one — and how often it fires (ms). */
    trigger?: HealthTrigger & {
        everyMs: number;
    };
    /** That trigger is a CRON: the last time it was due, and the next one. */
    lastDueAt?: number;
    nextDueAt?: number;
    /** It has a COV trigger: it also runs when a value changes. */
    cov: boolean;
    /** Triggers whose schedule could not be read (a CRON expression cron-parser refuses). */
    unreadable?: string[];
}
/** The schedule of an analysis at `now`. */
export declare function scheduleOf(triggers: HealthTrigger[], now: number): HealthSchedule;
export interface HealthInput {
    now: number;
    active: boolean;
    triggers: HealthTrigger[];
    stats?: AnalysisRunStats;
    /** When the run in progress started; absent or 0 when none is. */
    runningSince?: number;
    /**
     * Since when the analysis is as it is: the later of its last update and of its last change of
     * status (0 when neither was ever stamped). Nothing was due before.
     */
    since: number;
    /** When its newest report ended — a run counted by a module that kept no statistics yet. */
    latestReportAt?: number;
    /**
     * The organs, as their records tell, when they could be read: `running` are those that run
     * this analysis. Absent: nothing is known of the organs.
     */
    organs?: {
        known: number;
        running: Array<{
            name: string;
            alive?: boolean;
            lastSeenAt?: number;
        }>;
    };
}
export type HealthState = 'ok' | 'inactive' | HealthProblemCode;
export interface HealthDiagnosis {
    /** The most serious problem's code, else ok — or inactive for an analysis that is not Active. */
    state: HealthState;
    severity: HealthSeverity | 'ok' | 'inactive';
    /** The most serious first. */
    problems: HealthProblem[];
    schedule: HealthSchedule;
    durations?: RunDurations;
}
/** The health of one analysis (see the file's header). An Inactive analysis has no problem: it is not meant to run. */
export declare function diagnoseRunHealth(input: HealthInput): HealthDiagnosis;
