/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { IWorkflowBlock, IWorkflowDAG, blockDependencyIds } from '../interfaces/IWorkflowBlock';
import {
    BlockNote,
    AlgorithmRegistry,
    AlgorithmRunContext,
    AlgorithmParams,
    ExecutionMetadata,
    ReplayBehaviour,
    replayBehaviourOf,
    isHeldBackInReplay,
    DEFAULT_TRACE_MAX_RUNS,
    DryRunBehaviour,
    dryRunBehaviourOf,
    RunStep,
    MacroCallArguments,
} from '../algorithms/definitions/core';
import { compactValue } from './serialization';
import { coerceParameterValue } from './parameterValues';
import { IAlgorithmParameter } from '../interfaces/IAlgorithmParameter';
import { runWithConcurrency, normalizeForeachConcurrency } from './concurrency';
import { isIterationBlock } from '../constants/analysisWorkflowBlock';
import { MACRO_BLOCK_NAME, MAX_MACRO_DEPTH } from '../constants/analysisMacro';

/**
 * Reserved block ID that is always pre-seeded in blockOutputs with the context work node.
 * Blocks that need the work node can reference this in their inputBlockIds.
 * In JSON configs, use the special ref '$node' which maps to this ID.
 */
export const WORK_NODE_RESERVED_ID = '__WORK_NODE__';

/**
 * Prefix for virtual block IDs representing FOREACH iteration elements.
 * Each FOREACH's element is stored as `__ITEM_<itemRef>__` in blockOutputs.
 */
export const FOREACH_ITEM_PREFIX = '__ITEM_';
export const FOREACH_ITEM_SUFFIX = '__';

/**
 * Generates the virtual block ID for a FOREACH item ref.
 * Used in both the factory (to store in inputBlockIds) and the executor (to inject the element).
 */
export function foreachItemVirtualId(itemRef: string): string {
    return `${FOREACH_ITEM_PREFIX}${itemRef}${FOREACH_ITEM_SUFFIX}`;
}

/**
 * Produces a short, bounded description of a runtime value for error messages —
 * enough to diagnose type mismatches (e.g. a register holding a model instead of
 * a node) without dumping large objects.
 */
export function describeValue(value: unknown): string {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (Array.isArray(value)) return `array(length=${value.length})`;
    const t = typeof value;
    if (t !== 'object') return `${t} ${JSON.stringify(value)}`;
    const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
    return ctor ? `object<${ctor}>` : 'object';
}

/** The runs of a FOREACH / FILTER a traced execution keeps (see ExecutionMetadata.trace). */
function traceMaxRuns(execution: ExecutionMetadata | undefined): number {
    const asked = typeof execution?.trace === 'object' ? Number(execution.trace.maxRuns) : NaN;
    return Number.isFinite(asked) && asked >= 0 ? Math.floor(asked) : DEFAULT_TRACE_MAX_RUNS;
}

/**
 * A note a block kept about one of its runs (AlgorithmRunContext.note), in a traced execution:
 * which block, and inside FOREACH / FILTER / IF, which run.
 */
export interface BlockNoteRecord extends BlockNote {
    blockName: string;
    algorithmName: string;
    /** Inside FOREACH / FILTER / IF: the runs the block was in, outermost first. */
    within?: RunStep[];
}

/** Marks an Error as already carrying block context, so it isn't wrapped again as it bubbles up. */
const BLOCK_TAGGED = Symbol('blockTagged');

/**
 * Runtime context for workflow DAG execution.
 * Carries the current work node, named input registers, and cached block outputs.
 */
/**
 * A block that did not produce a value — it threw (`reason: 'error'`, collected under the
 * `continue` policy), it was skipped because a dependency produced nothing (`reason: 'skipped'`),
 * a replay held it back because it changes the present or acts outside (`reason: 'replay'`), or
 * an execution that writes nothing held it back because it writes (`reason: 'dryRun'`).
 * Collected so the caller can report per-output failures instead of aborting the whole run.
 */
export interface BlockFailure {
    blockId: string;
    blockName: string;
    algorithmName: string;
    reason: 'error' | 'skipped' | 'replay' | 'dryRun';
    /** The error message (for `reason: 'error'`). */
    error?: string;
    /** The failed/skipped block id this one depended on (for `reason: 'skipped'`). */
    blockedBy?: string;
    /** What the block does, that kept it from running in the replay (for `reason: 'replay'`). */
    replay?: ReplayBehaviour;
    /**
     * For `reason: 'dryRun'`: what the block would have been given — its input (JSON-safe and
     * shortened, see DRY_RUN_INPUT_LIMITS) and its parameters.
     */
    dryRun?: { behaviour: DryRunBehaviour; input: unknown; parameters: Record<string, unknown> };
    /**
     * For a block inside a FOREACH / FILTER / IF: the runs it was in, outermost first — which
     * element of which loop, which branch. Absent for a block at the top of its workflow.
     */
    within?: SubWorkflowStep[];
}

