"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isAnalysisRunning = exports.wouldRunOverlap = exports.tryStartRun = exports.AnalysisRunSkippedError = exports.RUN_IN_PROGRESS_REASON = exports.MAX_DRY_RUN_WRITES = void 0;
const core_1 = require("../algorithms/definitions/core");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const WorkflowBlockManagerService_1 = require("./WorkflowBlockManagerService");
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
const utils_1 = require("./utils");
const concurrency_1 = require("./concurrency");
const workNodes_1 = require("./workNodes");
const AnalysisReportService_1 = require("./AnalysisReportService");
/** Points listed by a dry run, at most; beyond, AnalysisExecutionResult.dryRun.omittedWrites counts them. */
exports.MAX_DRY_RUN_WRITES = 500;
/** Why a run did not happen: a run of the same analysis had not finished, in this process. */
exports.RUN_IN_PROGRESS_REASON = 'the previous run is still in progress';
/**
 * Thrown by executeAnalysis / executeAnalysisForWorkNode when the run is skipped because a run of
 * the same analysis is still in progress in this process (see tryStartRun). Its message is the
 * one its report keeps: "skipped: the previous run is still in progress".
 */
class AnalysisRunSkippedError extends Error {
    constructor(analysisName, reason = exports.RUN_IN_PROGRESS_REASON) {
        super(`skipped: ${reason}`);
        this.analysisName = analysisName;
        this.reason = reason;
        this.skipped = true;
        this.name = 'AnalysisRunSkippedError';
    }
}
exports.AnalysisRunSkippedError = AnalysisRunSkippedError;
/**
 * The runs in progress in this process, per analysis (its node id): a run on all its work nodes
 * (`full`), and the work nodes of the runs on one work node (a COV trigger).
 */
const runsInProgress = new Map();
/**
 * Marks a run of an analysis as started, unless it would overlap one in progress — then returns
 * undefined and the run must not happen. A run on all the work nodes overlaps any run of the same
 * analysis; a run on one work node overlaps a run on all of them, or one on the same work node.
 * Runs on different work nodes (two COV changes on two rooms) go on side by side. Returns the
 * function that marks the run as finished.
 */
function tryStartRun(analysisId, workNodeId) {
    let entry = runsInProgress.get(analysisId);
    if (entry && (entry.full || (workNodeId === undefined ? entry.workNodes.size > 0 : entry.workNodes.has(workNodeId)))) {
        return undefined;
    }
    if (!entry) {
        entry = { full: false, workNodes: new Set() };
        runsInProgress.set(analysisId, entry);
    }
    const marked = entry;
    if (workNodeId === undefined)
        marked.full = true;
    else
        marked.workNodes.add(workNodeId);
    let released = false;
    return () => {
        if (released)
            return;
        released = true;
        if (workNodeId === undefined)
            marked.full = false;
        else
            marked.workNodes.delete(workNodeId);
        if (!marked.full && marked.workNodes.size === 0 && runsInProgress.get(analysisId) === marked) {
            runsInProgress.delete(analysisId);
        }
    };
}
exports.tryStartRun = tryStartRun;
/**
 * Whether a run of the analysis on this work node — on all of them, without one — would overlap a
 * run in progress in this process, and so be skipped (see tryStartRun). Marks nothing: for a
 * caller that would rather wait than have the run skipped — an organ's COV trigger, whose change
 * of value does not come again.
 */
