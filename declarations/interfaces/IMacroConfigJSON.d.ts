import { IAlgorithmParameter } from './IAlgorithmParameter';
import { IBlockConfigJSON } from './IAnalysisConfigJSON';
/**
 * A macro: a workflow defined once in the BOS and called by MACRO blocks — from any analysis, in
 * its resolver or its execution workflow, inside a FOREACH / FILTER / IF, or from another macro.
 * Changing a macro changes what every block that calls it runs, at their next run.
 *
 * Its interface is read from its own blocks:
 * - each MACRO_INPUT block (at the top level of `blocks`) is an input the caller wires, by its
 *   `name` parameter — it gives, inside the macro, what the caller wired;
 * - each MACRO_PARAMETER block is a parameter the caller sets (or has a block give), by its `name`;
 * - `outputRef` names the block whose output is the MACRO block's output.
 *
 * Example — the days left before a filter is clogged:
 * ```json
 * {
 *   "name": "Jours avant colmatage",
 *   "description": "Jours restants avant que la perte de charge du filtre atteigne le seuil.",
 *   "outputRef": "Jours",
 *   "blocks": [
 *     { "ref": "Capteur", "algorithmName": "MACRO_INPUT", "parameters": { "name": "Perte de charge", "type": "SpinalNode" } },
 *     { "ref": "Seuil", "algorithmName": "MACRO_PARAMETER", "parameters": { "name": "seuil", "type": "number", "default": "250" } },
 *     { "ref": "Série", "algorithmName": "GET_ENDPOINT_TIMESERIES", "inputs": ["Capteur"], "parameters": { "lastHours": 720 } },
 *     { "ref": "Jours", "algorithmName": "TIMESERIES_TIME_TO_THRESHOLD", "inputs": ["Série"], "parameterInputs": { "threshold": "Seuil" } }
 *   ]
 * }
 * ```
 * called by:
 * ```json
 * { "ref": "Colmatage G4", "algorithmName": "MACRO", "macro": "Jours avant colmatage",
 *   "macroInputs": { "Perte de charge": "Filtre G4" }, "parameters": { "seuil": 300 } }
 * ```
 */
export interface IMacroConfigJSON {
    /** The macro's name, unique in the BOS: what a MACRO block names (`macro`). */
    name: string;
    /** What the macro does, shown where it is chosen. */
    description?: string;
    /** The macro's blocks. Inside, '$node' is the work node of the analysis that calls it. */
    blocks: IBlockConfigJSON[];
    /**
     * The ref of the top-level block whose output is the macro's output. Needed when several
     * blocks are used by no other block; without it, the one block that no other uses.
     */
    outputRef?: string;
}
/** An input of a macro, as its MACRO_INPUT block declares it. */
export interface IMacroInput {
    /** What a MACRO block wires it by (`macroInputs`). */
    name: string;
    /** The type it takes (one of MACRO_INPUT_TYPES; "any" when not given). */
    type: string;
    description: string;
    /** False when the macro runs without it (its MACRO_INPUT then gives nothing). */
    required: boolean;
}
/**
 * What a macro looks like from outside — what a MACRO block that calls it is checked against, and
 * what a builder draws: a block with these inputs, parameters and output type.
 */
export interface IMacroSignature {
    name: string;
    description: string;
    /** In the order a builder lists them: by their MACRO_INPUT's `position`, then as declared. */
    inputs: IMacroInput[];
    parameters: IAlgorithmParameter[];
    /** The output type of the macro's output block ("any" when it cannot be told). */
    outputType: string;
    /**
     * Whether a block of the macro (or of a macro it calls) writes or acts outside: such a block
     * does not run in a simulation, a dry run or the binding of a COV trigger.
     */
    writes: boolean;
    /** The macros its blocks call directly, by name. */
    uses: string[];
}
/** A macro as the library lists it: its signature, and where it stands in the BOS. */
export interface IMacroInfo extends IMacroSignature {
    /** The macro node's server id (absent until the hub has given it one). */
    id?: number;
    /** The macro node's id in the graph: what the blocks that call it keep. */
    staticId: string;
    /** When it was last saved (ms epoch). */
    lastUpdate: number;
    /** How many blocks it holds, those inside its FOREACH / FILTER / IF included. */
    blockCount: number;
}
/** Where a macro is called from. */
export interface IMacroUsage {
    analyses: {
        analysisId?: number;
        analysisName: string;
        contextId?: number;
        contextName: string;
        active: boolean;
    }[];
    /** The macros whose blocks call it directly. */
    macros: {
        id?: number;
        name: string;
    }[];
}
/** An analysis or a macro that calls a macro, and what a change of that macro would break in it. */
export interface IMacroCallProblem {
    /** The analysis — or the macro (`macroName`). */
    analysisId?: number;
    analysisName?: string;
    contextName?: string;
    macroName?: string;
    active?: boolean;
    /** What a save of that analysis (or macro) would then refuse, as validateConfig says it — each names its block. */
    problems: string[];
}
