import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { AlgorithmRegistry, DryRunExecution, DryRunWrite, ExecutionMetadata, RunEffects } from '../algorithms/definitions/core';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import { BlockFailure, SubWorkflowTrace, BlockNoteRecord } from './WorkflowExecutionService';
import AnalysisReportService from './AnalysisReportService';
import { ExecutionReportSource } from '../interfaces/IExecutionReport';
/** What executeAnalysis / executeAnalysisForWorkNode take: the run's metadata, and how to run it. */
export interface AnalysisRunOptions extends Omit<Partial<ExecutionMetadata>, 'dryRun' | 'runCache' | 'effects'> {
    /**
     * Keep the report of this run (AnalysisReportService), as run by this source — per the
     * analysis's report settings, whether it runs or fails — and count it in the analysis's run
     * statistics (whatever the reports kept). A `detailed` setting also traces the run, unless
     * `trace` is given. Never for a dry run.
     */
    report?: ExecutionReportSource;
    /**
     * Write nothing: the blocks that change something do not run, the history blocks only list
     * their points (AnalysisExecutionResult.dryRun). Everything else runs on the real nodes.
     * Given a journal (ExecutionMetadata.dryRun), the points also go to it.
     */
    dryRun?: boolean | DryRunExecution;
    /**
     * Run on this node instead of the analysis's anchor target — for an analysis that is not
     * linked to its anchor (a simulation, AnalysisSimulationService).
     */
    anchorTarget?: SpinalNode<any>;
}
/** Points listed by a dry run, at most; beyond, AnalysisExecutionResult.dryRun.omittedWrites counts them. */
export declare const MAX_DRY_RUN_WRITES = 500;
/** Why a run did not happen: a run of the same analysis had not finished, in this process. */
export declare const RUN_IN_PROGRESS_REASON = "the previous run is still in progress";
/**
 * Thrown by executeAnalysis / executeAnalysisForWorkNode when the run is skipped because a run of
 * the same analysis is still in progress in this process (see tryStartRun). Its message is the
 * one its report keeps: "skipped: the previous run is still in progress".
 */
export declare class AnalysisRunSkippedError extends Error {
    readonly analysisName: string;
    readonly reason: string;
    readonly skipped = true;
    constructor(analysisName: string, reason?: string);
}
/**
 * Marks a run of an analysis as started, unless it would overlap one in progress — then returns
 * undefined and the run must not happen. A run on all the work nodes overlaps any run of the same
 * analysis; a run on one work node overlaps a run on all of them, or one on the same work node.
 * Runs on different work nodes (two COV changes on two rooms) go on side by side. Returns the
 * function that marks the run as finished.
 */
export declare function tryStartRun(analysisId: string, workNodeId?: string): (() => void) | undefined;
/**
 * Whether a run of the analysis on this work node — on all of them, without one — would overlap a
 * run in progress in this process, and so be skipped (see tryStartRun). Marks nothing: for a
 * caller that would rather wait than have the run skipped — an organ's COV trigger, whose change
 * of value does not come again.
 */