/** One run of a sub-workflow, as a place: the FOREACH / FILTER element, or the IF branch. */
export type SubWorkflowStep = RunStep;

/** How small the input of a block held back by an execution that writes nothing is reported. */
export const DRY_RUN_INPUT_LIMITS = { maxArrayItems: 20, maxStringChars: 300, maxDepth: 4 };

/** Why a block did not run, though nothing failed: a replay or an execution that writes nothing held it back. */
type HeldBack =
    | { reason: 'replay'; replay: ReplayBehaviour }
    | { reason: 'dryRun'; dryRun: NonNullable<BlockFailure['dryRun']> };

/**
 * Why a block gave nothing though it did not throw: held back, or — a MACRO block — because the
 * macro's output block gave nothing (a block of the macro failed, recorded with its place).
 */
type NoOutput = HeldBack | { reason: 'skipped'; blockedBy: string };

/**
 * What a FOREACH / FILTER / IF ran, kept when the execution is traced (ExecutionMetadata.trace):
 * its runs, each with what the blocks inside gave.
 */
export interface SubWorkflowTrace {
    /** The FOREACH / FILTER / IF / MACRO block. */
    blockId: string;
    blockName: string;
    algorithmName: string;
    /** MACRO: the macro that ran. */
    macro?: string;
    /** On a work node's top-level traces: the workflow the block is in. */
    workflow?: 'input' | 'execution';
    /** The blocks that run inside, by name — for an IF, those of both branches. */
    blocks: string[];
    /** IF: the blocks of each branch, by name. */
    branches?: { then: string[]; else: string[] };
    /** How many times it ran: the elements of the array; 1 for an IF or a MACRO. */
    total: number;
    /** The runs kept, in order: the first ones, and those where a block failed. */
    runs: SubWorkflowRun[];
    /** Runs not kept (`total` − kept). */
    omitted?: number;
}

export interface SubWorkflowRun {
    /** FOREACH / FILTER: the element's index, from 0. IF: 0. */
    index: number;
    /** FOREACH / FILTER: the element. */
    item?: unknown;
    /** FILTER: whether the element was kept. */
    kept?: boolean;
    /** IF: the branch that ran. */
    branch?: 'then' | 'else';
    /** What the blocks inside gave, by name. A block that failed is in the failures, with this run in `within`. */
    outputs: Record<string, unknown>;
    /** The FOREACH / FILTER / IF inside, as they ran in this run. */
    subWorkflows?: SubWorkflowTrace[];
}

/** A short label of a FOREACH element, for a failure's place: a node's name, a value. */
export function describeItem(value: unknown): string {
    if (value === null || value === undefined) return String(value);
    if (typeof value !== 'object') {
        const text = String(value);
        return text.length > 60 ? `${text.slice(0, 59)}…` : text;
    }
    try {
        const name = (value as any).getName?.()?.get?.();
        if (typeof name === 'string') return name;
        const plain = (value as any).get?.();
        if (plain === null || ['string', 'number', 'boolean'].includes(typeof plain)) return String(plain);
    } catch {
        /* fall back to the type */
    }
    return describeValue(value);
}

/** Where a failure happened, for a log line: ` (in FE1 #3 « Salle 101 » › IF2 then)`, or ''. */
export function describeFailurePlace(failure: Pick<BlockFailure, 'within'>): string {
    if (!failure.within?.length) return '';
    const steps = failure.within.map((step) => {
        if (step.macro !== undefined) return `${step.blockName} (macro « ${step.macro} »)`;
        return step.branch
            ? `${step.blockName} ${step.branch}`
            : `${step.blockName} #${step.index + 1}${step.item !== undefined ? ` « ${step.item} »` : ''}`;
    });
    return ` (in ${steps.join(' › ')})`;
}

export interface WorkflowExecutionContext {
    /** The current work node being processed */
    workNode: SpinalNode<any>;

    /**
     * Sink for block failures under the `continue` error policy (shared by reference across
     * a work node's input/execution workflows; each run of a FOREACH/IF sub-workflow collects
     * its own, then passes them up with the run as their place). Absent for `stop`-policy
     * runs, which abort on the first error instead of collecting.
     */
    failures?: BlockFailure[];

    /**
     * Sink for what the FOREACH / FILTER / IF of this dag ran (traced executions only, see
     * ExecutionMetadata.trace). Each run of a sub-workflow gets its own, kept in the run.
     */
    subWorkflows?: SubWorkflowTrace[];

