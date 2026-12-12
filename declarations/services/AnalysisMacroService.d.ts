import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import AnalysisFactoryService from './AnalysisFactoryService';
import { IMacroCallProblem, IMacroConfigJSON, IMacroInfo, IMacroSignature, IMacroUsage } from '../interfaces/IMacroConfigJSON';
import { MacroCatalog } from './macroLibrary';
/** A macro the save refuses: its errors, as validateMacro gives them. */
export declare class MacroConfigError extends Error {
    readonly errors: string[];
    constructor(errors: string[]);
}
/** A macro that cannot be deleted because blocks call it: where from. */
export declare class MacroInUseError extends Error {
    readonly usage: IMacroUsage;
    constructor(name: string, usage: IMacroUsage);
}
/** What a change of a macro would do, before it is saved (checkMacroChange). */
export interface IMacroChangeCheck {
    /** What the save of the macro itself would refuse; [] when it would be saved. */
    errors: string[];
    /** The macro's signature once saved (absent when it is refused). */
    signature?: IMacroSignature;
    /**
     * The analyses and macros that call it and that the change would break: what a save of each
     * would then refuse (and what its runs would fail on). Empty: every call still fits.
     */
    broken: IMacroCallProblem[];
    /** How many analyses and macros call it. */
    callers: number;
}
/**
 * The macros of a BOS: workflows defined once (IMacroConfigJSON) and called by MACRO blocks from
 * any analysis or from other macros. A macro lives in the graph (see constants/analysisMacro): a
 * block that calls it keeps its id, and each run loads the macro as it then is — so saving a
 * macro changes what every block that calls it runs, with nothing to copy.
 */
export default class AnalysisMacroService {
    private readonly nodeManager;
    private readonly blockManager;
    private readonly factory;
    constructor(nodeManager: AnalyticNodeManagerService, blockManager: WorkflowBlockManagerService, factory: AnalysisFactoryService);
    /** The macros of the graph, by name: what a config's MACRO blocks are checked against. */
    getCatalog(graph: SpinalGraph<any>): Promise<MacroCatalog>;
    /** The macros of the graph, as a library lists them, by name. */
    listMacros(graph: SpinalGraph<any>): Promise<IMacroInfo[]>;
    /**
     * The macro node for a key: its server id, its id in the graph, or its name. Undefined when
     * the graph has no such macro.
     */
    findMacroNode(graph: SpinalGraph<any>, key: string | number): Promise<SpinalNode<any> | undefined>;
    /** A macro as the library lists it. */
    getMacroInfo(macroNode: SpinalNode<any>): Promise<IMacroInfo>;
    private infoOf;
    /**
     * A macro's config, read back from the graph: what createMacro / updateMacro take, with the
     * macros it calls under the names they have now.
     */
    getMacroConfig(macroNode: SpinalNode<any>): Promise<IMacroConfigJSON>;
    /** What keeps this config from being created as a macro of the graph; [] when it can be. */
    validateNewMacro(graph: SpinalGraph<any>, config: IMacroConfigJSON): Promise<string[]>;
    private errorsOf;
    /**
     * Creates a macro in the graph. Throws a MacroConfigError when the config is refused (its
     * blocks, its inputs, its output, a name already taken).
     */
    createMacro(graph: SpinalGraph<any>, config: IMacroConfigJSON): Promise<SpinalNode<any>>;
    /**
     * Saves a macro again: its blocks, its description, and its name when the config gives
     * another (the blocks that call it keep its id, so they follow). Every block that calls it runs
     * the new blocks at its next run. Throws a MacroConfigError when the config is refused — the
     * calls the change breaks do not refuse it: checkMacroChange lists them before.
     */
    updateMacro(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, config: IMacroConfigJSON): Promise<SpinalNode<any>>;
    /**
     * Writes again the signature of the macros that call the macro, directly or through others:
     * the type of their output and whether they write may come from it, and a block that calls
     * one of them is checked against that signature. Innermost first, each read from its blocks.
     */
    private refreshCallerSignatures;
    /**
     * Builds the macro's blocks in a new body, then makes it the macro's body and drops the old
     * one: a workflow loaded meanwhile reads a whole body, the old one or the new one. Writes the
     * macro's signature, the macros it calls and its revision.
     */
    private writeBody;
    /**
     * Deletes a macro. Refused (MacroInUseError) while blocks call it, unless `force`: the blocks
     * that call it then fail at their next run, saying the macro no longer exists.
     */
    deleteMacro(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, options?: {
        force?: boolean;
    }): Promise<void>;
    private assertMacro;
    /** The analysis nodes of the graph, each with its context. */
    private analysisNodes;
    /** The analyses and macros whose blocks call the macro directly. */
    getMacroUsage(graph: SpinalGraph<any>, macroNode: SpinalNode<any>): Promise<IMacroUsage>;
    private isActive;
    /** The macro and the macros that end up calling it, through any number of macros: their ids. */
    private macrosReaching;
    /**
     * Tells the organ that the analyses that run the macro — directly or through other macros —
     * and are bound on a change of value have changed: it binds them again at its next sync, on
     * what their COV block gives now. The others read the macro again at each run anyway.
     */
    private touchCallers;
    /**
     * What saving `config` in place of the macro would do: whether it would be saved, and the
     * analyses and macros that call it that it would break — an input it now requires that they do
     * not wire, a link whose type no longer fits, a parameter it now requires… What a call gives
     * to an input or a parameter the macro no longer has is not a problem: nothing reads it.
     * Reads only.
     */
    checkMacroChange(graph: SpinalGraph<any>, macroNode: SpinalNode<any>, config: IMacroConfigJSON): Promise<IMacroChangeCheck>;
}
