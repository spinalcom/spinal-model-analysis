import type { ExecutionReportSummary } from '../interfaces/IExecutionReport';
/**
 * The run statistics an analysis keeps beside its execution reports (AnalysisReportService): one
 * small record, updated at every run — by the organ on its triggers, or through the API — whether
 * the report of that run is kept or not. The reports are the last few runs in detail; this is
 * what stays true over months: when the analysis last ran, last succeeded, last failed and why,
 * last wrote something, how long its runs take. The run health (AnalysisHealthService) reads it.
 *
 * Pure functions: the record in, the record out. Stored as one JSON text, overwritten in place.
 */
/** Runs kept in `recent`: enough for durations and a trend, small enough to rewrite at every run. */
export declare const RUN_STATS_RECENT = 60;
/** Characters kept of the last failure's message. */
export declare const RUN_STATS_ERROR_CHARS = 400;
/** One run, as the statistics keep it. */
export interface RunSample {
    /** When the run ended (epoch ms). */
    at: number;
    durationMs: number;
    status: 'success' | 'partial' | 'error';
    /** Work nodes the run was on. */
    workNodes: number;
    /** Times a block that writes ran to its end (RunEffects, all kinds together). */
    writes: number;
    source: 'organ' | 'api' | 'other';
    /** A run on one work node (a COV trigger). */
    single?: boolean;
    /** Triggers skipped since the run before — a run of the analysis was still in progress. */
    skips?: number;
}
export interface AnalysisRunStats {
    version: 1;
    /** When counting started: the start of the first run counted. */
    since: number;
    /** Runs counted since then, by status; `runs` leaves the skipped ones out. */
    totals: {
        runs: number;
        success: number;
        partial: number;
        error: number;
        skipped: number;
    };
    /** The newest run that happened (a skipped one did not). */
    lastRun?: RunSample;
    /** The newest run where every block ran. */
    lastSuccessAt?: number;
    /** The newest run in error or partial, and its first failure in words. */
    lastFailure?: {
        at: number;
        status: 'error' | 'partial';
        error?: string;
    };
    lastSkippedAt?: number;
    /** The newest run that wrote something. */
    lastWriteAt?: number;
    streaks: {
        /** Runs in error in a row, up to the newest. */
        failed: number;
        /** Runs in a row, up to the newest, that wrote nothing (runs in error apart). */
        empty: number;
        /** Runs in a row that wrote, just before those. */
        writingBefore: number;
    };
    /** Triggers skipped since the newest run. */
    pendingSkips: number;
    /** The last runs, oldest first — at most RUN_STATS_RECENT. */
    recent: RunSample[];
}
export declare function emptyRunStats(since: number): AnalysisRunStats;
/**
 * The statistics with one more run: the report's summary is all it reads. A skipped run only
 * counts as such — it is no run. Returns a new record.
 */
export declare function addRunToStats(previous: AnalysisRunStats | undefined, report: ExecutionReportSummary): AnalysisRunStats;
/** The statistics as the text kept in the graph: the runs as short arrays. */
export declare function encodeRunStats(stats: AnalysisRunStats): string;
/** The statistics from the text kept in the graph; undefined when there is none, or it cannot be read. */
export declare function decodeRunStats(text: unknown): AnalysisRunStats | undefined;
export interface RunDurations {
    /** Runs the figures are over (the recent ones). */
    count: number;
    lastMs: number;
    averageMs: number;
    /** 95 % of the runs took at most this. */
    p95Ms: number;
    maxMs: number;
}
/** How long the recent runs took; undefined when there is none. */
export declare function runDurations(stats: AnalysisRunStats | undefined): RunDurations | undefined;