    /**
     * Sink for the notes the blocks keep (traced executions only, see BlockNote): one for the
     * work node, shared by its workflows and every run of their sub-workflows.
     */
    notes?: BlockNoteRecord[];

    /** Inside FOREACH / FILTER / IF / MACRO: the runs this context is, outermost first. */
    place?: RunStep[];

    /** Inside a macro: what the MACRO block that called it gave (read by MACRO_INPUT and MACRO_PARAMETER). */
    macroCall?: MacroCallArguments;

    /**
     * Named input variables registered during the input workflow (e.g., I0, I1).
     * Readable during the execution workflow via FETCH_INPUT_REGISTER blocks.
     */
    inputRegisters: Map<string, unknown>;

    /** Cached outputs of executed blocks, keyed by block ID */
    blockOutputs: Map<string, unknown>;

    /** Metadata for this analysis execution (reference time, trigger context, etc.) */
    execution: ExecutionMetadata;
}

/**
 * DAG execution engine for workflow blocks.
 *
 * Before execution, the work node is pre-seeded in blockOutputs under
 * WORK_NODE_RESERVED_ID ('__WORK_NODE__'). Blocks that need the work node
 * reference this ID in their inputBlockIds (via '$node' in JSON configs).
 *
 * Executes blocks in topological order, resolving dependencies by reading
 * upstream block outputs. Handles special block types:
 * - FETCH_INPUT_REGISTER: reads a named variable from inputRegisters
 * - SET_INPUT_REGISTER: passes through and registers (via block.registerAs)
 * - FOREACH: iterates over an array, executing a sub-workflow per element.
 *   The element is injected under a virtual ID derived from the block's foreachItemRef.
 *   Nested FOREACH blocks propagate parent item refs to inner sub-contexts.
 * - IF: conditional branching, executes thenWorkflow or elseWorkflow based on predicate
 */
export default class WorkflowExecutionService {
    private readonly registry: AlgorithmRegistry;

    constructor(registry: AlgorithmRegistry) {
        this.registry = registry;
    }

    // ─────────────────────────────────────────────────────
    //  PUBLIC API
    // ─────────────────────────────────────────────────────

    /**
     * Executes a workflow DAG within the given context.
     * Blocks are executed in topological order (dependencies first).
     *
     * The work node is automatically pre-seeded in blockOutputs under
     * WORK_NODE_RESERVED_ID, so any block can reference it as an input
     * without needing an explicit CURRENT_NODE block.
     *
     * @param dag - The in-memory workflow DAG
     * @param context - The execution context (workNode, registers, outputs)
     */
    public async executeDAG(
        dag: IWorkflowDAG,
        context: WorkflowExecutionContext
    ): Promise<void> {
        // Pre-seed the work node so blocks can reference it directly
        context.blockOutputs.set(WORK_NODE_RESERVED_ID, context.workNode);

        const sorted = this.topologicalSort(dag.blocks);
        // 'stop' → fail-fast (abort on first error). 'continue' (default) → fault-isolated:
        // a failed block and its downstream cone are skipped, independent branches keep going.
        const stopOnError = context.execution?.errorPolicy === 'stop';

        // Block ids that produced nothing in THIS dag — failed, skipped, or held back by a
        // replay — used to skip their dependents. Under 'stop' only replay hold-backs land here
        // (an error throws), so their dependents are skipped under either policy.
        const unavailableIds = new Set<string>();

        for (const block of sorted) {
            // Skip a block whose input/order dependency (within this dag) produced nothing:
            // running it would just error on a missing input.
            const blockedBy = blockDependencyIds(block)
                .find((depId) => unavailableIds.has(depId));
            if (blockedBy !== undefined) {
                unavailableIds.add(block.id);
                this.recordFailure(context, block, { reason: 'skipped', blockedBy });
                continue;
            }

            try {
                const noOutput = await this.executeBlock(block, context);
                if (noOutput) {
                    unavailableIds.add(block.id);
                    this.recordFailure(context, block, noOutput);
                }
            } catch (error: any) {
                if (stopOnError) throw error; // fail-fast (opt-in)
                unavailableIds.add(block.id);
                const message = error instanceof Error ? error.message : String(error);
                this.recordFailure(context, block, { reason: 'error', error: message });
                // A replay reports its errors in its result; 72 runs would flood the log.
                if (!context.execution?.replay) {
                    console.error(`[Execution] ${message} — isolated; independent branches continue.`);
                }
            }
        }
    }

    /** Records a block failure/skip into the shared context sink (continue policy only). */
    private recordFailure(
        context: WorkflowExecutionContext,
        block: IWorkflowBlock,
        detail:
            | { reason: 'error'; error: string }
            | { reason: 'skipped'; blockedBy: string }
            | HeldBack
    ): void {
        if (!context.failures) return;
        context.failures.push({
            blockId: block.id,
            blockName: block.name,
            algorithmName: block.algorithmName,
            ...detail,
        });
    }

