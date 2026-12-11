/**
 * Constants for macros: sub-workflows defined once in the BOS and called from any analysis (or from
 * another macro) by a MACRO block.
 *
 * Graph structure:
 *
 *   MacroContext (analysisMacroContext, one per graph)
 *     └─ Macro (analysisMacro)             info: description, signature (JSON), usedMacros (JSON), lastUpdate
 *          └─ Body (analysisMacroBody)     info: revision, outputBlockId — the workflow node of the macro's blocks
 *               └─ blocks…                 like the blocks of an analysis's workflow
 *
 * An update builds a new body beside the old one, then swaps them: a run that starts meanwhile
 * reads a whole body, the old one or the new one.
 */
export declare const ANALYSIS_MACRO_CONTEXT_TYPE = "analysisMacroContext";
/** The name of the context that holds the macros of a graph. */
export declare const ANALYSIS_MACRO_CONTEXT_NAME = "AnalysisMacros";
export declare const ANALYSIS_MACRO_NODE_TYPE = "analysisMacro";
export declare const MACRO_CONTEXT_TO_MACRO_RELATION: string;
export declare const ANALYSIS_MACRO_BODY_NODE_TYPE = "analysisMacroBody";
export declare const MACRO_TO_BODY_RELATION: string;
export declare const ANALYSIS_MACRO_BODY_NODE_NAME = "MacroBody";
/** The block that calls a macro. */
export declare const MACRO_BLOCK_NAME = "MACRO";
/** The blocks that, inside a macro, give what its caller wired (an input) or set (a parameter). */
export declare const MACRO_INPUT_BLOCK_NAME = "MACRO_INPUT";
export declare const MACRO_PARAMETER_BLOCK_NAME = "MACRO_PARAMETER";
/** Macros called from macros, at most: beyond, the run stops (a cycle the saves did not see). */
export declare const MAX_MACRO_DEPTH = 16;
/** The types a macro's input can declare: the types the catalog's blocks give and take. */
export declare const MACRO_INPUT_TYPES: readonly ["any", "number", "string", "boolean", "SpinalNode", "SpinalNode[]", "SpinalDateValue[]", "object", "any[]"];
/** The types a macro's parameter can declare: what a block's parameter can hold. */
export declare const MACRO_PARAMETER_TYPES: readonly ["string", "number", "boolean"];
export declare function isMacroBlock(algorithmName: unknown): boolean;
/** MACRO_INPUT or MACRO_PARAMETER: a block that only means something inside a macro. */
export declare function isMacroInterfaceBlock(algorithmName: unknown): boolean;
