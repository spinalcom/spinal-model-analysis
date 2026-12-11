import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { ExecutionMetadata } from '../algorithms/definitions/core';
import { IReportSettings } from '../interfaces/IAnalysisConfigJSON';
import { ExecutionReport, ExecutionReportListing, ExecutionReportSource, ExecutionReportSummary } from '../interfaces/IExecutionReport';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import type { AnalysisExecutionResult } from './AnalysisExecutionService';
import { AnalysisRunStats } from './runStats';
/**
 * Execution reports, kept to be read later: what each run of an analysis did — by the organ on
 * its triggers, or through the API (« Simuler ») — whether it ran or failed.
 *
 * An analysis keeps its last `keep` runs and its last `keepFailed` runs in error or partial
 * (IAnalysisConfigJSON.reports, 5 and 5 by default), so an error stays readable after newer
 * runs. They live in the graph, under the analysis node (relation
 * ANALYSIS_NODE_TO_REPORTS_RELATION, not in its context), so the organ and the api-server both
 * read and write them; an update of the analysis keeps them, its deletion drops them.
 *
 * Storage, built for a process that runs for months and a hub that keeps every model it is sent:
 * - a fixed set of slots (at most keep + keepFailed), each overwritten when its report goes —
 *   never a new model per run (the connector keeps every model it loads, the hub every model it
 *   receives);
 * - in each slot, a small summary (what a list shows) and the report behind a pointer, loaded
 *   only when that report is read;
 * - a report is made small before it is stored (REPORT_LIMITS): the failing work nodes first,
 *   long arrays and texts shortened, and parts left out if still too big;
 * - the triggers skipped in a row (a run was still in progress) are one report that counts them,
 *   so a trigger faster than its run does not push the real runs out of the reports kept.
 *
 * Beside the slots, the same model keeps the analysis's run statistics (runStats: one small text,
 * overwritten at every run, whatever the reports kept) and the time its run in progress started,
 * for the run health (AnalysisHealthService).
 */
/** How small a report is made before it is stored. */
export declare const REPORT_LIMITS: {
    /** A report's size, in JSON characters, beyond which parts of it are left out. */
    maxChars: number;
    /** Work nodes kept in a report: those with a failure first. */
    maxWorkNodes: number;
    /** Elements kept of an array in an output. */
    maxArrayItems: number;
    /** Characters kept of a text in an output, or of an error. */
    maxStringChars: number;
    /** Depth of nested objects kept in an output. */
    maxDepth: number;
    /** Failures kept per work node, when the report is still too big without its outputs. */
    maxFailuresPerWorkNode: number;
};
/** Runs of a FOREACH / FILTER kept in a detailed report of the organ (IReportSettings.detailed). */
export declare const DETAILED_REPORT_MAX_RUNS = 20;
/** What a report is built from: a run, its result or the error that stopped it. */
export interface ExecutionReportInput {
    source: ExecutionReportSource;
    startedAt: number;
    finishedAt?: number;
    /** The run's metadata: its referenceTime and trigger. */
    execution?: Pick<Partial<ExecutionMetadata>, 'referenceTime' | 'trigger'>;
    /** A run on one work node (a COV trigger). */
    workNode?: SpinalNode<any> | string;
    result?: AnalysisExecutionResult;
    error?: unknown;
    /** The run did not happen: why (e.g. RUN_IN_PROGRESS_REASON). Its status is `skipped`. */
    skipped?: string;
}
/** The run statistics of an analysis, and whether a run of it is in progress. */
export interface AnalysisRunState {
    /** Undefined when no run was counted yet. */
    stats?: AnalysisRunStats;
    /**
     * When the run in progress started (epoch ms), as the process running it wrote it; absent
     * when none is. A process that died in the middle of a run leaves it set.
     */
    runningSince?: number;
}
export default class AnalysisReportService {
    private readonly nodeManager;
    constructor(nodeManager: AnalyticNodeManagerService);
    /**
     * Builds the report of a run and keeps it, per the analysis's settings. Never throws: a
     * report that cannot be saved must not fail the run — it is logged. Returns the report when
     * it was kept.
     */
    record(analysisNode: SpinalNode<any>, input: ExecutionReportInput, settings?: Required<IReportSettings>): Promise<ExecutionReport | undefined>;
    /** The report of a run: its summary, and (unless `withResult` is false) its result made small enough to keep. */
    buildReport(analysisNode: SpinalNode<any>, input: ExecutionReportInput, withResult?: boolean): ExecutionReport;
    /**
     * Keeps a report: in the slot of a report that is no longer kept, or a new slot. Kept are
     * the last `keep` reports and the last `keepFailed` in error or partial; a report outside both is
     * not saved (returns false).
     */
    saveReport(analysisNode: SpinalNode<any>, report: ExecutionReport, settings?: Required<IReportSettings>): Promise<boolean>;
    /**
     * Keeps a report in the element's slots, per the settings: returns the report as kept, or
     * undefined when it is not. A skipped run that follows another one skipped for the same
     * reason is added to that one's report (skippedCount) instead of taking a slot of its own.
     */
    private keepReport;
    /** The analysis's run statistics, and since when a run of it is in progress. Creates nothing. */
    getRunState(analysisNode: SpinalNode<any>): Promise<AnalysisRunState>;
    /** Forgets the analysis's run statistics: counting starts again at its next run. Returns whether there were any. */
    resetRunStats(analysisNode: SpinalNode<any>): Promise<boolean>;
    /**
     * Notes that a run of the analysis starts (`since`, epoch ms) or that none is in progress any
     * more (0), for the run health to tell a run in progress — or one that never ended. Never
     * throws: like a report, it must not fail the run.
     */
    markRunning(analysisNode: SpinalNode<any>, since: number): Promise<void>;
    /** Empties the analysis's reports (the slots stay, to be reused). Returns how many there were. */
    clearReports(analysisNode: SpinalNode<any>): Promise<number>;
    /** The reports the analysis keeps, newest first — their summaries; no report is loaded. */
    listReports(analysisNode: SpinalNode<any>): Promise<ExecutionReportListing>;
    /** The newest report's summary, or undefined when the analysis has none. */
    getLatestSummary(analysisNode: SpinalNode<any>): Promise<(ExecutionReportSummary & {
        outdated: boolean;
    }) | undefined>;
    /** A report in full, or undefined when the analysis does not keep it (any more). */
    getReport(analysisNode: SpinalNode<any>, reportId: string): Promise<(ExecutionReport & {
        outdated: boolean;
    }) | undefined>;
    /** The model holding the analysis's report slots — made with its node when `create`. */
    private getReportsElement;
    /**
     * Puts the result in the report, made small enough to keep: the failing work nodes first,
     * values shortened, then — while still too big — the traces, the outputs, the extra failures,
     * and at last the whole result left out.
     */
    private attachResult;
}