function wouldRunOverlap(analysisId, workNodeId) {
    const entry = runsInProgress.get(analysisId);
    if (!entry)
        return false;
    return entry.full || (workNodeId === undefined ? entry.workNodes.size > 0 : entry.workNodes.has(workNodeId));
}
exports.wouldRunOverlap = wouldRunOverlap;
/** Whether any run of the analysis is in progress in this process. */
function isAnalysisRunning(analysisId) {
    return runsInProgress.has(analysisId);
}
exports.isAnalysisRunning = isAnalysisRunning;
/** The metadata of a run from its options: a dry run gets a journal for what it would have written. */
function executionFrom(options, errorPolicy, writes, omitted) {
    var _a;
    if ((options === null || options === void 0 ? void 0 : options.dryRun) && options.replay)
        throw new Error('A replay cannot also be a dry run.');
    return Object.assign(Object.assign({ referenceTime: (_a = options === null || options === void 0 ? void 0 : options.referenceTime) !== null && _a !== void 0 ? _a : Date.now(), trigger: options === null || options === void 0 ? void 0 : options.trigger, 
        // How block failures propagate within each work node's workflow (default 'continue').
        errorPolicy, 
        // Set when this is one run of a replay (AnalysisReplayService).
        replay: options === null || options === void 0 ? void 0 : options.replay, 
        // Keep what the blocks inside FOREACH / FILTER / IF gave (a report asked for it).
        trace: options === null || options === void 0 ? void 0 : options.trace, 
        // What the blocks compute once for the whole run (e.g. CREATE_TICKET's process).
        runCache: (0, core_1.createRunCache)() }, ((options === null || options === void 0 ? void 0 : options.dryRun) || (options === null || options === void 0 ? void 0 : options.replay) ? {} : { effects: (0, core_1.createRunEffects)() })), ((options === null || options === void 0 ? void 0 : options.dryRun)
        ? {
            dryRun: {
                journal: {
                    write: (entry) => {
                        var _a;
                        if (writes.length < exports.MAX_DRY_RUN_WRITES)
                            writes.push(entry);
                        else
                            omitted.count++;
                        if (typeof options.dryRun === 'object')
                            (_a = options.dryRun.journal) === null || _a === void 0 ? void 0 : _a.write(entry);
                    },
                },
            },
        }
        : {}));
}
/** What a dry run would have written, for its result. */
function dryRunResult(options, writes, omitted) {
    if (!(options === null || options === void 0 ? void 0 : options.dryRun))
        return {};
    return { dryRun: Object.assign({ writes }, (omitted.count ? { omittedWrites: omitted.count } : {})) };
}
class AnalysisExecutionService {
    constructor(nodeManager, registry, reports) {
        this.nodeManager = nodeManager;
        this.blockManager = new WorkflowBlockManagerService_1.default();
        this.executor = new WorkflowExecutionService_1.default(registry);
        this.reports = reports !== null && reports !== void 0 ? reports : new AnalysisReportService_1.default(nodeManager);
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
    executeAnalysis(analysisNode, metadata) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.withoutOverlap(analysisNode, metadata, undefined, () => this.withReport(analysisNode, metadata, undefined, (options) => this.runAnalysis(analysisNode, options)));
        });
    }
    runAnalysis(analysisNode, options) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const analysisName = analysisNode.getName().get();
            const writes = [];
            const omitted = { count: 0 };
            const execution = executionFrom(options, yield this.nodeManager.getErrorPolicy(analysisNode), writes, omitted);
            (0, utils_1.logMessage)(`[AnalysisExecution] Starting analysis: ${analysisName} (errorPolicy: ${execution.errorPolicy}` +
                `${execution.dryRun ? ', dry run' : ''})`);
            // ── Step 1: Resolve the anchor target node ──
            const targetNode = (_a = options === null || options === void 0 ? void 0 : options.anchorTarget) !== null && _a !== void 0 ? _a : (yield this.resolveAnchorTarget(analysisNode));
            (0, utils_1.logMessage)(`[AnalysisExecution] Anchor target resolved: ${targetNode.getName().get()}`);
            // ── Step 2: Resolve work nodes via the worknode resolver workflow ──
            const workNodes = yield this.resolveWorkNodes(analysisNode, targetNode, execution);
            (0, utils_1.logMessage)(`[AnalysisExecution] Resolved ${workNodes.length} work node(s)`);
            // ── Step 3: Execute on each work node (per the analysis concurrency config) ──
            const concurrency = yield this.nodeManager.getConcurrencyConfig(analysisNode);
            (0, utils_1.logMessage)(`[AnalysisExecution] Dispatching ${workNodes.length} work node(s) — ` +
                `concurrency: ${concurrency.mode}` +
                `${concurrency.mode === 'BOUNDED' ? ` (limit ${concurrency.limit})` : ''}`);
            // Read once for the whole run, not once per work node: 500 rooms would otherwise walk
            // the workflow blocks in the graph 1 000 times for the same two DAGs.
            const workflows = workNodes.length > 0 ? yield this.loadRunWorkflows(analysisNode) : undefined;
            const results = yield (0, concurrency_1.runWithConcurrency)(workNodes, concurrency, (workNode) => this.executeOnWorkNode(analysisNode, workNode, execution, workflows));
            (0, utils_1.logMessage)(`[AnalysisExecution] Analysis complete: ${analysisName} — ` +
                `${results.filter((r) => r.success).length}/${results.length} succeeded`);
            return Object.assign(Object.assign({ analysisName, referenceTime: execution.referenceTime, trigger: execution.trigger, totalWorkNodes: workNodes.length, results }, (execution.effects ? { effects: execution.effects } : {})), dryRunResult(options, writes, omitted));
        });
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
    executeAnalysisForWorkNode(analysisNode, workNode, metadata) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.withoutOverlap(analysisNode, metadata, workNode, () => this.withReport(analysisNode, metadata, workNode, (options) => this.runAnalysisForWorkNode(analysisNode, workNode, options)));
        });
    }
    /**
     * Runs `run` unless a run of the same analysis is still in progress in this process (see
     * tryStartRun): an organ's trigger can fire again before the run it started has finished — an
     * interval shorter than the run, a CRON slot while the night's run goes on. The run that would
     * overlap is skipped: its report (when `options.report` asks for one) says so, with the status
     * `skipped`, and AnalysisRunSkippedError is thrown. A dry run and a replay's runs write
     * nothing live and do not take part.
     */
    withoutOverlap(analysisNode, options, workNode, run) {
        return __awaiter(this, void 0, void 0, function* () {
            if ((options === null || options === void 0 ? void 0 : options.dryRun) || (options === null || options === void 0 ? void 0 : options.replay))
                return run();
            const analysisId = analysisNode.getId().get();
            const alreadyRunning = isAnalysisRunning(analysisId);
            const finished = tryStartRun(analysisId, workNode === null || workNode === void 0 ? void 0 : workNode.getId().get());
            if (!finished) {
                yield this.recordSkip(analysisNode, options, workNode, exports.RUN_IN_PROGRESS_REASON);
                throw new AnalysisRunSkippedError(analysisNode.getName().get(), exports.RUN_IN_PROGRESS_REASON);
            }
            // For the run health: since when the analysis runs — noted by the first of the runs side
            // by side (COV changes on two rooms), cleared when the last one ends. Only for the runs
            // that keep their report (an organ's, the API's « Exécuter »).
            const tracked = !!(options === null || options === void 0 ? void 0 : options.report);
            if (tracked && !alreadyRunning)
                yield this.reports.markRunning(analysisNode, Date.now());
            try {
                return yield run();
            }
            finally {
                finished();
                if (tracked && !isAnalysisRunning(analysisId))
                    yield this.reports.markRunning(analysisNode, 0);
            }
        });
    }
    /** Keeps the report of a run that did not happen, when the caller asks for reports. Never throws. */
    recordSkip(analysisNode, options, workNode, reason) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const source = options === null || options === void 0 ? void 0 : options.report;
            if (!source)
                return;
            let settings;
            try {
                settings = yield this.nodeManager.getReportSettings(analysisNode);
            }
            catch (error) {
                console.warn(`[AnalysisExecution] Report settings unreadable, no report kept: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
                return;
            }
            // With no report kept, the skip still counts in the analysis's run statistics.
            const now = Date.now();
            yield this.reports.record(analysisNode, { source, startedAt: now, finishedAt: now, execution: options, workNode, skipped: reason }, settings);
        });
    }
    runAnalysisForWorkNode(analysisNode, workNode, options) {
        return __awaiter(this, void 0, void 0, function* () {
            const analysisName = analysisNode.getName().get();
            const writes = [];
            const omitted = { count: 0 };
            // Same failure semantics as a full run — a COV-triggered run must honor 'stop' too.
            const execution = executionFrom(options, yield this.nodeManager.getErrorPolicy(analysisNode), writes, omitted);
            (0, utils_1.logMessage)(`[AnalysisExecution] Starting single-work-node analysis: ${analysisName} ` +
                `on "${workNode.getName().get()}"`);
            const result = yield this.executeOnWorkNode(analysisNode, workNode, execution, yield this.loadRunWorkflows(analysisNode));
            return Object.assign(Object.assign({ analysisName, referenceTime: execution.referenceTime, trigger: execution.trigger, totalWorkNodes: 1, results: [result] }, (execution.effects ? { effects: execution.effects } : {})), dryRunResult(options, writes, omitted));
        });
    }
    /**
     * Runs `run` and, when `options.report` asks for it, keeps the report of the run — its result,
     * or the error that stopped it (which is then thrown again). Saving a report never fails the run.
     */
    withReport(analysisNode, options, workNode, run) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const source = options === null || options === void 0 ? void 0 : options.report;
            // A dry run changed nothing: the history keeps what happened.
            if (!source || (options === null || options === void 0 ? void 0 : options.dryRun))
                return run(options);
            let settings;
            try {
                settings = yield this.nodeManager.getReportSettings(analysisNode);
            }
            catch (error) {
                console.warn(`[AnalysisExecution] Report settings unreadable, no report kept: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
                return run(options);
            }
            // With no report kept, the run still counts in the analysis's run statistics (record
            // keeps what the settings say) — but there is no report to trace the run for.
            const keepsReports = settings.keep + settings.keepFailed > 0;
            // A detailed report keeps what ran inside the loops — unless the caller chose.
            const metadata = keepsReports && options.trace === undefined && settings.detailed
                ? Object.assign(Object.assign({}, options), { trace: { maxRuns: AnalysisReportService_1.DETAILED_REPORT_MAX_RUNS } }) : options;
            const startedAt = Date.now();
            let result;
            try {
                result = yield run(metadata);
            }
            catch (error) {
                yield this.reports.record(analysisNode, { source, startedAt, execution: metadata, workNode, error }, settings);
                throw error;
            }
            yield this.reports.record(analysisNode, { source, startedAt, execution: metadata, workNode, result }, settings);
            return result;
        });
    }
    /**
     * Runs the input + execution workflows for one work node and reports the
     * outcome. Failures are caught and reported as an unsuccessful result rather
     * than thrown, so one bad work node never aborts the others.
     */
    executeOnWorkNode(analysisNode, workNode, execution, workflows) {
        return __awaiter(this, void 0, void 0, function* () {
            const workNodeName = workNode.getName().get();
            (0, utils_1.logMessage)(`[AnalysisExecution] Processing work node: ${workNodeName}`);
            // Under the 'continue' policy, block failures are collected here (shared across the
            // input + execution workflows and their sub-workflows) instead of aborting. Under
            // 'stop', a block error throws and is caught below as a hard work-node failure.
            const failures = [];
            // Traced: what the FOREACH / FILTER / IF of each workflow ran, with their blocks' outputs.
            const inputTraces = execution.trace ? [] : undefined;
            const executionTraces = execution.trace ? [] : undefined;
            // Traced: the notes the blocks keep (e.g. GET_NODES_BY_PATH's count per step).
            const notes = execution.trace ? [] : undefined;
            try {
                const inputRegisters = yield this.executeInputWorkflow(workflows.input, workNode, execution, failures, inputTraces, notes);
                (0, utils_1.logMessage)(`[AnalysisExecution] Input workflow complete. Registers: [${[
                    ...inputRegisters.keys(),
                ].join(', ')}]`);
                const executionOutputs = yield this.executeExecutionWorkflow(workflows.execution, workNode, inputRegisters, execution, failures, executionTraces, notes);
                const errored = failures.filter((f) => f.reason === 'error');
                if (failures.length > 0) {
                    // A replay reports failures in its own result: a line per run and work node
                    // would flood the log.
                    if (!execution.replay) {
                        console.warn(`[AnalysisExecution] Work node "${workNodeName}": ${errored.length} block error(s), ` +
                            `${failures.length - errored.length} skipped (errorPolicy=continue). ` +
                            `Errors: ${errored.map((f) => `${f.blockName} [${f.algorithmName}]${(0, WorkflowExecutionService_1.describeFailurePlace)(f)}: ${f.error}`).join(' | ')}`);
                    }
                }
                else {
                    (0, utils_1.logMessage)(`[AnalysisExecution] Execution workflow complete for: ${workNodeName}`);
                }
                return Object.assign(Object.assign({ workNodeId: workNode.getId().get(), workNodeName, 
                    // The work node ran; partial block failures are reported in blockFailures rather
                    // than marking the whole node failed (that's reserved for a hard 'stop' abort).
                    success: true, inputRegisters: Object.fromEntries(inputRegisters), executionOutputs, blockFailures: failures.length > 0 ? failures : undefined }, (inputTraces && executionTraces
                    ? {
                        subWorkflows: [
                            ...inputTraces.map((trace) => (Object.assign(Object.assign({}, trace), { workflow: 'input' }))),
                            ...executionTraces.map((trace) => (Object.assign(Object.assign({}, trace), { workflow: 'execution' }))),
                        ],
                    }
                    : {})), ((notes === null || notes === void 0 ? void 0 : notes.length) ? { blockNotes: notes } : {}));
            }
            catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                if (!execution.replay) {
                    console.error(`[AnalysisExecution] Error on work node "${workNodeName}": ${errorMessage}`);
                }
                return {
                    workNodeId: workNode.getId().get(),
                    workNodeName,
                    success: false,
                    error: errorMessage,
                };
            }
        });
    }
    // ─────────────────────────────────────────────────────
    //  STEP 1: ANCHOR RESOLUTION
    // ─────────────────────────────────────────────────────
    /**
     * Retrieves the target node linked to the analysis anchor.
     * The anchor node has exactly one child (the target) via ANCHOR_NODE_TO_LINKED_NODE_RELATION.
     */
    resolveAnchorTarget(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            const targets = yield anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION);
            if (targets.length === 0) {
                throw new Error(`Analysis "${analysisNode.getName().get()}" anchor has no linked target node`);
            }
            return targets[0];
        });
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
    resolveWorkNodes(analysisNode, targetNode, execution) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolverNode = yield this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);
            const dag = yield this.blockManager.loadWorkflowDAG(resolverNode);
            // No resolver blocks → work on the target node itself
            if (dag.blocks.length === 0) {
                return [targetNode];
            }
            const context = {
                workNode: targetNode,
                inputRegisters: new Map(),
                blockOutputs: new Map(),
                // The resolver decides WHAT to operate on — always fail-fast, regardless of the
                // analysis error policy. A partial/ambiguous work-node list should error loudly.
                execution: Object.assign(Object.assign({}, execution), { errorPolicy: 'stop' }),
            };
            yield this.executor.executeDAG(dag, context);
            // The output of the resolver's output block: its outputRef, else its last block.
            return (0, workNodes_1.toWorkNodes)(context.blockOutputs.get((0, workNodes_1.resolverOutputBlock)(dag).id));
        });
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
    executeInputWorkflow(dag, workNode, execution, failures, subWorkflows, notes) {
        return __awaiter(this, void 0, void 0, function* () {
            if (dag.blocks.length === 0) {
                return new Map();
            }
            const context = {
                workNode,
                inputRegisters: new Map(),
                blockOutputs: new Map(),
                execution,
                failures,
                subWorkflows,
                notes,
            };
            yield this.executor.executeDAG(dag, context);
            return context.inputRegisters;
        });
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
    executeExecutionWorkflow(dag, workNode, inputRegisters, execution, failures, subWorkflows, notes) {
        return __awaiter(this, void 0, void 0, function* () {
            if (dag.blocks.length === 0) {
                return {};
            }
            const context = {
                workNode,
                inputRegisters,
                blockOutputs: new Map(),
                execution,
                failures,
                subWorkflows,
                notes,
            };
            yield this.executor.executeDAG(dag, context);
            // Convert ID-keyed blockOutputs to name-keyed results
            return this.mapBlockOutputsByName(dag.blocks, context.blockOutputs);
        });
    }
    // ─────────────────────────────────────────────────────
    //  HELPERS
    // ─────────────────────────────────────────────────────
    /** Reads the input and execution workflows of the analysis, for one run (see RunWorkflows). */
    loadRunWorkflows(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const [inputNode, executionNode] = yield Promise.all([
                this.nodeManager.getAnalysisInputNode(analysisNode),
                this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode),
            ]);
            const [input, execution] = yield Promise.all([
                this.blockManager.loadWorkflowDAG(inputNode),
                this.blockManager.loadWorkflowDAG(executionNode),
            ]);
            return { input, execution };
        });
    }
    /**
     * Converts ID-keyed blockOutputs into a name-keyed record.
     * Skips internal entries like __WORK_NODE__.
     */
    mapBlockOutputsByName(blocks, blockOutputs) {
        const idToName = new Map();
        for (const block of blocks) {
            idToName.set(block.id, block.name);
        }
        const result = {};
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
exports.default = AnalysisExecutionService;
//# sourceMappingURL=AnalysisExecutionService.js.map