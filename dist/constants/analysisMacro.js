"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.isMacroInterfaceBlock = exports.isMacroBlock = exports.MACRO_PARAMETER_TYPES = exports.MACRO_INPUT_TYPES = exports.MAX_MACRO_DEPTH = exports.MACRO_PARAMETER_BLOCK_NAME = exports.MACRO_INPUT_BLOCK_NAME = exports.MACRO_BLOCK_NAME = exports.ANALYSIS_MACRO_BODY_NODE_NAME = exports.MACRO_TO_BODY_RELATION = exports.ANALYSIS_MACRO_BODY_NODE_TYPE = exports.MACRO_CONTEXT_TO_MACRO_RELATION = exports.ANALYSIS_MACRO_NODE_TYPE = exports.ANALYSIS_MACRO_CONTEXT_NAME = exports.ANALYSIS_MACRO_CONTEXT_TYPE = void 0;
exports.ANALYSIS_MACRO_CONTEXT_TYPE = 'analysisMacroContext';
/** The name of the context that holds the macros of a graph. */
exports.ANALYSIS_MACRO_CONTEXT_NAME = 'AnalysisMacros';
exports.ANALYSIS_MACRO_NODE_TYPE = 'analysisMacro';
exports.MACRO_CONTEXT_TO_MACRO_RELATION = 'has' + exports.ANALYSIS_MACRO_NODE_TYPE;
exports.ANALYSIS_MACRO_BODY_NODE_TYPE = 'analysisMacroBody';
exports.MACRO_TO_BODY_RELATION = 'has' + exports.ANALYSIS_MACRO_BODY_NODE_TYPE;
exports.ANALYSIS_MACRO_BODY_NODE_NAME = 'MacroBody';
/** The block that calls a macro. */
exports.MACRO_BLOCK_NAME = 'MACRO';
/** The blocks that, inside a macro, give what its caller wired (an input) or set (a parameter). */
exports.MACRO_INPUT_BLOCK_NAME = 'MACRO_INPUT';
exports.MACRO_PARAMETER_BLOCK_NAME = 'MACRO_PARAMETER';
/** Macros called from macros, at most: beyond, the run stops (a cycle the saves did not see). */
exports.MAX_MACRO_DEPTH = 16;
/** The types a macro's input can declare: the types the catalog's blocks give and take. */
exports.MACRO_INPUT_TYPES = [
    'any',
    'number',
    'string',
    'boolean',
    'SpinalNode',
    'SpinalNode[]',
    'SpinalDateValue[]',
    'object',
    'any[]',
];
/** The types a macro's parameter can declare: what a block's parameter can hold. */
exports.MACRO_PARAMETER_TYPES = ['string', 'number', 'boolean'];
function isMacroBlock(algorithmName) {
    return algorithmName === exports.MACRO_BLOCK_NAME;
}
exports.isMacroBlock = isMacroBlock;
/** MACRO_INPUT or MACRO_PARAMETER: a block that only means something inside a macro. */
function isMacroInterfaceBlock(algorithmName) {
    return algorithmName === exports.MACRO_INPUT_BLOCK_NAME || algorithmName === exports.MACRO_PARAMETER_BLOCK_NAME;
}
exports.isMacroInterfaceBlock = isMacroInterfaceBlock;
//# sourceMappingURL=analysisMacro.js.map