    /**
     * Executes a DAG and returns the output of a specific block.
     * Useful for workflows that produce a single result (e.g., worknode resolver).
     */
    public async executeDAGAndGetOutput(
        dag: IWorkflowDAG,
        context: WorkflowExecutionContext,
        outputBlockId: string
    ): Promise<unknown> {
        await this.executeDAG(dag, context);
        return context.blockOutputs.get(outputBlockId);
    }

    // ─────────────────────────────────────────────────────
    //  BLOCK EXECUTION
    // ─────────────────────────────────────────────────────

    /**
     * Runs one block. Returns why, when it gave nothing without failing: a replay or an execution
     * that writes nothing held it back (it did not run), or it is a MACRO whose output block gave nothing.
     */
    private async executeBlock(
        block: IWorkflowBlock,
        context: WorkflowExecutionContext
    ): Promise<NoOutput | undefined> {
        try {
            // Gather ordered inputs from upstream blocks
            const inputs = this.resolveInputs(block, context);

            // ── FETCH_INPUT_REGISTER (reads from inputRegisters) ──
            if (block.algorithmName === 'FETCH_INPUT_REGISTER') {
                this.executeFetchInputRegister(block, context);
                this.registerOutput(block, context);
                return;
            }

            // ── FOREACH / FILTER (iterate a sub-workflow over an array) ──
            if (isIterationBlock(block.algorithmName) && block.subWorkflow) {
                await this.executeIteration(block, inputs, context);
                this.registerOutput(block, context);
                return;
            }

            // ── IF (conditional branching) ──
            if (block.algorithmName === 'IF' && (block.thenWorkflow || block.elseWorkflow)) {
                await this.executeIf(block, inputs, context);
                this.registerOutput(block, context);
                return;
            }

            // ── MACRO (a workflow defined once, run in a scope of its own) ──
            if (block.algorithmName === MACRO_BLOCK_NAME) {
                return await this.executeMacro(block, inputs, context);
            }

            // ── Normal algorithm execution ──
            return await this.executeNormalBlock(block, inputs, context);
        } catch (error: any) {
            // Already tagged by a nested block (FOREACH/IF sub-workflow) — let it bubble
            // up unchanged so the message points at the innermost failing block.
            if (error && error[BLOCK_TAGGED]) throw error;
            const baseMessage = error instanceof Error ? error.message : String(error);
            const tagged: any = new Error(
                `Block "${block.name}" (${block.algorithmName}): ${baseMessage}`
            );
            tagged[BLOCK_TAGGED] = true;
            throw tagged;
        }
    }

    /**
     * Handles FETCH_INPUT_REGISTER: reads a named variable from inputRegisters.
     */
    private executeFetchInputRegister(
        block: IWorkflowBlock,
        context: WorkflowExecutionContext
    ): void {
        const registerName = block.parameters['registerName'] as string;
        if (!registerName) {
            throw new Error(
                `FETCH_INPUT_REGISTER block "${block.name}" is missing the registerName parameter`
            );
        }

        if (!context.inputRegisters.has(registerName)) {
            throw new Error(
                `Input register "${registerName}" not found (block: "${block.name}"). Available registers: ` +
                `[${[...context.inputRegisters.keys()].join(', ')}]`
            );
        }

        context.blockOutputs.set(
            block.id,
            context.inputRegisters.get(registerName)
        );
    }

