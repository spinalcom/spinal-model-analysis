import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import { IMacroSignature } from '../interfaces/IMacroConfigJSON';
/**
 * The macros of a graph, as the graph holds them: where they are, how a MACRO block finds the one
 * it calls, and what each looks like from outside (its signature). Read by the save (the factory
 * checks a MACRO block against the macro's signature), by the load (the block manager loads the
 * macro's blocks with the workflow that calls it) and by AnalysisMacroService, which writes them.
 */
/** The macros a config is checked against, by name: what validateConfig and the build take. */
export type MacroCatalog = Map<string, IMacroCatalogEntry>;
export interface IMacroCatalogEntry {
    /** The macro node's id: what a block that calls the macro keeps. */
    id: string;
    signature: IMacroSignature;
}
/** The context that holds the macros of a graph, when it has one. */
export declare function getMacroContext(graph: SpinalGraph<any>): Promise<SpinalNode<any> | undefined>;
/** The context that holds the macros of a graph, created at the first macro. */
export declare function getOrCreateMacroContext(graph: SpinalGraph<any>): Promise<SpinalNode<any>>;
/** A macro node that is still a macro of its graph (a deleted one is marked, see markMacroDeleted). */
export declare function isLiveMacroNode(node: SpinalNode<any> | undefined | null): node is SpinalNode<any>;
/**
 * Marks a macro node as deleted: a process that still knows the node (this one, or the organ, which
 * found it by its id) then reads it as gone, like a process that looks for it in the graph.
 */
export declare function markMacroDeleted(macroNode: SpinalNode<any>): void;
/** The macro nodes of a graph. */
export declare function getMacroNodes(graph: SpinalGraph<any>): Promise<SpinalNode<any>[]>;
/** The graphs a node hangs from: its parents, theirs, and so on up to the graphs. */
export declare function graphsOf(node: SpinalNode<any>, maxDepth?: number): Promise<SpinalGraph<any>[]>;
/** The graph this process works on, when it said so (SpinalGraphService.setGraph — the organ does). */
export declare function processGraph(): SpinalGraph<any> | undefined;
/**
 * The macro node a block calls, by the id the block keeps: the node when this process knows it,
 * else looked for in the macros of the graphs `hint` hangs from (the workflow that calls it), then
 * of the process's graph. Undefined when it is gone.
 */
export declare function resolveMacroNode(macroId: string, hint?: SpinalGraph<any> | SpinalNode<any>): Promise<SpinalNode<any> | undefined>;
/** What a macro node says of its macro from outside (written at each save); undefined when unreadable. */
export declare function readMacroSignature(macroNode: SpinalNode<any>): IMacroSignature | undefined;
/**
 * The macros of the graph (or of the graphs a node hangs from — an analysis, its context), by
 * name. `uses` is read again from the ids each macro keeps, so a renamed macro is under its new
 * name in the macros that call it.
 */
export declare function loadMacroCatalog(from: SpinalGraph<any> | SpinalNode<any> | undefined): Promise<MacroCatalog>;
/** The ids of the macros a node's blocks call directly — an analysis node, or a macro node. */
export declare function readUsedMacroIds(node: SpinalNode<any>): string[];
/** Keeps, on an analysis node or a macro node, the ids of the macros its blocks call directly. */
export declare function writeUsedMacroIds(node: SpinalNode<any>, ids: string[]): void;
/** The body a macro runs now: the one of its latest revision (an update swaps bodies, see AnalysisMacroService). */
export declare function currentMacroBody(macroNode: SpinalNode<any>): Promise<SpinalNode<any> | undefined>;
