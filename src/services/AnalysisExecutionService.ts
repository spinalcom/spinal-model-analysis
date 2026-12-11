/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import {
    AlgorithmRegistry,
    DryRunExecution,
    DryRunWrite,
    ExecutionMetadata,
    RunEffects,
    createRunCache,
    createRunEffects,
} from '../algorithms/definitions/core';
import { IWorkflowBlock, IWorkflowDAG } from '../interfaces/IWorkflowBlock';
import { ANCHOR_NODE_TO_LINKED_NODE_RELATION } from '../constants/analysisAnchor';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import WorkflowExecutionService, {
    WorkflowExecutionContext,
    BlockFailure,
    SubWorkflowTrace,
    BlockNoteRecord,
    describeFailurePlace,
} from './WorkflowExecutionService';
import { logMessage } from './utils';
import { runWithConcurrency } from './concurrency';
import { toWorkNodes, resolverOutputBlock } from './workNodes';
import AnalysisReportService, { DETAILED_REPORT_MAX_RUNS } from './AnalysisReportService';
import { ExecutionReportSource } from '../interfaces/IExecutionReport';
import { IReportSettings } from '../interfaces/IAnalysisConfigJSON';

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
export const MAX_DRY_RUN_WRITES = 500;

/** Why a run did not happen: a run of the same analysis had not finished, in this process. */
export const RUN_IN_PROGRESS_REASON = 'the previous run is still in progress';

/**
 * Thrown by executeAnalysis / executeAnalysisForWorkNode when the run is skipped because a run of
 * the same analysis is still in progress in this process (see tryStartRun). Its message is the
 * one its report keeps: "skipped: the previous run is still in progress".
 */
export class AnalysisRunSkippedError extends Error {
    readonly skipped = true;
    constructor(readonly analysisName: string, readonly reason: string = RUN_IN_PROGRESS_REASON) {
        super(`skipped: ${reason}`);
        this.name = 'AnalysisRunSkippedError';
    }
}

/**
 * The runs in progress in this process, per analysis (its node id): a run on all its work nodes
 * (`full`), and the work nodes of the runs on one work node (a COV trigger).
 */
const runsInProgress = new Map<string, { full: boolean; workNodes: Set<string> }>();

/**
 * Marks a run of an analysis as started, unless it would overlap one in progress — then returns
 * undefined and the run must not happen. A run on all the work nodes overlaps any run of the same
 * analysis; a run on one work node overlaps a run on all of them, or one on the same work node.
 * Runs on different work nodes (two COV changes on two rooms) go on side by side. Returns the
 * function that marks the run as finished.
 */
export function tryStartRun(analysisId: string, workNodeId?: string): (() => void) | undefined {
    let entry = runsInProgress.get(analysisId);
    if (entry && (entry.full || (workNodeId === undefined ? entry.workNodes.size > 0 : entry.workNodes.has(workNodeId)))) {
        return undefined;
    }
    if (!entry) {
        entry = { full: false, workNodes: new Set() };
        runsInProgress.set(analysisId, entry);
    }
    const marked = entry;
    if (workNodeId === undefined) marked.full = true;
    else marked.workNodes.add(workNodeId);
    let released = false;
    return () => {
        if (released) return;
        released = true;
        if (workNodeId === undefined) marked.full = false;
        else marked.workNodes.delete(workNodeId);
        if (!marked.full && marked.workNodes.size === 0 && runsInProgress.get(analysisId) === marked) {
            runsInProgress.delete(analysisId);
        }
    };
}

/**
 * Whether a run of the analysis on this work node — on all of them, without one — would overlap a
 * run in progress in this process, and so be skipped (see tryStartRun). Marks nothing: for a
 * caller that would rather wait than have the run skipped — an organ's COV trigger, whose change
 * of value does not come again.
 */
export function wouldRunOverlap(analysisId: string, workNodeId?: string): boolean {
    const entry = runsInProgress.get(analysisId);
    if (!entry) return false;
    return entry.full || (workNodeId === undefined ? entry.workNodes.size > 0 : entry.workNodes.has(workNodeId));
}

/** Whether any run of the analysis is in progress in this process. */
export function isAnalysisRunning(analysisId: string): boolean {
    return runsInProgress.has(analysisId);
}