    /**
     * Handles FOREACH and FILTER: runs the sub-workflow once per element of the array input,
     * each time with the element injected under the virtual ID derived from foreachItemRef.
     * Ancestor item refs are propagated into the sub-context so nested sub-workflows can read
     * any enclosing element.
     *
     * - FOREACH collects each iteration's designated output into an array (index-aligned with
     *   the input).
     * - FILTER reads each iteration's output as a boolean predicate and outputs the subset of
     *   input elements for which it was `true`, in input order. A predicate that never got a
     *   value (its block failed under the `continue` policy — already recorded in the
     *   failures sink) drops the element; any other non-boolean is a wiring error.
     */
    private async executeIteration(
        block: IWorkflowBlock,
        inputs: unknown[],
        context: WorkflowExecutionContext
    ): Promise<void> {
        const kind = block.algorithmName;
        if (!block.subWorkflow) {
            throw new Error(`${kind} block "${block.name}" has no subWorkflow defined`);
        }
        if (!block.foreachItemRef) {
            throw new Error(`${kind} block "${block.name}" is missing foreachItemRef`);
        }

        const inputArray = inputs[0];
        if (!Array.isArray(inputArray)) {
            throw new Error(
                `${kind} block "${block.name}" expects an array as its first input, ` +
                `got ${typeof inputArray}`
            );
        }

        const itemVirtualId = foreachItemVirtualId(block.foreachItemRef);
        const subWorkflow = block.subWorkflow;
        const concurrency = normalizeForeachConcurrency(block.foreachConcurrency);
        const trace = this.openTrace(context, block, subWorkflow.blocks.map((inner) => inner.name), inputArray.length);
        const maxRuns = traceMaxRuns(context.execution);
        let failedRunsKept = 0;

        // Dispatch the iterations per the block's concurrency (default SEQUENTIAL). Each
        // iteration runs in its own sub-context — a COPY of the parent block outputs plus the
        // current element — so a sub-block can read blocks computed before this block (outer
        // refs) and any ancestor item (the same inheritance IF branches get), while iterations
        // stay isolated from each other and from the parent. Results come back in input order
        // regardless of mode.
        const results = await runWithConcurrency(inputArray, concurrency, async (element, index) => {
            const step: SubWorkflowStep = { blockId: block.id, blockName: block.name, index, item: describeItem(element) };
            const subContext = this.createSubContext(context, step);
            subContext.blockOutputs.set(itemVirtualId, element);
            await this.executeDAG({ blocks: subWorkflow.blocks }, subContext);
            const failed = this.passFailuresUp(context, subContext, step);
            // Kept: the first runs, and as many again among those where a block failed.
            if (trace && (index < maxRuns || (failed && failedRunsKept++ < maxRuns))) {
                trace.runs.push(this.traceRun(subWorkflow.blocks, subContext, { index, item: element }));
            }
            return subContext.blockOutputs.get(subWorkflow.outputBlockId);
        });

        if (trace) {
            trace.runs.sort((a, b) => a.index - b.index);
            if (kind === 'FILTER') {
                for (const run of trace.runs) run.kept = results[run.index] === true;
            }
            if (trace.runs.length < trace.total) trace.omitted = trace.total - trace.runs.length;
        }

        if (kind === 'FILTER') {
            const kept: unknown[] = [];
            results.forEach((predicate, index) => {
                if (predicate === true) {
                    kept.push(inputArray[index]);
                } else if (predicate !== false && predicate !== undefined) {
                    throw new Error(
                        `FILTER block "${block.name}" expects its sub-workflow output to be a boolean ` +
                        `predicate, got ${describeValue(predicate)} for element ${index}`
                    );
                }
            });
            context.blockOutputs.set(block.id, kept);
            return;
        }

        context.blockOutputs.set(block.id, results);
    }

    /**
     * A child execution context for one run of a sub-workflow: same work node and execution
     * metadata, a copy of the registers and block outputs (so the child reads everything
     * computed so far without leaking its own outputs upward — an IF passes its branch's
     * registers back, see executeIf), and sinks of its own for its
     * failures (passed up by passFailuresUp, with the place) and, traced, its sub-workflows.
     */
    private createSubContext(context: WorkflowExecutionContext, step: SubWorkflowStep): WorkflowExecutionContext {
        return {
            workNode: context.workNode,
            inputRegisters: new Map(context.inputRegisters),
            blockOutputs: new Map(context.blockOutputs),
            execution: context.execution,
            failures: context.failures ? [] : undefined,
            subWorkflows: context.subWorkflows ? [] : undefined,
            notes: context.notes,
            place: [...(context.place ?? []), step],
            macroCall: context.macroCall,
        };
    }

    /**
     * Moves the failures of one run of a sub-workflow into the parent's sink, each with the run
     * added in front of its place (`within`). Returns whether the run had any.
     */
    private passFailuresUp(
        context: WorkflowExecutionContext,
        subContext: WorkflowExecutionContext,
        step: SubWorkflowStep
    ): boolean {
        const failures = subContext.failures;
        if (!failures?.length || !context.failures || failures === context.failures) return false;
        for (const failure of failures) {
            context.failures.push({ ...failure, within: [step, ...(failure.within ?? [])] });
        }
        return true;
    }

    /** A FOREACH / FILTER / IF's trace, added to the context's — when the execution is traced. */
    private openTrace(
        context: WorkflowExecutionContext,
        block: IWorkflowBlock,
        blocks: string[],
        total: number
    ): SubWorkflowTrace | undefined {
        if (!context.subWorkflows) return undefined;
        const trace: SubWorkflowTrace = {
            blockId: block.id,
            blockName: block.name,
            algorithmName: block.algorithmName,
            blocks,
            total,
            runs: [],
        };
        context.subWorkflows.push(trace);
        return trace;
    }

