import { IConcurrencyConfig } from './IAnalysisConfigJSON';
import { IAlgorithmParameter } from './IAlgorithmParameter';

/**
 * In-memory representation of a workflow block for the DAG execution engine.
 * Each block wraps an algorithm and defines its ordered dependencies (inputs from other blocks).
 *
 * Stored in the graph as a SpinalNode:
 * - The block's dependency blocks are its parents (via PARENT_TO_WORKFLOW_BLOCK_RELATION)
 * - The topmost (root) blocks have the workflow node as parent
 */
export interface IWorkflowBlock {
    /** The SpinalNode ID of this block */
    id: string;

    /**
     * Human-readable name for this block.
     * Set from the `ref` in the JSON config during creation.
     * Used for logging and debugging.
     */
    name: string;

    /** The algorithm name from the AlgorithmRegistry */
    algorithmName: string;

    /** Static parameters passed to the algorithm */
    parameters: Record<string, unknown>;

    /**
     * Ordered array of block IDs whose outputs feed into this block's inputs.
     * Position in the array = input slot index.
     * e.g., ['blockA_id', 'blockB_id'] means inputs[0] = A's output, inputs[1] = B's output.
     */
    inputBlockIds: string[];

    /**
     * Order-only dependencies: block IDs that must execute before this block but
     * whose outputs are NOT passed to it. Used to sequence side-effecting blocks
     * (declared via `after` in the JSON config). These widen the topological sort
     * but are ignored by input resolution. Always present (defaults to []).
     */
    orderBlockIds: string[];

    /**
     * Parameters given by other blocks (`parameterInputs` in the JSON config): parameter name →
     * ID of the block (or virtual ID: work node, FOREACH item) whose output is the value. Like
     * orderBlockIds, they order the block after their sources; their outputs are read as the
     * parameters' values (see WorkflowExecutionService.resolveParameters). Absent: none.
     */
    parameterBlockIds?: Record<string, string>;

    /**
     * Optional: register the output of this block as a named variable.
     * Used in the input workflow to define variables like 'I0', 'I1'
     * that can be read later in the execution workflow via FETCH_INPUT_REGISTER.
     */
    registerAs?: string;

    /**
     * For FOREACH / FILTER blocks only.
     * The name by which the current iteration element is referenced in the sub-workflow.
     * At runtime, the element is injected under a virtual ID derived from this name.
     */
    foreachItemRef?: string;

    /**
     * For FOREACH / FILTER blocks only.
     * Defines the sub-workflow DAG to execute for each element of the input array.
     */
    subWorkflow?: ISubWorkflow;

    /**
     * For FOREACH / FILTER blocks only.
     * How iteration elements are dispatched (SEQUENTIAL / BOUNDED / FULL). Absent → SEQUENTIAL.
     * Independent of the analysis-level work-node concurrency.
     */
    foreachConcurrency?: IConcurrencyConfig;

    /**
     * For IF blocks only.
     * Sub-workflow executed when the boolean predicate (inputs[0]) is true.
     */
    thenWorkflow?: ISubWorkflow;

    /**
     * For IF blocks only.
     * Sub-workflow executed when the boolean predicate (inputs[0]) is false.
     * If omitted and predicate is false, IF block output is undefined.
     */
    elseWorkflow?: ISubWorkflow;

    /** For MACRO blocks only: the macro the block calls, and how its inputs are wired. */
    macro?: IMacroCall;
}

/** What a MACRO block calls. */
export interface IMacroCall {
    /** The macro node's id. */
    id: string;
    /** The macro's name: the one it has now when it could be loaded, else the one it had at the save. */
    name: string;
    /**
     * The macro input each wired input feeds: `inputNames[i]` is the input that `inputBlockIds[i]`
     * gives. Wired by name, so a macro whose inputs change order is still fed as it was.
     */
    inputNames: string[];
    /** The macro as it is now, loaded with the DAG. Absent when it could not be: `error` says why. */
    definition?: ILoadedMacro;
    error?: string;
}

/** A macro in memory: its blocks, and the blocks that stand for its inputs and parameters. */
export interface ILoadedMacro {
    id: string;
    name: string;
    /** The revision loaded: the macro's last update. */
    revision: number;
    blocks: IWorkflowBlock[];
    /** The block whose output is the macro's output. */
    outputBlockId: string;
    /** The macro's inputs, as its MACRO_INPUT blocks declare them. */
    inputs: { name: string; required: boolean }[];
    /** The macro's parameters, as its MACRO_PARAMETER blocks declare them. */
    parameters: IAlgorithmParameter[];
}

/**
 * A sub-workflow embedded inside a FOREACH / FILTER or IF block.
 *
 * For FOREACH: at runtime, the current iteration element is injected under
 * a virtual ID derived from the FOREACH's foreachItemRef. Sub-workflow blocks
 * reference it by the itemRef name in their inputs.
 *
 * For nested FOREACH, parent item refs are propagated to inner sub-contexts,
 * so inner blocks can reference any ancestor's iteration element.
 */
export interface ISubWorkflow {
    /** All blocks in the sub-workflow */
    blocks: IWorkflowBlock[];

    /** The ID of the block whose output represents the sub-workflow's result */
    outputBlockId: string;
}

/**
 * Represents the complete in-memory DAG for a workflow
 * (worknode resolver, input workflow, or execution workflow).
 */
export interface IWorkflowDAG {
    blocks: IWorkflowBlock[];

    /**
     * The worknode resolver's output block, when its config names one (`outputRef`): its output is
     * the list of work nodes. Absent: the block that no other block depends on (see
     * resolverOutputBlock).
     */
    outputBlockId?: string;
}

/**
 * Every block a block waits for: its data inputs, its order-only dependencies and the blocks
 * that give its parameters.
 */
export function blockDependencyIds(block: Pick<IWorkflowBlock, 'inputBlockIds' | 'orderBlockIds' | 'parameterBlockIds'>): string[] {
    return [
        ...block.inputBlockIds,
        ...(block.orderBlockIds ?? []),
        ...Object.values(block.parameterBlockIds ?? {}),
    ];
}
