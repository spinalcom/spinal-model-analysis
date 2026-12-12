import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisFactoryService from './AnalysisFactoryService';
import AnalysisMacroService from './AnalysisMacroService';
import { AlgorithmRegistry } from '../algorithms/definitions/core';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { IMacroConfigJSON } from '../interfaces/IMacroConfigJSON';
/**
 * Taking an analysis from one BOS to another.
 *
 * An export is a bundle (IAnalysisExportBundle): the analysis's config, the macros it calls (and
 * those they call), what the config points at in the BOS it comes from — its anchor, the nodes
 * named by a server id, the contexts named in parameters: the bundle's "targets" — and, when the
 * builder gives it, its canvas layout with the notes written on it.
 *
 * An import points the targets again: a node of another BOS has another server id, and may be
 * elsewhere or missing. planImport reads a bundle against the BOS it would be imported in: the
 * nodes that match each target (found by the names along its path from a context), the macros
 * that exist there already, and what a save would refuse. importAnalysis then creates the macros
 * that are missing and the analysis, Inactive, on the nodes chosen.
 */
export declare const ANALYSIS_EXPORT_FORMAT = "spinal-analysis-export";
export declare const ANALYSIS_EXPORT_VERSION = 1;
/** A node as it stood in the BOS the bundle comes from: enough to find it again in another. */
export interface INodeDescription {
    serverId?: number;
    /** Its id in the graph: the same in a copy of the BOS. */
    staticId: string;
    name: string;
    type: string;
    /** Where it stands: in some of the contexts it belongs to, the nodes from the context down to it. */
    paths: {
        context: {
            name: string;
            type: string;
        };
        steps: {
            name: string;
            type: string;
        }[];
    }[];
}
/** A place of the bundle that holds a target: a parameter of a block, of the analysis or of a macro. */
export interface IExportTargetUse {
    /** The macro whose block it is; absent for a block of the analysis. */
    macro?: string;
    /** The analysis's workflow the block is in. */
    workflow?: 'worknodeResolver' | 'inputWorkflow' | 'executionWorkflow';
    /** The block: its ref, through the containers that hold it — ["Each", "subWorkflow", "Find"]. */
    path: string[];
    parameter: string;
}
export interface IExportTarget {
    /** Unique in the bundle: "anchor", "node:1234", "context:Spatial". */
    key: string;
    /** `anchor`: the node the analysis works from; `node`: a node named by its server id; `context`: a context named in a parameter. */
    kind: 'anchor' | 'node' | 'context';
    /** anchor, node: the node, as it stood. Absent when it could not be read at export. */
    node?: INodeDescription;
    /** context: its name — and its type, when the BOS had such a context. */
    name?: string;
    type?: string;
    /** node, context: the parameters that hold it. */
    uses: IExportTargetUse[];
}
export interface IAnalysisExportBundle {
    format: typeof ANALYSIS_EXPORT_FORMAT;
    version: number;
    /** The module that wrote it: an older one may not know all its blocks. */
    moduleVersion: string;
    exportedAt: string;
    /** The analysis, Inactive, without its id. Its anchorNodeId is the anchor's server id in the BOS it comes from. */
    analysis: IAnalysisConfigJSON;
    /** The macros it calls and those they call, each after the macros it calls. */
    macros: IMacroConfigJSON[];
    targets: IExportTarget[];
    /** What the builder keeps beside the config (its canvas layout, with the notes): carried as given. */
    layout?: unknown;
}
/** A node of the BOS a bundle is imported in that may be a target's. */
export interface IImportCandidate {
    serverId?: number;
    staticId: string;
    name: string;
    type: string;
    /** Where it stands, to read: "Spatial › Bâtiment › Étage 1". */
    path: string;
    /** `staticId`: the very node (a copy of the BOS); `path`: the same names from the same context down. */
    by: 'staticId' | 'path';
}
export interface IImportTargetPlan extends IExportTarget {
    /**
     * `matched`: one node (or the context) answers; `ambiguous`: several nodes do — one must be
     * chosen; `missing`: none does.
     */
    status: 'matched' | 'ambiguous' | 'missing';
    candidates: IImportCandidate[];
}
export interface IImportMacroPlan {
    name: string;
    /** `missing`: to create; `same`: the BOS has it with the same blocks; `different`: it has one of that name with other blocks. */
    status: 'missing' | 'same' | 'different';
    /**
     * What an import does with it unless told otherwise: create, reuse, or import under another
     * name — a `different` one, and a `same` one that calls a macro imported under another name
     * (reused, it would call this BOS's macro of that name, not the bundle's).
     */
    defaultAction: 'create' | 'reuse' | 'rename';
    /** same, renamed by default: the macros it calls that are imported under another name. */
    callsRenamed?: string[];
}
export interface IImportPlan {
    /** What keeps the bundle from being imported: not a bundle, a block this module does not know, a config a save refuses. */
    problems: string[];
    /** What to know before importing: a module older than the bundle's, a context that is missing here… */
    warnings: string[];
    analysisName: string;
    macros: IImportMacroPlan[];
    targets: IImportTargetPlan[];
    /** The contexts of this BOS, for a context that must be chosen. */
    contexts: {
        name: string;
        type: string;
    }[];
}
export type ImportMacroAction = 'reuse' | 'replace' | 'rename';
export interface ImportOptions {
    /** The analysis context to create the analysis in (created when it does not exist). */
    contextName: string;
    /** The name to give it. Default: the bundle's. */
    analysisName?: string;
    /**
     * What each target is here, by target key: a node (or its id in the graph, when
     * SpinalGraphService knows it) for `anchor` and `node`, a context name for `context`. A target
     * left out takes the plan's match when there is exactly one.
     */
    targets?: Record<string, SpinalNode<any> | string | null | undefined>;
    /**
     * What to do with a macro the BOS already has under that name with other blocks: `rename`
     * (default) imports the bundle's under another name and leaves the BOS's alone; `reuse` calls
     * the BOS's as it is; `replace` saves the bundle's over it — for every analysis that calls it.
     */
    macros?: Record<string, ImportMacroAction>;
    /**
     * Import though a target has no node: the analysis is created without its anchor, a node
     * parameter is left empty. Default false: such an import is refused.
     */
    allowUnresolved?: boolean;
}
export interface IImportResult {
    analysisNode: SpinalNode<any>;
    macros: {
        name: string;
        importedAs: string;
        action: 'created' | 'reused' | 'replaced' | 'renamed';
    }[];
    targets: {
        key: string;
        resolvedTo?: string;
    }[];
    warnings: string[];
    /** The bundle's layout, for the caller that keeps layouts (the builder). */
    layout?: unknown;
}
/** A bundle the import refuses: why. */
export declare class AnalysisImportError extends Error {
    readonly errors: string[];
    constructor(errors: string[]);
}
export default class AnalysisExportService {
    private readonly nodeManager;
    private readonly factory;
    private readonly macros;
    private readonly registry;
    constructor(nodeManager: AnalyticNodeManagerService, factory: AnalysisFactoryService, macros: AnalysisMacroService, registry: AlgorithmRegistry);
    /**
     * The analysis as a bundle to import in another BOS (or in this one, as a copy). `layout` is
     * carried as given — the builder's canvas layout. Reads only.
     */
    exportAnalysis(analysisNode: SpinalNode<any>, options?: {
        layout?: unknown;
        graph?: SpinalGraph<any>;
    }): Promise<IAnalysisExportBundle>;
    /** The nodes and contexts the parameters of the analysis's and the macros' blocks name, each once with its uses. */
    private parameterTargets;
    /** A node as an export keeps it: its ids, name, type, and its path in up to four of its contexts. */
    describeNode(node: SpinalNode<any>, contexts: SpinalNode<any>[]): Promise<INodeDescription>;
    /** The nodes from a context down to a node (the node last), following its parents in that context; undefined when it does not lead there. */
    private pathInContext;
    /** What is wrong with a bundle before it is even read against a BOS; [] when it is one. */
    private bundleProblems;
    /**
     * Reads a bundle against the BOS it would be imported in. Reads only: nothing is created.
     */
    planImport(bundle: IAnalysisExportBundle, graph: SpinalGraph<any>): Promise<IImportPlan>;
    private usesText;
    private candidateOf;
    /**
     * The nodes of this BOS that may be the node described: the node of the same id when this BOS
     * has it (a copy of the BOS it comes from), and the nodes reached by the same names and types
     * from a context of the same name. At most 20.
     */
    findCandidates(description: INodeDescription, contexts: SpinalNode<any>[]): Promise<IImportCandidate[]>;
    /**
     * Imports a bundle: creates the macros the BOS does not have, then the analysis — Inactive —
     * in the context named, its targets pointed at the nodes given (or the plan's one match).
     * Throws an AnalysisImportError when the plan has problems or a target has no node. What it
     * created is removed when the analysis cannot be created.
     */
    importAnalysis(bundle: IAnalysisExportBundle, graph: SpinalGraph<any>, options: ImportOptions): Promise<IImportResult>;
    /** Writes a target's new value where the bundle holds it; `undefined` empties the parameter. */
    private applyParameter;
}