    /** One run of a sub-workflow, for its trace: what its blocks gave, and its own sub-workflows. */
    private traceRun(
        blocks: IWorkflowBlock[],
        subContext: WorkflowExecutionContext,
        run: Omit<SubWorkflowRun, 'outputs'>
    ): SubWorkflowRun {
        const outputs: Record<string, unknown> = {};
        for (const inner of blocks) {
            if (subContext.blockOutputs.has(inner.id)) outputs[inner.name] = subContext.blockOutputs.get(inner.id);
        }
        const traced: SubWorkflowRun = { ...run, outputs };
        if (subContext.subWorkflows?.length) traced.subWorkflows = subContext.subWorkflows;
        return traced;
    }

    /**
     * Handles IF: conditional branching with sub-workflows.
     *
     * inputs[0] = boolean predicate
     *
     * If predicate is true → executes thenWorkflow
     * If predicate is false → executes elseWorkflow (if defined, else output = undefined)
     *
     * IF sub-workflows inherit all parent block outputs (including FOREACH item refs),
     * so branches can reference any block computed before the IF block and any
     * ancestor FOREACH element. A register set in the branch (SET_INPUT_REGISTER) is kept
     * after the IF.
     */
    private async executeIf(
        block: IWorkflowBlock,
        inputs: unknown[],
        context: WorkflowExecutionContext
    ): Promise<void> {
        const predicate = inputs[0];
        if (typeof predicate !== 'boolean') {
            throw new Error(
                `IF block "${block.name}" expects a boolean as its first input, ` +
                `got ${typeof predicate}`
            );
        }

        // Pick the branch to execute
        const branchName = predicate ? 'then' : 'else';
        const branch = predicate ? block.thenWorkflow : block.elseWorkflow;
        const thenBlocks = (block.thenWorkflow?.blocks ?? []).map((inner) => inner.name);
        const elseBlocks = (block.elseWorkflow?.blocks ?? []).map((inner) => inner.name);
        const trace = this.openTrace(context, block, [...thenBlocks, ...elseBlocks], 1);
        if (trace) trace.branches = { then: thenBlocks, else: elseBlocks };

        if (!branch) {
            // No branch for this condition — output is undefined
            trace?.runs.push({ index: 0, branch: branchName, outputs: {} });
            context.blockOutputs.set(block.id, undefined);
            return;
        }

        // Branches run once but usually need the surrounding context
        const step: SubWorkflowStep = { blockId: block.id, blockName: block.name, index: 0, branch: branchName };
        const subContext = this.createSubContext(context, step);

        // Execute the branch sub-workflow
        await this.executeDAG(
            { blocks: branch.blocks },
            subContext
        );
        // The branch runs once: what it registered stays registered after the IF (unlike a
        // FOREACH iteration's, one per element, which stay in their iteration).
        for (const [name, value] of subContext.inputRegisters) context.inputRegisters.set(name, value);
        this.passFailuresUp(context, subContext, step);
        trace?.runs.push(this.traceRun(branch.blocks, subContext, { index: 0, branch: branchName }));

        // Collect the branch output
        const result = subContext.blockOutputs.get(branch.outputBlockId);
        context.blockOutputs.set(block.id, result);
    }

