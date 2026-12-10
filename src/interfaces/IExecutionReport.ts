/* eslint-disable @typescript-eslint/no-explicit-any */
import type { IReportSettings } from './IAnalysisConfigJSON';

/**
 * The report of one execution of an analysis, kept to be read later (AnalysisReportService).
 */

/**
 * success: every block ran. partial: some blocks failed or were skipped. error: a work node, or the
 * whole run, failed. skipped: the run did not happen — a run of the same analysis was still in
 * progress (its `error` says why); `keepFailed` does not count it.
 */
export type ExecutionReportStatus = 'success' | 'partial' | 'error' | 'skipped';

/** Who ran the analysis. */
export interface ExecutionReportSource {
    /** The analysis organ (on one of its triggers), the API (the builder's « Simuler »), or another caller. */
    kind: 'organ' | 'api' | 'other';
    /** The organ's name (ORGAN_NAME), or a label of the caller. */
    name?: string;
}

/** What had to be left out of a report so it stays small (see ExecutionReport). */
export type ExecutionReportTrim =
    /** Work nodes beyond the first ones: those with a failure are kept first. */
    | 'workNodes'
    /** Long texts, long arrays, deep objects: shortened. */
    | 'values'
    /** The detail of the FOREACH / FILTER / IF runs. */
    | 'traces'
    /** The outputs and registers of the work nodes. */
    | 'outputs'
    /** Failures beyond the first ones of each work node. */
    | 'failures'
    /** The whole result: only the summary is left. */
    | 'result';

/** What a list of reports shows of each: small, read without loading the reports themselves. */
export interface ExecutionReportSummary {
    id: string;
    /** The analysis node's id. */
    analysisId: string;
    analysisName: string;
    startedAt: number;
    finishedAt: number;
    durationMs: number;
    /** The time the analysis ran as (its referenceTime): a CRON run's scheduled time. */
    referenceTime: number;
    source: ExecutionReportSource;
    /** The trigger that fired the run, when one did. */
    trigger?: { id?: string; type?: string };
    /** A run on one work node (a COV trigger): its name. */
    workNode?: string;
    /** The analysis's revision (its lastUpdate) when it ran: another one means an older version of it. */
    revision: number;
    /** The analysis module's version that ran it. */
    moduleVersion: string;
    status: ExecutionReportStatus;
    counts: {
        workNodes: number;
        /** Work nodes whose run failed as a whole. */
        failedWorkNodes: number;
        /** Blocks in error (each run of a block inside a loop counts). */
        blockErrors: number;
        /** Blocks skipped because a block they depend on failed. */
        skippedBlocks: number;
    };
    /**
     * The run failed before running any work node (anchor, work node resolver): why. A skipped run:
     * "skipped: " and why it did not run.
     */
    error?: string;
    /** What was left out of the report to keep it small. */
    trimmed?: ExecutionReportTrim[];
}

/** A report in full. */
export interface ExecutionReport extends ExecutionReportSummary {
    /**
     * The result, as « Simuler » returns it (serializeExecutionResult), made smaller to fit. An
     * array shortened to its first elements is stored as `{ "_truncatedArray": { "length", "items" } }`.
     */
    result?: any;
    /** Work nodes left out of `result` (those with a failure are kept first). */
    omittedWorkNodes?: number;
}

/** The reports an analysis keeps, newest first. */
export interface ExecutionReportListing {
    /** The analysis node's id. */
    analysisId: string;
    /** Its current revision: a report with another one ran an older version of the analysis. */
    revision: number;
    settings: Required<IReportSettings>;
    reports: Array<ExecutionReportSummary & { outdated: boolean }>;
}