export declare function wouldRunOverlap(analysisId: string, workNodeId?: string): boolean;
/** Whether any run of the analysis is in progress in this process. */
export declare function isAnalysisRunning(analysisId: string): boolean;
export default class AnalysisExecutionService {
    private readonly nodeManager;
    private readonly blockManager;
    private readonly executor;
    private readonly reports;
    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry, reports?: AnalysisReportService);
    /**
     * Executes the complete analysis pipeline for a given analysis node.
     *
     * @param analysisNode - The analysis SpinalNode containing anchor, workflows, etc.
     * @returns A summary of execution results per work node
     */
    executeAnalysis(analysisNode: SpinalNode<any>, metadata?: AnalysisRunOptions): Promise<AnalysisExecutionResult>;
    private runAnalysis;
    /**
     * Executes the analysis pipeline for a single, already-resolved work node.
     *
     * Unlike {@link executeAnalysis}, this skips anchor resolution and the
     * worknode resolver entirely — the caller supplies the exact work node to
     * run on. This is what a COV trigger uses: when a bound model changes, only
     * the work node that owns that model should run, not every work node.
     *
     * @param analysisNode - The analysis SpinalNode
     * @param workNode - The specific work node to run the input + execution workflows on
     * @param metadata - Optional execution metadata (referenceTime, trigger info)
     */
    executeAnalysisForWorkNode(analysisNode: SpinalNode<any>, workNode: SpinalNode<any>, metadata?: AnalysisRunOptions): Promise<AnalysisExecutionResult>;
    /**
     * Runs `run` unless a run of the same analysis is still in progress in this process (see
     * tryStartRun): an organ's trigger can fire again before the run it started has finished — an
     * interval shorter than the run, a CRON slot while the night's run goes on. The run that would
     * overlap is skipped: its report (when `options.report` asks for one) says so, with the status
     * `skipped`, and AnalysisRunSkippedError is thrown. A dry run and a replay's runs write
     * nothing live and do not take part.
     */
    private withoutOverlap;
    /** Keeps the report of a run that did not happen, when the caller asks for reports. Never throws. */
    private recordSkip;
    private runAnalysisForWorkNode;
    /**
     * Runs `run` and, when `options.report` asks for it, keeps the report of the run — its result,
     * or the error that stopped it (which is then thrown again). Saving a report never fails the run.
     */
    private withReport;
    /**
     * Runs the input + execution workflows for one work node and reports the
     * outcome. Failures are caught and reported as an unsuccessful result rather
     * than thrown, so one bad work node never aborts the others.
     */
    private executeOnWorkNode;
    /**
     * Retrieves the target node linked to the analysis anchor.
     * The anchor node has exactly one child (the target) via ANCHOR_NODE_TO_LINKED_NODE_RELATION.
     */
    private resolveAnchorTarget;
    /**
     * Runs the worknode resolver workflow to transform the anchor target
     * into a list of work nodes.
     *
     * If the resolver workflow has no blocks, defaults to [targetNode].
     */
    private resolveWorkNodes;
    /**
     * Runs the input workflow DAG on a work node.
     * The input workflow populates named input registers (I0, I1, ...)
     * that become available in the execution workflow.
     *
     * @returns The populated input registers map
     */
    private executeInputWorkflow;
    /**
     * Runs the execution workflow DAG on a work node.
     * Has access to the input registers populated during the input workflow.
     *
     * @returns A record of block outputs keyed by block name (ref)
     */
    private executeExecutionWorkflow;
    /** Reads the input and execution workflows of the analysis, for one run (see RunWorkflows). */
    private loadRunWorkflows;
    /**
     * Converts ID-keyed blockOutputs into a name-keyed record.
     * Skips internal entries like __WORK_NODE__.
     */
    private mapBlockOutputsByName;
}
export interface AnalysisExecutionResult {
    analysisName: string;
    referenceTime: number;
    trigger?: {
        id?: string;
        type?: string;
        inputRegister?: string;
        threshold?: number;
    };
    totalWorkNodes: number;
    results: WorkNodeExecutionResult[];
    /**
     * A live run only (not a dry run, not a replay's): what it wrote — how many times its blocks
     * that write ran to their end, by kind (see RunEffects).
     */
    effects?: RunEffects;
    /**
     * A dry run only (AnalysisRunOptions.dryRun): the points the history blocks would have
     * written. The blocks it did not run are in each work node's blockFailures (reason 'dryRun').
     */
    dryRun?: {
        writes: DryRunWrite[];
        omittedWrites?: number;
    };
}
export interface WorkNodeExecutionResult {
    workNodeId: string;
    workNodeName: string;
    success: boolean;
    inputRegisters?: Record<string, unknown>;
    executionOutputs?: Record<string, unknown>;
    error?: string;
    /**
     * Per-block failures under the 'continue' error policy — blocks that errored or were
     * skipped because a dependency failed. Absent when everything ran (or under 'stop', where
     * the first error becomes a hard work-node failure in `error`).
     */
    blockFailures?: BlockFailure[];
    /**
     * Traced executions only (ExecutionMetadata.trace): what each FOREACH / FILTER / IF ran —
     * per iteration (or branch), the element and what the blocks inside gave. The blocks inside
     * a sub-workflow are not in executionOutputs, which holds the top-level blocks only.
     */
    subWorkflows?: SubWorkflowTrace[];
    /**
     * Traced executions only: what the blocks noted about their runs (BlockNote) — e.g.
     * GET_NODES_BY_PATH, how many nodes each step of its path kept. Absent when none did.
     */
    blockNotes?: BlockNoteRecord[];
}
