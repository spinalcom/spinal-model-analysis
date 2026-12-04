import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { IWorkflowDAG } from '../interfaces/IWorkflowBlock';
import { AlgorithmRegistry, ExecutionMetadata, ReplayBehaviour } from '../algorithms/definitions/core';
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
 * Runtime context for workflow DAG execution.
 * Carries the current work node, named input registers, and cached block outputs.
 */
/**
 * A block that did not produce a value — it threw (`reason: 'error'`, collected under the
 * `continue` policy), it was skipped because a dependency produced nothing (`reason: 'skipped'`),
 * or a replay held it back because it changes the present or acts outside (`reason: 'replay'`).
 * Collected so the caller can report per-output failures instead of aborting the whole run.
 */
export interface BlockFailure {
    blockId: string;
    blockName: string;
    algorithmName: string;
    reason: 'error' | 'skipped' | 'replay';
    /** The error message (for `reason: 'error'`). */
    error?: string;
    /** The failed/skipped block id this one depended on (for `reason: 'skipped'`). */
    blockedBy?: string;
    /** What the block does, that kept it from running in the replay (for `reason: 'replay'`). */
    replay?: ReplayBehaviour;
}
export interface WorkflowExecutionContext {
    /** The current work node being processed */
    workNode: SpinalNode<any>;
    /**
     * Sink for block failures under the `continue` error policy (shared by reference across
     * a work node's input/execution workflows and their FOREACH/IF sub-contexts). Absent for
     * `stop`-policy runs, which abort on the first error instead of collecting.
     */
    failures?: BlockFailure[];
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
    /** Runs one block. Returns what it does when a replay held it back (it did not run). */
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
     * A child execution context for a sub-workflow: same work node and execution metadata,
     * a copy of the registers and block outputs (so the child reads everything computed so
     * far without leaking its own outputs upward), and the shared failures sink.
     */
    private createSubContext;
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
     * ancestor FOREACH element.
     */
    private executeIf;
    /**
     * Executes a normal (non-special) block by calling its algorithm from the registry.
     */
    private executeNormalBlock;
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
