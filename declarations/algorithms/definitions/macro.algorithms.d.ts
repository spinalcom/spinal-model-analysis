import { AlgorithmDefinition } from './core';
/**
 * Macros: a workflow defined once in the BOS (AnalysisMacroService) and called by MACRO blocks.
 * MACRO is run by the DAG executor, which loads the macro with the workflow that calls it;
 * MACRO_INPUT and MACRO_PARAMETER, inside a macro, give what the caller wired and set.
 */
export declare const MACRO_ALGORITHMS: AlgorithmDefinition[];
