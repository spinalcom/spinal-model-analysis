import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { IWorkflowDAG } from '../interfaces/IWorkflowBlock';
import { BlockNote, AlgorithmRegistry, ExecutionMetadata, ReplayBehaviour, DryRunBehaviour, RunStep, MacroCallArguments } from '../algorithms/definitions/core';
/**
 * Reserved block ID that is always pre-seeded in blockOutputs with the context work node.
 * Blocks that need the work node can reference this in their inputBlockIds.
 * In JSON configs, use the special ref '$node' which maps to this ID.
 */
export declare const WORK_NODE_RESERVED_ID = "__WORK_NODE__";
/**
 * Prefix for virtual block IDs representing FOREACH iteration elements.
 * Each FOREACH's element is stored as `__ITEM_<itemRef>__` in blockOutputs.
 */
export declare const FOREACH_ITEM_PREFIX = "__ITEM_";
export declare const FOREACH_ITEM_SUFFIX = "__";
/**
 * Generates the virtual block ID for a FOREACH item ref.
 * Used in both the factory (to store in inputBlockIds) and the executor (to inject the element).
 */
export declare function foreachItemVirtualId(itemRef: string): string;
/**
 * Produces a short, bounded description of a runtime value for error messages —
 * enough to diagnose type mismatches (e.g. a register holding a model instead of
 * a node) without dumping large objects.
 */
export declare function describeValue(value: unknown): string;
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
    dryRun?: {
        behaviour: DryRunBehaviour;
        input: unknown;
        parameters: Record<string, unknown>;
    };
    /**
     * For a block inside a FOREACH / FILTER / IF: the runs it was in, outermost first — which
     * element of which loop, which branch. Absent for a block at the top of its workflow.
     */
    within?: SubWorkflowStep[];
}
/** One run of a sub-workflow, as a place: the FOREACH / FILTER element, or the IF branch. */
export type SubWorkflowStep = RunStep;
/** How small the input of a block held back by an execution that writes nothing is reported. */
export declare const DRY_RUN_INPUT_LIMITS: {
    maxArrayItems: number;
    maxStringChars: number;
    maxDepth: number;
};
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
    branches?: {
        then: string[];
        else: string[];
    };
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
export declare function describeItem(value: unknown): string;
/** Where a failure happened, for a log line: ` (in FE1 #3 « Salle 101 » › IF2 then)`, or ''. */
export declare function describeFailurePlace(failure: Pick<BlockFailure, 'within'>): string;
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
    private readonly registry;
    constructor(registry: AlgorithmRegistry);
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
    executeDAG(dag: IWorkflowDAG, context: WorkflowExecutionContext): Promise<void>;
    /** Records a block failure/skip into the shared context sink (continue policy only). */
    private recordFailure;
    /**
     * Executes a DAG and returns the output of a specific block.
     * Useful for workflows that produce a single result (e.g., worknode resolver).
     */
    executeDAGAndGetOutput(dag: IWorkflowDAG, context: WorkflowExecutionContext, outputBlockId: string): Promise<unknown>;
    /**
     * Runs one block. Returns why, when it gave nothing without failing: a replay or an execution
     * that writes nothing held it back (it did not run), or it is a MACRO whose output block gave nothing.
     */
    private executeBlock;
    /**
     * Handles FETCH_INPUT_REGISTER: reads a named variable from inputRegisters.
     */
    private executeFetchInputRegister;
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
    private executeIteration;
    /**
     * A child execution context for one run of a sub-workflow: same work node and execution
     * metadata, a copy of the registers and block outputs (so the child reads everything
     * computed so far without leaking its own outputs upward — an IF passes its branch's
     * registers back, see executeIf), and sinks of its own for its
     * failures (passed up by passFailuresUp, with the place) and, traced, its sub-workflows.
     */
    private createSubContext;
    /**
     * Moves the failures of one run of a sub-workflow into the parent's sink, each with the run
     * added in front of its place (`within`). Returns whether the run had any.
     */
    private passFailuresUp;
    /** A FOREACH / FILTER / IF's trace, added to the context's — when the execution is traced. */
    private openTrace;
    /** One run of a sub-workflow, for its trace: what its blocks gave, and its own sub-workflows. */
    private traceRun;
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
    private executeIf;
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
    private executeMacro;
    /**
     * Executes a normal (non-special) block by calling its algorithm from the registry.
     */
    private executeNormalBlock;
    /**
     * Keeps a block's note in the work node's sink — for a block inside a FOREACH / FILTER, as many
     * of its runs as the trace keeps of a FOREACH (the first ones).
     */
    private keepNote;
    /**
     * A block with `registerAs` stores its output under that name, for the blocks after it and
     * the execution workflow (FETCH_INPUT_REGISTER) — whatever the block, FOREACH / FILTER / IF
     * included.
     */
    private registerOutput;
    /**
     * The parameters a block runs with: its static ones, and for each parameter another block
     * gives (parameterBlockIds), that block's output converted to the parameter's type — unless
     * it is no value (null, undefined, blank), which leaves the static value.
     */
    private resolveParameters;
    /**
     * Resolves the ordered inputs for a block from previously computed block outputs.
     */
    private resolveInputs;
    /**
     * Topological sort of DAG blocks based on inputBlockIds dependencies.
     * Ensures that every block is executed after all of its dependencies.
     *
     * Uses iterative DFS with cycle detection.
     */
    private topologicalSort;
}