/** The metadata of a run from its options: a dry run gets a journal for what it would have written. */
function executionFrom(
    options: AnalysisRunOptions | undefined,
    errorPolicy: ExecutionMetadata['errorPolicy'],
    writes: DryRunWrite[],
    omitted: { count: number }
): ExecutionMetadata {
    if (options?.dryRun && options.replay) throw new Error('A replay cannot also be a dry run.');
    return {
        referenceTime: options?.referenceTime ?? Date.now(),
        trigger: options?.trigger,
        // How block failures propagate within each work node's workflow (default 'continue').
        errorPolicy,
        // Set when this is one run of a replay (AnalysisReplayService).
        replay: options?.replay,
        // Keep what the blocks inside FOREACH / FILTER / IF gave (a report asked for it).
        trace: options?.trace,
        // What the blocks compute once for the whole run (e.g. CREATE_TICKET's process).
        runCache: createRunCache(),
        // What a live run writes, counted as its blocks run.
        ...(options?.dryRun || options?.replay ? {} : { effects: createRunEffects() }),
        ...(options?.dryRun
            ? {
                dryRun: {
                    journal: {
                        write: (entry: DryRunWrite) => {
                            if (writes.length < MAX_DRY_RUN_WRITES) writes.push(entry);
                            else omitted.count++;
                            if (typeof options.dryRun === 'object') options.dryRun.journal?.write(entry);
                        },
                    },
                },
            }
            : {}),
    };
}

/** What a dry run would have written, for its result. */
function dryRunResult(options: AnalysisRunOptions | undefined, writes: DryRunWrite[], omitted: { count: number }) {
    if (!options?.dryRun) return {};
    return { dryRun: { writes, ...(omitted.count ? { omittedWrites: omitted.count } : {}) } };
}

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
/**
 * The input and execution workflows of an analysis, read from the graph once per run and shared
 * by every work node of that run: the DAG is the same for all of them, and is only read while
 * it runs.
 */
interface RunWorkflows {
    input: IWorkflowDAG;
    execution: IWorkflowDAG;
}