    /**
     * Handles MACRO: runs the blocks of the macro the block calls, as the macro is now (loaded with
     * the workflow, see WorkflowBlockManagerService.loadWorkflowDAG).
     *
     * The macro runs in a scope of its own: its blocks read its inputs (MACRO_INPUT, by name, from
     * what the block wired), its parameters (MACRO_PARAMETER, from the block's parameters — static
     * or given by a block) and the work node, never the blocks around the MACRO block. The output
     * of the macro's output block is the block's output.
     *
     * Failures inside are passed up with the macro as their place, like a FOREACH's. When the
     * output block gave nothing, so does the MACRO block: held back when a replay or an execution
     * that writes nothing held the output block (or a block before it), else skipped — and the
     * blocks that wait for it are skipped in turn.
     */
    private async executeMacro(
        block: IWorkflowBlock,
        inputs: unknown[],
        context: WorkflowExecutionContext
    ): Promise<NoOutput | undefined> {
        const call = block.macro;
        if (!call) throw new Error('the block names no macro');
        const macro = call.definition;
        if (!macro) throw new Error(call.error ?? `the macro "${call.name}" could not be loaded`);
        const depth = (context.place ?? []).filter((step) => step.macro !== undefined).length;
        if (depth >= MAX_MACRO_DEPTH) {
            throw new Error(`macros called from macros ${MAX_MACRO_DEPTH} deep — do they call each other in a cycle?`);
        }

        // What the block wired, by the name of the macro input it feeds. An input the macro no
        // longer has is not read by anything.
        const wired = new Map<string, unknown>();
        call.inputNames.forEach((name, slot) => {
            if (slot < inputs.length) wired.set(name, inputs[slot]);
        });
        const parameters = this.resolveParameters(block, macro.parameters, context);

        const step: SubWorkflowStep = { blockId: block.id, blockName: block.name, index: 0, macro: macro.name };
        const subContext: WorkflowExecutionContext = {
            workNode: context.workNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            execution: context.execution,
            // Always collected, even when the caller collects none (the `stop` policy): they say
            // why the output block gave nothing.
            failures: [],
            subWorkflows: context.subWorkflows ? [] : undefined,
            notes: context.notes,
            place: [...(context.place ?? []), step],
            macroCall: { macro: macro.name, caller: block.name, inputs: wired, parameters },
        };
        const trace = this.openTrace(context, block, macro.blocks.map((inner) => inner.name), 1);
        if (trace) trace.macro = macro.name;

        await this.executeDAG({ blocks: macro.blocks }, subContext);

        const inner = subContext.failures ?? [];
        this.passFailuresUp(context, subContext, step);
        trace?.runs.push(this.traceRun(macro.blocks, subContext, { index: 0 }));

        if (subContext.blockOutputs.has(macro.outputBlockId)) {
            context.blockOutputs.set(block.id, subContext.blockOutputs.get(macro.outputBlockId));
            return undefined;
        }
        // The output block gave nothing: say why, from the block that first gave nothing before it.
        const byId = new Map(inner.map((failure) => [failure.blockId, failure]));
        let cause = byId.get(macro.outputBlockId);
        const seen = new Set<string>();
        while (cause?.reason === 'skipped' && cause.blockedBy && !seen.has(cause.blockedBy) && byId.has(cause.blockedBy)) {
            seen.add(cause.blockedBy);
            cause = byId.get(cause.blockedBy);
        }
        if (cause?.reason === 'replay' && cause.replay) return { reason: 'replay', replay: cause.replay };
        if (cause?.reason === 'dryRun') {
            return {
                reason: 'dryRun',
                dryRun: {
                    behaviour: 'held',
                    input: compactValue(Object.fromEntries(wired), DRY_RUN_INPUT_LIMITS),
                    parameters: { ...parameters },
                },
            };
        }
        return { reason: 'skipped', blockedBy: cause?.blockId ?? macro.outputBlockId };
    }

    /**
     * Executes a normal (non-special) block by calling its algorithm from the registry.
     */
    private async executeNormalBlock(
        block: IWorkflowBlock,
        inputs: unknown[],
        context: WorkflowExecutionContext
    ): Promise<HeldBack | undefined> {
        const algorithm = this.registry.get(block.algorithmName);

        // Build the algorithm input:
        // - No inputs → empty array
        // - Single input → pass directly (algorithms expect single value or array)
        // - Multiple inputs → pass as array (algorithms like IF expect [payload, predicate])
        let algInput: any;
        if (inputs.length === 0) {
            algInput = [];
        } else if (inputs.length === 1) {
            algInput = inputs[0];
        } else {
            algInput = inputs;
        }

        // The static parameters, with those other blocks give (parameterInputs) in their place.
        const parameters = this.resolveParameters(block, algorithm.parameters, context);

        // A replay never runs a block that changes the present or acts outside, and an execution
        // that writes nothing never runs a block that writes: decided here, with the block's actual
        // input and parameters (an HTTP command can be wired: a GET reads, a POST acts).
        if (context.execution?.replay) {
            const behaviour = replayBehaviourOf(algorithm, parameters, algInput);
            if (behaviour && isHeldBackInReplay(behaviour, context.execution.replay.mode)) return { reason: 'replay', replay: behaviour };
        }
        if (context.execution?.dryRun) {
            const behaviour = dryRunBehaviourOf(algorithm, parameters, algInput);
            if (behaviour === 'held') {
                return {
                    reason: 'dryRun',
                    dryRun: {
                        behaviour,
                        input: compactValue(algInput, DRY_RUN_INPUT_LIMITS),
                        parameters: { ...parameters },
                    },
                };
            }
        }

        // Build algorithm run context
        const algContext: AlgorithmRunContext = {
            selfNode: context.workNode,
            execution: context.execution,
            inputCount: inputs.length,
            blockName: block.name,
            ...(context.place?.length ? { within: context.place } : {}),
            ...(context.macroCall ? { macro: context.macroCall } : {}),
            ...(context.notes ? { note: (note: BlockNote) => this.keepNote(context, block, note) } : {}),
        };

        let output: unknown;
        try {
            output = await algorithm.run(algInput, parameters, algContext);
        } catch (error: any) {
            const baseMessage = error instanceof Error ? error.message : String(error);
            const tagged: any = new Error(
                `Block "${block.name}" (${block.algorithmName}): ${baseMessage} ` +
                `[received input: ${describeValue(algInput)}]`
            );
            tagged[BLOCK_TAGGED] = true;
            throw tagged;
        }

        context.blockOutputs.set(block.id, output);
        this.registerOutput(block, context);
        return undefined;
    }

