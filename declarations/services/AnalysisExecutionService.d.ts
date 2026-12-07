import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { AlgorithmRegistry, DryRunExecution, DryRunWrite, ExecutionMetadata } from '../algorithms/definitions/core';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import { BlockFailure, SubWorkflowTrace } from './WorkflowExecutionService';
import AnalysisReportService from './AnalysisReportService';
import { ExecutionReportSource } from '../interfaces/IExecutionReport';
/** What executeAnalysis / executeAnalysisForWorkNode take: the run's metadata, and how to run it. */
export interface AnalysisRunOptions extends Omit<Partial<ExecutionMetadata>, 'dryRun'> {
    /**
     * Keep the report of this run (AnalysisReportService), as run by this source — per the
     * analysis's report settings, whether it runs or fails. A `detailed` setting also traces
     * the run, unless `trace` is given. Never for a dry run.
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
/**
 * Orchestrates the full analysis execution pipeline:
 *
 * 1. **Anchor Resolution** — Retrieve the target node linked to the analysis anchor
 * 2. **Worknode Resolution** — Run the worknode resolver workflow DAG on the anchor target
 *    to produce a list of work nodes (defaults to [targetNode] if no resolver blocks)
 * 3. **Per Work Node Execution** — For each work node:
 *    a. Run the **Input Workflow** DAG → populates named input registers (I0, I1, ...)
 *    b. Run the **Execution Workflow** DAG → performs the actual work, using input registers
 */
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
    /**
     * Finds the leaf block in a DAG — the block that no other block depends on.
     * If multiple leaves exist, returns the last one in the blocks array.
     */
    private findLeafBlock;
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
}
