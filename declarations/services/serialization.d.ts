import type { AnalysisExecutionResult } from './AnalysisExecutionService';
/**
 * Converts a single block-output value into a JSON-safe form. Recurses into arrays and plain
 * objects (cycle-guarded) so nested nodes/models/handles are handled wherever they appear.
 */
export declare function serializeExecutionValue(value: unknown, seen?: WeakSet<object>): unknown;
/** How small compactValue makes a value. */
export interface CompactLimits {
    /** Elements kept of an array. */
    maxArrayItems: number;
    /** Characters kept of a text. */
    maxStringChars: number;
    /** Depth of nested objects kept. */
    maxDepth: number;
}
/**
 * A value made JSON-safe and small: texts and arrays shortened, deep objects cut. An array
 * shortened is given as `{ _truncatedArray: { length, items } }`, so a reader can still say how
 * long it was. `flags.values` turns true when anything was shortened.
 */
export declare function compactValue(value: unknown, limits: CompactLimits, depth?: number, flags?: {
    values: boolean;
}): unknown;
/**
 * Serializes a full AnalysisExecutionResult into a JSON-safe object, ready for res.json().
 * Per work node, its inputRegisters and executionOutputs are passed through
 * serializeExecutionValue — and, traced, the elements and outputs of its sub-workflows.
 */
export declare function serializeExecutionResult(result: AnalysisExecutionResult): {
    results: {
        subWorkflows?: unknown[] | undefined;
        inputRegisters: Record<string, unknown> | undefined;
        executionOutputs: Record<string, unknown> | undefined;
        workNodeId: string;
        workNodeName: string;
        success: boolean;
        error?: string | undefined;
        blockFailures?: import("./WorkflowExecutionService").BlockFailure[] | undefined;
        blockNotes?: import("./WorkflowExecutionService").BlockNoteRecord[] | undefined;
    }[];
    analysisName: string;
    referenceTime: number;
    trigger?: {
        id?: string | undefined;
        type?: string | undefined;
        inputRegister?: string | undefined;
        threshold?: number | undefined;
    } | undefined;
    totalWorkNodes: number;
    effects?: import("..").RunEffects | undefined;
    dryRun?: {
        writes: import("..").DryRunWrite[];
        omittedWrites?: number | undefined;
    } | undefined;
};