    /**
     * Keeps a block's note in the work node's sink — for a block inside a FOREACH / FILTER, as many
     * of its runs as the trace keeps of a FOREACH (the first ones).
     */
    private keepNote(context: WorkflowExecutionContext, block: IWorkflowBlock, note: BlockNote): void {
        const notes = context.notes;
        if (!notes) return;
        const kept = notes.filter((record) => record.blockName === block.name).length;
        if (kept >= Math.max(1, traceMaxRuns(context.execution))) return;
        notes.push({
            blockName: block.name,
            algorithmName: block.algorithmName,
            ...(context.place?.length ? { within: [...context.place] } : {}),
            ...note,
        });
    }

    /**
     * A block with `registerAs` stores its output under that name, for the blocks after it and
     * the execution workflow (FETCH_INPUT_REGISTER) — whatever the block, FOREACH / FILTER / IF
     * included.
     */
    private registerOutput(block: IWorkflowBlock, context: WorkflowExecutionContext): void {
        if (block.registerAs && context.blockOutputs.has(block.id)) {
            context.inputRegisters.set(block.registerAs, context.blockOutputs.get(block.id));
        }
    }

    // ─────────────────────────────────────────────────────
    //  INPUT RESOLUTION
    // ─────────────────────────────────────────────────────

    /**
     * The parameters a block runs with: its static ones, and for each parameter another block
     * gives (parameterBlockIds), that block's output converted to the parameter's type — unless
     * it is no value (null, undefined, blank), which leaves the static value.
     */
    private resolveParameters(
        block: IWorkflowBlock,
        declared: readonly IAlgorithmParameter[],
        context: WorkflowExecutionContext
    ): AlgorithmParams {
        const parameters = { ...(block.parameters ?? {}) } as AlgorithmParams;
        for (const [name, sourceId] of Object.entries(block.parameterBlockIds ?? {})) {
            if (!context.blockOutputs.has(sourceId)) {
                throw new Error(
                    `parameter "${name}" is given by block "${sourceId}", which has not run yet. ` +
                    'Check for missing dependencies or cycles.'
                );
            }
            const value = coerceParameterValue(
                context.blockOutputs.get(sourceId),
                declared.find((parameter) => parameter.name === name),
                name
            );
            if (value !== undefined) parameters[name] = value;
        }
        return parameters;
    }

    /**
     * Resolves the ordered inputs for a block from previously computed block outputs.
     */
    private resolveInputs(
        block: IWorkflowBlock,
        context: WorkflowExecutionContext
    ): unknown[] {
        return block.inputBlockIds.map((depId) => {
            if (!context.blockOutputs.has(depId)) {
                throw new Error(
                    `Block "${block.name}" (${block.algorithmName}) depends on block "${depId}" ` +
                    'which has not been executed yet. Check for missing dependencies or cycles.'
                );
            }
            return context.blockOutputs.get(depId);
        });
    }

    // ─────────────────────────────────────────────────────
    //  TOPOLOGICAL SORT
    // ─────────────────────────────────────────────────────

    /**
     * Topological sort of DAG blocks based on inputBlockIds dependencies.
     * Ensures that every block is executed after all of its dependencies.
     *
     * Uses iterative DFS with cycle detection.
     */
    private topologicalSort(blocks: IWorkflowBlock[]): IWorkflowBlock[] {
        const blockMap = new Map(blocks.map((b) => [b.id, b]));
        const visited = new Set<string>();
        const inProgress = new Set<string>(); // for cycle detection
        const sorted: IWorkflowBlock[] = [];

        const visit = (block: IWorkflowBlock): void => {
            if (visited.has(block.id)) return;

            if (inProgress.has(block.id)) {
                throw new Error(
                    `Cycle detected in workflow DAG at block "${block.name}" (${block.algorithmName})`
                );
            }

            inProgress.add(block.id);

            // Visit all predecessors first: data inputs AND order-only deps (`after`).
            // Both constrain ordering; only inputBlockIds carry data (see resolveInputs).
            const predecessors = blockDependencyIds(block);
            for (const depId of predecessors) {
                const dep = blockMap.get(depId);
                if (dep) {
                    visit(dep);
                }
                // If dep is not in blockMap, it may be from an outer scope (e.g., parent workflow)
                // or a virtual id ($node, FOREACH item) — both are already available, so skip.
            }

            inProgress.delete(block.id);
            visited.add(block.id);
            sorted.push(block);
        };

        for (const block of blocks) {
            visit(block);
        }

        return sorted;
    }
}