export default class AnalysisExecutionService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly blockManager: WorkflowBlockManagerService;
    private readonly executor: WorkflowExecutionService;
    private readonly reports: AnalysisReportService;

    constructor(
        nodeManager: AnalyticNodeManagerService,
        registry: AlgorithmRegistry,
        reports?: AnalysisReportService
    ) {
        this.nodeManager = nodeManager;
        this.blockManager = new WorkflowBlockManagerService();
        this.executor = new WorkflowExecutionService(registry);
        this.reports = reports ?? new AnalysisReportService(nodeManager);
    }

    // ─────────────────────────────────────────────────────
    //  FULL PIPELINE
    // ─────────────────────────────────────────────────────

    /**
     * Executes the complete analysis pipeline for a given analysis node.
     *
     * @param analysisNode - The analysis SpinalNode containing anchor, workflows, etc.
     * @returns A summary of execution results per work node
     */
    public async executeAnalysis(
        analysisNode: SpinalNode<any>,
        metadata?: AnalysisRunOptions
    ): Promise<AnalysisExecutionResult> {
        return this.withoutOverlap(analysisNode, metadata, undefined, () =>
            this.withReport(analysisNode, metadata, undefined, (options) => this.runAnalysis(analysisNode, options))
        );
    }

    private async runAnalysis(
        analysisNode: SpinalNode<any>,
        options?: AnalysisRunOptions
    ): Promise<AnalysisExecutionResult> {
        const analysisName = analysisNode.getName().get();
        const writes: DryRunWrite[] = [];
        const omitted = { count: 0 };
        const execution = executionFrom(options, await this.nodeManager.getErrorPolicy(analysisNode), writes, omitted);
        logMessage(
            `[AnalysisExecution] Starting analysis: ${analysisName} (errorPolicy: ${execution.errorPolicy}` +
            `${execution.dryRun ? ', dry run' : ''})`
        );

        // ── Step 1: Resolve the anchor target node ──
        const targetNode = options?.anchorTarget ?? (await this.resolveAnchorTarget(analysisNode));
        logMessage(
            `[AnalysisExecution] Anchor target resolved: ${targetNode.getName().get()}`
        );

        // ── Step 2: Resolve work nodes via the worknode resolver workflow ──
        const workNodes = await this.resolveWorkNodes(analysisNode, targetNode, execution);
        logMessage(
            `[AnalysisExecution] Resolved ${workNodes.length} work node(s)`
        );

        // ── Step 3: Execute on each work node (per the analysis concurrency config) ──
        const concurrency = await this.nodeManager.getConcurrencyConfig(analysisNode);
        logMessage(
            `[AnalysisExecution] Dispatching ${workNodes.length} work node(s) — ` +
            `concurrency: ${concurrency.mode}` +
            `${concurrency.mode === 'BOUNDED' ? ` (limit ${concurrency.limit})` : ''}`
        );

        // Read once for the whole run, not once per work node: 500 rooms would otherwise walk
        // the workflow blocks in the graph 1 000 times for the same two DAGs.
        const workflows = workNodes.length > 0 ? await this.loadRunWorkflows(analysisNode) : undefined;
        const results = await runWithConcurrency(
            workNodes,
            concurrency,
            (workNode) => this.executeOnWorkNode(analysisNode, workNode, execution, workflows!)
        );

        logMessage(
            `[AnalysisExecution] Analysis complete: ${analysisName} — ` +
            `${results.filter((r) => r.success).length}/${results.length} succeeded`
        );

        return {
            analysisName,
            referenceTime: execution.referenceTime,
            trigger: execution.trigger,
            totalWorkNodes: workNodes.length,
            results,
            ...(execution.effects ? { effects: execution.effects } : {}),
            ...dryRunResult(options, writes, omitted),
        };
    }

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
    public async executeAnalysisForWorkNode(
        analysisNode: SpinalNode<any>,
        workNode: SpinalNode<any>,
        metadata?: AnalysisRunOptions
    ): Promise<AnalysisExecutionResult> {
        return this.withoutOverlap(analysisNode, metadata, workNode, () =>
            this.withReport(analysisNode, metadata, workNode, (options) =>
                this.runAnalysisForWorkNode(analysisNode, workNode, options)
            )
        );
    }

    /**
     * Runs `run` unless a run of the same analysis is still in progress in this process (see
     * tryStartRun): an organ's trigger can fire again before the run it started has finished — an
     * interval shorter than the run, a CRON slot while the night's run goes on. The run that would
     * overlap is skipped: its report (when `options.report` asks for one) says so, with the status
     * `skipped`, and AnalysisRunSkippedError is thrown. A dry run and a replay's runs write
     * nothing live and do not take part.
     */
    private async withoutOverlap(
        analysisNode: SpinalNode<any>,
        options: AnalysisRunOptions | undefined,
        workNode: SpinalNode<any> | undefined,
        run: () => Promise<AnalysisExecutionResult>
    ): Promise<AnalysisExecutionResult> {
        if (options?.dryRun || options?.replay) return run();
        const analysisId = analysisNode.getId().get();
        const alreadyRunning = isAnalysisRunning(analysisId);
        const finished = tryStartRun(analysisId, workNode?.getId().get());
        if (!finished) {
            await this.recordSkip(analysisNode, options, workNode, RUN_IN_PROGRESS_REASON);
            throw new AnalysisRunSkippedError(analysisNode.getName().get(), RUN_IN_PROGRESS_REASON);
        }
        // For the run health: since when the analysis runs — noted by the first of the runs side
        // by side (COV changes on two rooms), cleared when the last one ends. Only for the runs
        // that keep their report (an organ's, the API's « Exécuter »).
        const tracked = !!options?.report;
        if (tracked && !alreadyRunning) await this.reports.markRunning(analysisNode, Date.now());
        try {
            return await run();
        } finally {
            finished();
            if (tracked && !isAnalysisRunning(analysisId)) await this.reports.markRunning(analysisNode, 0);
        }
    }

    /** Keeps the report of a run that did not happen, when the caller asks for reports. Never throws. */
    private async recordSkip(
        analysisNode: SpinalNode<any>,
        options: AnalysisRunOptions | undefined,
        workNode: SpinalNode<any> | undefined,
        reason: string
    ): Promise<void> {
        const source = options?.report;
        if (!source) return;
        let settings: Required<IReportSettings>;
        try {
            settings = await this.nodeManager.getReportSettings(analysisNode);
        } catch (error: any) {
            console.warn(`[AnalysisExecution] Report settings unreadable, no report kept: ${error?.message ?? error}`);
            return;
        }
        // With no report kept, the skip still counts in the analysis's run statistics.
        const now = Date.now();
        await this.reports.record(
            analysisNode,
            { source, startedAt: now, finishedAt: now, execution: options, workNode, skipped: reason },
            settings
        );
    }

    private async runAnalysisForWorkNode(
        analysisNode: SpinalNode<any>,
        workNode: SpinalNode<any>,
        options?: AnalysisRunOptions
    ): Promise<AnalysisExecutionResult> {
        const analysisName = analysisNode.getName().get();
        const writes: DryRunWrite[] = [];
        const omitted = { count: 0 };
        // Same failure semantics as a full run — a COV-triggered run must honor 'stop' too.
        const execution = executionFrom(options, await this.nodeManager.getErrorPolicy(analysisNode), writes, omitted);
        logMessage(
            `[AnalysisExecution] Starting single-work-node analysis: ${analysisName} ` +
            `on "${workNode.getName().get()}"`
        );

        const result = await this.executeOnWorkNode(
            analysisNode,
            workNode,
            execution,
            await this.loadRunWorkflows(analysisNode)
        );

        return {
            analysisName,
            referenceTime: execution.referenceTime,
            trigger: execution.trigger,
            totalWorkNodes: 1,
            results: [result],
            ...(execution.effects ? { effects: execution.effects } : {}),
            ...dryRunResult(options, writes, omitted),
        };
    }

    /**
     * Runs `run` and, when `options.report` asks for it, keeps the report of the run — its result,
     * or the error that stopped it (which is then thrown again). Saving a report never fails the run.
     */
    private async withReport(
        analysisNode: SpinalNode<any>,
        options: AnalysisRunOptions | undefined,
        workNode: SpinalNode<any> | undefined,
        run: (options?: AnalysisRunOptions) => Promise<AnalysisExecutionResult>
    ): Promise<AnalysisExecutionResult> {
        const source = options?.report;
        // A dry run changed nothing: the history keeps what happened.
        if (!source || options?.dryRun) return run(options);

        let settings: Required<IReportSettings>;
        try {
            settings = await this.nodeManager.getReportSettings(analysisNode);
        } catch (error: any) {
            console.warn(`[AnalysisExecution] Report settings unreadable, no report kept: ${error?.message ?? error}`);
            return run(options);
        }
        // With no report kept, the run still counts in the analysis's run statistics (record
        // keeps what the settings say) — but there is no report to trace the run for.
        const keepsReports = settings.keep + settings.keepFailed > 0;

        // A detailed report keeps what ran inside the loops — unless the caller chose.
        const metadata: AnalysisRunOptions = keepsReports && options.trace === undefined && settings.detailed
            ? { ...options, trace: { maxRuns: DETAILED_REPORT_MAX_RUNS } }
            : options;
        const startedAt = Date.now();
        let result: AnalysisExecutionResult;
        try {
            result = await run(metadata);
        } catch (error) {
            await this.reports.record(analysisNode, { source, startedAt, execution: metadata, workNode, error }, settings);
            throw error;
        }
        await this.reports.record(analysisNode, { source, startedAt, execution: metadata, workNode, result }, settings);
        return result;
    }

    /**
     * Runs the input + execution workflows for one work node and reports the
     * outcome. Failures are caught and reported as an unsuccessful result rather
     * than thrown, so one bad work node never aborts the others.
     */
    private async executeOnWorkNode(
        analysisNode: SpinalNode<any>,
        workNode: SpinalNode<any>,
        execution: ExecutionMetadata,
        workflows: RunWorkflows
    ): Promise<WorkNodeExecutionResult> {
        const workNodeName = workNode.getName().get();
        logMessage(`[AnalysisExecution] Processing work node: ${workNodeName}`);

        // Under the 'continue' policy, block failures are collected here (shared across the
        // input + execution workflows and their sub-workflows) instead of aborting. Under
        // 'stop', a block error throws and is caught below as a hard work-node failure.
        const failures: BlockFailure[] = [];
        // Traced: what the FOREACH / FILTER / IF of each workflow ran, with their blocks' outputs.
        const inputTraces: SubWorkflowTrace[] | undefined = execution.trace ? [] : undefined;
        const executionTraces: SubWorkflowTrace[] | undefined = execution.trace ? [] : undefined;
        // Traced: the notes the blocks keep (e.g. GET_NODES_BY_PATH's count per step).
        const notes: BlockNoteRecord[] | undefined = execution.trace ? [] : undefined;

        try {
            const inputRegisters = await this.executeInputWorkflow(
                workflows.input,
                workNode,
                execution,
                failures,
                inputTraces,
                notes
            );

            logMessage(
                `[AnalysisExecution] Input workflow complete. Registers: [${[
                    ...inputRegisters.keys(),
                ].join(', ')}]`
            );

            const executionOutputs = await this.executeExecutionWorkflow(
                workflows.execution,
                workNode,
                inputRegisters,
                execution,
                failures,
                executionTraces,
                notes
            );

            const errored = failures.filter((f) => f.reason === 'error');
            if (failures.length > 0) {
                // A replay reports failures in its own result: a line per run and work node
                // would flood the log.
                if (!execution.replay) {
                    console.warn(
                        `[AnalysisExecution] Work node "${workNodeName}": ${errored.length} block error(s), ` +
                        `${failures.length - errored.length} skipped (errorPolicy=continue). ` +
                        `Errors: ${errored.map((f) => `${f.blockName} [${f.algorithmName}]${describeFailurePlace(f)}: ${f.error}`).join(' | ')}`
                    );
                }
            } else {
                logMessage(`[AnalysisExecution] Execution workflow complete for: ${workNodeName}`);
            }

            return {
                workNodeId: workNode.getId().get(),
                workNodeName,
                // The work node ran; partial block failures are reported in blockFailures rather
                // than marking the whole node failed (that's reserved for a hard 'stop' abort).
                success: true,
                inputRegisters: Object.fromEntries(inputRegisters),
                executionOutputs,
                blockFailures: failures.length > 0 ? failures : undefined,
                ...(inputTraces && executionTraces
                    ? {
                        subWorkflows: [
                            ...inputTraces.map((trace) => ({ ...trace, workflow: 'input' as const })),
                            ...executionTraces.map((trace) => ({ ...trace, workflow: 'execution' as const })),
                        ],
                    }
                    : {}),
                ...(notes?.length ? { blockNotes: notes } : {}),
            };
        } catch (error: any) {
            const errorMessage =
                error instanceof Error ? error.message : String(error);
            if (!execution.replay) {
                console.error(
                    `[AnalysisExecution] Error on work node "${workNodeName}": ${errorMessage}`
                );
            }

            return {
                workNodeId: workNode.getId().get(),
                workNodeName,
                success: false,
                error: errorMessage,
            };
        }
    }

    // ─────────────────────────────────────────────────────
    //  STEP 1: ANCHOR RESOLUTION
    // ─────────────────────────────────────────────────────

    /**
     * Retrieves the target node linked to the analysis anchor.
     * The anchor node has exactly one child (the target) via ANCHOR_NODE_TO_LINKED_NODE_RELATION.
     */
    private async resolveAnchorTarget(
        analysisNode: SpinalNode<any>
    ): Promise<SpinalNode<any>> {
        const anchorNode =
            await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);

        const targets = await anchorNode.getChildren(
            ANCHOR_NODE_TO_LINKED_NODE_RELATION
        );

        if (targets.length === 0) {
            throw new Error(
                `Analysis "${analysisNode.getName().get()}" anchor has no linked target node`
            );
        }

        return targets[0];
    }

    // ─────────────────────────────────────────────────────
    //  STEP 2: WORKNODE RESOLUTION
    // ─────────────────────────────────────────────────────

    /**
     * Runs the worknode resolver workflow to transform the anchor target
     * into a list of work nodes.
     *
     * If the resolver workflow has no blocks, defaults to [targetNode].
     */
    private async resolveWorkNodes(
        analysisNode: SpinalNode<any>,
        targetNode: SpinalNode<any>,
        execution: ExecutionMetadata
    ): Promise<SpinalNode<any>[]> {
        const resolverNode =
            await this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);

        const dag = await this.blockManager.loadWorkflowDAG(resolverNode);

        // No resolver blocks → work on the target node itself
        if (dag.blocks.length === 0) {
            return [targetNode];
        }

        const context: WorkflowExecutionContext = {
            workNode: targetNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            // The resolver decides WHAT to operate on — always fail-fast, regardless of the
            // analysis error policy. A partial/ambiguous work-node list should error loudly.
            execution: { ...execution, errorPolicy: 'stop' },
        };

        await this.executor.executeDAG(dag, context);

        // The output of the resolver's output block: its outputRef, else its last block.
        return toWorkNodes(context.blockOutputs.get(resolverOutputBlock(dag).id));
    }

    // ─────────────────────────────────────────────────────
    //  STEP 3a: INPUT WORKFLOW
    // ─────────────────────────────────────────────────────

    /**
     * Runs the input workflow DAG on a work node.
     * The input workflow populates named input registers (I0, I1, ...)
     * that become available in the execution workflow.
     *
     * @returns The populated input registers map
     */
    private async executeInputWorkflow(
        dag: IWorkflowDAG,
        workNode: SpinalNode<any>,
        execution: ExecutionMetadata,
        failures?: BlockFailure[],
        subWorkflows?: SubWorkflowTrace[],
        notes?: BlockNoteRecord[]
    ): Promise<Map<string, unknown>> {
        if (dag.blocks.length === 0) {
            return new Map();
        }

        const context: WorkflowExecutionContext = {
            workNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            execution,
            failures,
            subWorkflows,
            notes,
        };

        await this.executor.executeDAG(dag, context);

        return context.inputRegisters;
    }

    // ─────────────────────────────────────────────────────
    //  STEP 3b: EXECUTION WORKFLOW
    // ─────────────────────────────────────────────────────

    /**
     * Runs the execution workflow DAG on a work node.
     * Has access to the input registers populated during the input workflow.
     *
     * @returns A record of block outputs keyed by block name (ref)
     */
    private async executeExecutionWorkflow(
        dag: IWorkflowDAG,
        workNode: SpinalNode<any>,
        inputRegisters: Map<string, unknown>,
        execution: ExecutionMetadata,
        failures?: BlockFailure[],
        subWorkflows?: SubWorkflowTrace[],
        notes?: BlockNoteRecord[]
    ): Promise<Record<string, unknown>> {
        if (dag.blocks.length === 0) {
            return {};
        }

        const context: WorkflowExecutionContext = {
            workNode,
            inputRegisters,
            blockOutputs: new Map(),
            execution,
            failures,
            subWorkflows,
            notes,
        };

        await this.executor.executeDAG(dag, context);

        // Convert ID-keyed blockOutputs to name-keyed results
        return this.mapBlockOutputsByName(dag.blocks, context.blockOutputs);
    }

    // ─────────────────────────────────────────────────────
    //  HELPERS
    // ─────────────────────────────────────────────────────

    /** Reads the input and execution workflows of the analysis, for one run (see RunWorkflows). */
    private async loadRunWorkflows(analysisNode: SpinalNode<any>): Promise<RunWorkflows> {
        const [inputNode, executionNode] = await Promise.all([
            this.nodeManager.getAnalysisInputNode(analysisNode),
            this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode),
        ]);
        const [input, execution] = await Promise.all([
            this.blockManager.loadWorkflowDAG(inputNode),
            this.blockManager.loadWorkflowDAG(executionNode),
        ]);
        return { input, execution };
    }

    /**
     * Converts ID-keyed blockOutputs into a name-keyed record.
     * Skips internal entries like __WORK_NODE__.
     */
    private mapBlockOutputsByName(
        blocks: IWorkflowBlock[],
        blockOutputs: Map<string, unknown>
    ): Record<string, unknown> {
        const idToName = new Map<string, string>();
        for (const block of blocks) {
            idToName.set(block.id, block.name);
        }

        const result: Record<string, unknown> = {};
        for (const [id, value] of blockOutputs.entries()) {
            const name = idToName.get(id);
            if (name) {
                result[name] = value;
            }
            // Skip __WORK_NODE__ and other internal entries
        }
        return result;
    }
}

// ─────────────────────────────────────────────────────
//  RESULT TYPES
// ─────────────────────────────────────────────────────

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
    dryRun?: { writes: DryRunWrite[]; omittedWrites?: number };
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
