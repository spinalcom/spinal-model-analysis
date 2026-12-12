/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalGraph, SpinalGraphService, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisFactoryService, { calledMacroNames, resolverLeaves } from './AnalysisFactoryService';
import AnalysisMacroService from './AnalysisMacroService';
import { AlgorithmRegistry } from '../algorithms/definitions/core';
import { loadByServerId } from '../algorithms/definitions/node.algorithms';
import { IAnalysisConfigJSON, IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { IMacroConfigJSON } from '../interfaces/IMacroConfigJSON';
import { ANCHOR_NODE_TO_LINKED_NODE_RELATION } from '../constants/analysisAnchor';
import { ANALYSIS_MACRO_CONTEXT_TYPE, isMacroBlock } from '../constants/analysisMacro';
import { ANALYSIS_CONTEXT_NODE_TYPE } from '../constants/analysisContext';
import { MacroCatalog, graphsOf, loadMacroCatalog } from './macroLibrary';
import { VERSION } from '../version';
import { logMessage } from './utils';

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

export const ANALYSIS_EXPORT_FORMAT = 'spinal-analysis-export';
export const ANALYSIS_EXPORT_VERSION = 1;

/** A node as it stood in the BOS the bundle comes from: enough to find it again in another. */
export interface INodeDescription {
    serverId?: number;
    /** Its id in the graph: the same in a copy of the BOS. */
    staticId: string;
    name: string;
    type: string;
    /** Where it stands: in some of the contexts it belongs to, the nodes from the context down to it. */
    paths: { context: { name: string; type: string }; steps: { name: string; type: string }[] }[];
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
    contexts: { name: string; type: string }[];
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
    macros: { name: string; importedAs: string; action: 'created' | 'reused' | 'replaced' | 'renamed' }[];
    targets: { key: string; resolvedTo?: string }[];
    warnings: string[];
    /** The bundle's layout, for the caller that keeps layouts (the builder). */
    layout?: unknown;
}

/** A bundle the import refuses: why. */
export class AnalysisImportError extends Error {
    public readonly errors: string[];

    constructor(errors: string[]) {
        super(`The analysis cannot be imported:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'AnalysisImportError';
        this.errors = errors;
    }
}

const SUB_WORKFLOWS = ['subWorkflow', 'thenWorkflow', 'elseWorkflow'] as const;
const WORKFLOWS = ['worknodeResolver', 'inputWorkflow', 'executionWorkflow'] as const;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const isBlank = (value: unknown): boolean => value === undefined || value === null || String(value).trim() === '';

/** Every block of a list, those inside FOREACH / FILTER / IF included, each with its path. */
function walkBlocks(blocks: IBlockConfigJSON[] | undefined, visit: (block: IBlockConfigJSON, path: string[]) => void, prefix: string[] = []): void {
    for (const block of Array.isArray(blocks) ? blocks : []) {
        if (!block || typeof block.ref !== 'string') continue;
        const path = [...prefix, block.ref];
        visit(block, path);
        for (const slot of SUB_WORKFLOWS) walkBlocks(block[slot]?.blocks, visit, [...path, slot]);
    }
}

/** The block a path names (see IExportTargetUse.path). */
function blockAt(blocks: IBlockConfigJSON[] | undefined, path: string[]): IBlockConfigJSON | undefined {
    let list = blocks;
    let found: IBlockConfigJSON | undefined;
    for (let index = 0; index < path.length; index += 2) {
        found = (Array.isArray(list) ? list : []).find((block) => block?.ref === path[index]);
        if (!found) return undefined;
        const slot = path[index + 1] as (typeof SUB_WORKFLOWS)[number] | undefined;
        list = slot ? found[slot]?.blocks : undefined;
    }
    return found;
}

/** The macros, each after the macros it calls (those of the list). Undefined when they call each other in a cycle. */
function inCallOrder(macros: IMacroConfigJSON[]): IMacroConfigJSON[] | undefined {
    const byName = new Map(macros.map((macro) => [macro.name, macro]));
    const ordered: IMacroConfigJSON[] = [];
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (macro: IMacroConfigJSON): boolean => {
        if (state.get(macro.name) === 'done') return true;
        if (state.get(macro.name) === 'visiting') return false;
        state.set(macro.name, 'visiting');
        for (const called of calledMacroNames(macro.blocks)) {
            const inner = byName.get(called);
            if (inner && !visit(inner)) return false;
        }
        state.set(macro.name, 'done');
        ordered.push(macro);
        return true;
    };
    for (const macro of macros) if (!visit(macro)) return undefined;
    return ordered;
}

/** A macro's blocks and output in one text, the same for two macros that run the same. */
function macroFingerprint(macro: IMacroConfigJSON, effectiveOutput: string | undefined): string {
    const sorted = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(sorted);
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.keys(value as object).sort().map((key) => [key, sorted((value as any)[key])]));
        }
        return value;
    };
    const blocks = [...(macro.blocks ?? [])].sort((a, b) => String(a?.ref).localeCompare(String(b?.ref)));
    return JSON.stringify(sorted({ outputRef: effectiveOutput ?? '', blocks }));
}

/** The blocks, the calls to the renamed macros naming them by their new name. */
function renameCalls(blocks: IBlockConfigJSON[], renames: Map<string, string>): IBlockConfigJSON[] {
    return (blocks ?? []).map((block) => {
        const copy: IBlockConfigJSON = { ...block };
        if (isMacroBlock(block.algorithmName) && typeof block.macro === 'string' && renames.has(block.macro.trim())) {
            copy.macro = renames.get(block.macro.trim());
        }
        for (const slot of SUB_WORKFLOWS) {
            const sub = block[slot];
            if (sub && Array.isArray(sub.blocks)) copy[slot] = { ...sub, blocks: renameCalls(sub.blocks, renames) };
        }
        return copy;
    });
}

const isNode = (value: unknown): value is SpinalNode<any> =>
    !!value && typeof value === 'object' && typeof (value as any).getId === 'function' && 'info' in (value as any);

export default class AnalysisExportService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly factory: AnalysisFactoryService;
    private readonly macros: AnalysisMacroService;
    private readonly registry: AlgorithmRegistry;

    constructor(
        nodeManager: AnalyticNodeManagerService,
        factory: AnalysisFactoryService,
        macros: AnalysisMacroService,
        registry: AlgorithmRegistry
    ) {
        this.nodeManager = nodeManager;
        this.factory = factory;
        this.macros = macros;
        this.registry = registry;
    }

    // ─────────────────────────────────────────────────────
    //  EXPORT
    // ─────────────────────────────────────────────────────

    /**
     * The analysis as a bundle to import in another BOS (or in this one, as a copy). `layout` is
     * carried as given — the builder's canvas layout. Reads only.
     */
    public async exportAnalysis(
        analysisNode: SpinalNode<any>,
        options: { layout?: unknown; graph?: SpinalGraph<any> } = {}
    ): Promise<IAnalysisExportBundle> {
        SpinalGraphService._addNode(analysisNode);
        const graph = options.graph ?? (await graphsOf(analysisNode))[0];
        const config = await this.nodeManager.getAnalyticDetails(analysisNode);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { analysisId, ...analysis } = config;
        analysis.status = 'Inactive';

        // The macros it calls, and those they call.
        const catalog = await loadMacroCatalog(graph ?? analysisNode);
        const macros: IMacroConfigJSON[] = [];
        const pending = WORKFLOWS.flatMap((workflow) => calledMacroNames(analysis[workflow]?.blocks));
        const seen = new Set<string>();
        while (pending.length > 0) {
            const name = pending.shift()!;
            if (seen.has(name)) continue;
            seen.add(name);
            const macroNode = graph ? await this.macros.findMacroNode(graph, catalog.get(name)?.id ?? name) : undefined;
            if (!macroNode) continue; // a call to a macro that is gone: the import says the macro is unknown
            const macro = await this.macros.getMacroConfig(macroNode);
            macros.push(macro);
            pending.push(...calledMacroNames(macro.blocks));
        }

        const targets: IExportTarget[] = [];
        const contexts = graph ? await graph.getChildren() : [];
        const anchorNode = await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
        const [anchorTarget] = await anchorNode.getChildren(ANCHOR_NODE_TO_LINKED_NODE_RELATION);
        if (anchorTarget) {
            targets.push({ key: 'anchor', kind: 'anchor', node: await this.describeNode(anchorTarget, contexts), uses: [] });
        }
        targets.push(...(await this.parameterTargets(analysis, macros, contexts)));

        return {
            format: ANALYSIS_EXPORT_FORMAT,
            version: ANALYSIS_EXPORT_VERSION,
            moduleVersion: VERSION,
            exportedAt: new Date().toISOString(),
            analysis,
            macros: inCallOrder(macros) ?? macros,
            targets,
            ...(options.layout !== undefined ? { layout: options.layout } : {}),
        };
    }

    /** The nodes and contexts the parameters of the analysis's and the macros' blocks name, each once with its uses. */
    private async parameterTargets(
        analysis: IAnalysisConfigJSON,
        macros: IMacroConfigJSON[],
        contexts: SpinalNode<any>[]
    ): Promise<IExportTarget[]> {
        const byKey = new Map<string, IExportTarget>();
        const serverIds = new Map<string, number>();
        const collect = (blocks: IBlockConfigJSON[] | undefined, where: Pick<IExportTargetUse, 'macro' | 'workflow'>) => {
            walkBlocks(blocks, (block, path) => {
                if (!this.registry.has(block.algorithmName)) return;
                for (const parameter of this.registry.get(block.algorithmName).parameters) {
                    const value = block.parameters?.[parameter.name];
                    if (isBlank(value)) continue;
                    let key: string | undefined;
                    if (parameter.format === 'serverId' && Number.isFinite(Number(value))) {
                        key = `node:${Number(value)}`;
                        serverIds.set(key, Number(value));
                        if (!byKey.has(key)) byKey.set(key, { key, kind: 'node', uses: [] });
                    } else if (parameter.format === 'contextName') {
                        const name = String(value).trim();
                        key = `context:${name}`;
                        if (!byKey.has(key)) {
                            const context = contexts.find((candidate) => candidate.getName().get() === name);
                            byKey.set(key, { key, kind: 'context', name, ...(context ? { type: context.getType().get() } : {}), uses: [] });
                        }
                    }
                    if (key) byKey.get(key)!.uses.push({ ...where, path, parameter: parameter.name });
                }
            });
        };
        for (const workflow of WORKFLOWS) collect(analysis[workflow]?.blocks, { workflow });
        for (const macro of macros) collect(macro.blocks, { macro: macro.name });

        for (const [key, serverId] of serverIds) {
            try {
                const node = await loadByServerId(serverId);
                if (isNode(node)) byKey.get(key)!.node = await this.describeNode(node, contexts);
            } catch {
                /* a node that cannot be loaded is exported by its id alone: the import asks for it */
            }
        }
        return [...byKey.values()];
    }

    /** A node as an export keeps it: its ids, name, type, and its path in up to four of its contexts. */
    public async describeNode(node: SpinalNode<any>, contexts: SpinalNode<any>[]): Promise<INodeDescription> {
        const description: INodeDescription = {
            ...(node._server_id !== undefined ? { serverId: node._server_id } : {}),
            staticId: node.getId().get(),
            name: node.getName().get(),
            type: node.getType().get(),
            paths: [],
        };
        const own = contexts.find((context) => context.getId().get() === description.staticId);
        if (own) {
            description.paths.push({ context: { name: own.getName().get(), type: own.getType().get() }, steps: [] });
            return description;
        }
        const contextIds: string[] = typeof node.getContextIds === 'function' ? node.getContextIds() : [];
        for (const context of contexts) {
            if (description.paths.length >= 4) break;
            if (!contextIds.includes(context.getId().get())) continue;
            // An anchor is linked in its analysis's context: that is not where the node stands.
            if ([ANALYSIS_CONTEXT_NODE_TYPE, ANALYSIS_MACRO_CONTEXT_TYPE].includes(context.getType().get())) continue;
            const steps = await this.pathInContext(node, context);
            if (steps) description.paths.push({ context: { name: context.getName().get(), type: context.getType().get() }, steps });
        }
        return description;
    }

    /** The nodes from a context down to a node (the node last), following its parents in that context; undefined when it does not lead there. */
    private async pathInContext(node: SpinalNode<any>, context: SpinalNode<any>): Promise<{ name: string; type: string }[] | undefined> {
        const contextId = context.getId().get();
        const steps: { name: string; type: string }[] = [];
        const seen = new Set<string>();
        let current = node;
        for (let depth = 0; depth < 40; depth++) {
            if (current.getId().get() === contextId) return steps.reverse();
            steps.push({ name: current.getName().get(), type: current.getType().get() });
            seen.add(current.getId().get());
            let parents: SpinalNode<any>[];
            try {
                parents = await current.getParentsInContext(context as any);
            } catch {
                return undefined;
            }
            const next = parents.find((parent) => !seen.has(parent.getId().get()));
            if (!next) return undefined;
            current = next;
        }
        return undefined;
    }

    // ─────────────────────────────────────────────────────
    //  IMPORT: THE PLAN
    // ─────────────────────────────────────────────────────

    /** What is wrong with a bundle before it is even read against a BOS; [] when it is one. */
    private bundleProblems(bundle: unknown): string[] {
        const given = bundle as Partial<IAnalysisExportBundle> | undefined;
        if (!given || typeof given !== 'object' || given.format !== ANALYSIS_EXPORT_FORMAT) {
            return [`not an analysis export: "format" must be "${ANALYSIS_EXPORT_FORMAT}"`];
        }
        const problems: string[] = [];
        if (typeof given.version !== 'number' || given.version < 1) problems.push('"version" is missing');
        else if (given.version > ANALYSIS_EXPORT_VERSION) {
            problems.push(`written in version ${given.version} of the export format; this module (${VERSION}) reads up to version ${ANALYSIS_EXPORT_VERSION}: update it`);
        }
        if (!given.analysis || typeof given.analysis !== 'object') problems.push('"analysis" (the analysis\'s config) is missing');
        if (given.macros !== undefined && !Array.isArray(given.macros)) problems.push('"macros" must be a list');
        if (given.targets !== undefined && !Array.isArray(given.targets)) problems.push('"targets" must be a list');
        return problems;
    }

    /**
     * Reads a bundle against the BOS it would be imported in. Reads only: nothing is created.
     */
    public async planImport(bundle: IAnalysisExportBundle, graph: SpinalGraph<any>): Promise<IImportPlan> {
        const plan: IImportPlan = { problems: this.bundleProblems(bundle), warnings: [], analysisName: '', macros: [], targets: [], contexts: [] };
        if (plan.problems.length > 0) return plan;
        plan.analysisName = String(bundle.analysis.analysisName ?? '');
        if (bundle.moduleVersion && bundle.moduleVersion !== VERSION) {
            plan.warnings.push(`exported by the module ${bundle.moduleVersion}; this BOS runs ${VERSION}`);
        }

        const contexts = await graph.getChildren();
        plan.contexts = contexts.map((context) => ({ name: context.getName().get(), type: context.getType().get() }));

        // ── The macros: those the BOS has, and the bundle read as it would be saved ──
        const catalog = await loadMacroCatalog(graph);
        const bundled = inCallOrder(bundle.macros ?? []);
        if (!bundled) plan.problems.push('the macros of the bundle call each other in a cycle');
        const combined: MacroCatalog = new Map(catalog);
        for (const macro of bundled ?? []) {
            const existing = catalog.get(macro.name);
            const errors = this.factory.validateMacro(macro, combined, { replaces: macro.name });
            if (errors.length > 0) {
                plan.problems.push(...errors.map((error) => `macro "${macro.name}": ${error}`));
                continue;
            }
            const others: MacroCatalog = new Map([...combined].filter(([name]) => name !== macro.name));
            const signature = this.factory.macroSignature(macro, others);
            let status: IImportMacroPlan['status'] = 'missing';
            if (existing) {
                const node = await this.macros.findMacroNode(graph, existing.id);
                const stored = node ? await this.macros.getMacroConfig(node) : undefined;
                const outputOf = (config: IMacroConfigJSON) => config.outputRef ?? resolverLeaves(config.blocks ?? [])[0];
                status = stored && macroFingerprint(stored, outputOf(stored)) === macroFingerprint(macro, outputOf(macro)) ? 'same' : 'different';
            }
            // The same blocks, but calling a macro that is imported under another name: it follows.
            const callsRenamed = status === 'same'
                ? calledMacroNames(macro.blocks).filter((called) => plan.macros.some((other) => other.name === called && other.defaultAction === 'rename'))
                : [];
            plan.macros.push({
                name: macro.name,
                status,
                defaultAction: status === 'missing' ? 'create' : status === 'same' && callsRenamed.length === 0 ? 'reuse' : 'rename',
                ...(callsRenamed.length > 0 ? { callsRenamed } : {}),
            });
            combined.set(macro.name, { id: existing?.id ?? `bundle:${macro.name}`, signature });
        }

        // ── The analysis, as a save would check it (its anchor is pointed again below) ──
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { anchorNodeId, analysisId, ...analysis } = bundle.analysis as IAnalysisConfigJSON;
        const checked: IAnalysisConfigJSON = {
            ...analysis,
            contextName: analysis.contextName || 'Import',
            analysisName: analysis.analysisName || 'Import',
        };
        plan.problems.push(...this.factory.validateConfig(checked, { macros: combined }));

        // ── The targets ──
        for (const target of bundle.targets ?? []) {
            if (target.kind === 'context') {
                const found = contexts.filter((context) => context.getName().get() === target.name);
                plan.targets.push({
                    ...target,
                    status: found.length > 0 ? 'matched' : 'missing',
                    candidates: found.slice(0, 1).map((context) => this.candidateOf(context, context.getName().get(), 'path')),
                });
                if (found.length === 0) plan.warnings.push(`this BOS has no context named "${target.name}" (${this.usesText(target)})`);
                continue;
            }
            const candidates = target.node ? await this.findCandidates(target.node, contexts) : [];
            const certain = candidates.filter((candidate) => candidate.by === 'staticId');
            const status = certain.length === 1 || candidates.length === 1 ? 'matched' : candidates.length > 1 ? 'ambiguous' : 'missing';
            plan.targets.push({ ...target, status, candidates: certain.length === 1 ? [certain[0], ...candidates.filter((c) => c !== certain[0])] : candidates });
        }
        if (!plan.targets.some((target) => target.kind === 'anchor')) {
            plan.warnings.push('the analysis had no anchor: choose the node it works from after the import');
        }
        return plan;
    }

    private usesText(target: IExportTarget): string {
        return target.uses
            .map((use) => `${use.macro ? `macro "${use.macro}"` : use.workflow}.${use.path.join('.')} → ${use.parameter}`)
            .join(', ');
    }

    private candidateOf(node: SpinalNode<any>, path: string, by: IImportCandidate['by']): IImportCandidate {
        SpinalGraphService._addNode(node);
        return {
            ...(node._server_id !== undefined ? { serverId: node._server_id } : {}),
            staticId: node.getId().get(),
            name: node.getName().get(),
            type: node.getType().get(),
            path,
            by,
        };
    }

    /**
     * The nodes of this BOS that may be the node described: the node of the same id when this BOS
     * has it (a copy of the BOS it comes from), and the nodes reached by the same names and types
     * from a context of the same name. At most 20.
     */
    public async findCandidates(description: INodeDescription, contexts: SpinalNode<any>[]): Promise<IImportCandidate[]> {
        const candidates = new Map<string, IImportCandidate>();
        const add = (node: SpinalNode<any>, path: string) => {
            const id = node.getId().get();
            if (candidates.has(id) || candidates.size >= 20) return;
            candidates.set(id, this.candidateOf(node, path, id === description.staticId ? 'staticId' : 'path'));
        };
        for (const path of description.paths ?? []) {
            const roots = contexts.filter((context) =>
                context.getName().get() === path.context.name && (!path.context.type || context.getType().get() === path.context.type));
            for (const context of roots) {
                let level: { node: SpinalNode<any>; path: string }[] = [{ node: context, path: context.getName().get() }];
                for (const step of path.steps) {
                    const next = new Map<string, { node: SpinalNode<any>; path: string }>();
                    for (const current of level) {
                        let children: SpinalNode<any>[] = [];
                        try {
                            children = await current.node.getChildrenInContext(context as any);
                        } catch {
                            children = [];
                        }
                        for (const child of children) {
                            if (child.getName().get() !== step.name || child.getType().get() !== step.type) continue;
                            if (next.size < 50) next.set(child.getId().get(), { node: child, path: `${current.path} › ${step.name}` });
                        }
                    }
                    level = [...next.values()];
                    if (level.length === 0) break;
                }
                for (const reached of level) add(reached.node, reached.path);
            }
        }
        // The very node, when this process knows it and it is in one of these contexts.
        const known = SpinalGraphService.getRealNode(description.staticId);
        if (known && !candidates.has(description.staticId)) {
            const contextIds = new Set(contexts.map((context) => context.getId().get()));
            const own: string[] = typeof known.getContextIds === 'function' ? known.getContextIds() : [];
            if (contextIds.has(description.staticId) || own.some((id) => contextIds.has(id))) add(known, known.getName().get());
        }
        return [...candidates.values()];
    }

    // ─────────────────────────────────────────────────────
    //  IMPORT
    // ─────────────────────────────────────────────────────

    /**
     * Imports a bundle: creates the macros the BOS does not have, then the analysis — Inactive —
     * in the context named, its targets pointed at the nodes given (or the plan's one match).
     * Throws an AnalysisImportError when the plan has problems or a target has no node. What it
     * created is removed when the analysis cannot be created.
     */
    public async importAnalysis(bundle: IAnalysisExportBundle, graph: SpinalGraph<any>, options: ImportOptions): Promise<IImportResult> {
        if (!options || typeof options.contextName !== 'string' || options.contextName.trim() === '') {
            throw new AnalysisImportError(['the analysis context to import in ("contextName") is missing']);
        }
        const plan = await this.planImport(bundle, graph);
        if (plan.problems.length > 0) throw new AnalysisImportError(plan.problems);
        const warnings = [...plan.warnings];
        const analysis = clone(bundle.analysis);
        const macros = clone(inCallOrder(bundle.macros ?? []) ?? []);
        delete analysis.analysisId;

        // ── Point the targets again ──
        const errors: string[] = [];
        const resolved: IImportResult['targets'] = [];
        delete analysis.anchorNodeId;
        for (const target of plan.targets) {
            const given = options.targets?.[target.key];
            if (target.kind === 'context') {
                const name = typeof given === 'string' && given.trim() ? given.trim() : target.name ?? '';
                if (name !== target.name) this.applyParameter(analysis, macros, target, name);
                resolved.push({ key: target.key, resolvedTo: name });
                continue;
            }
            let node: SpinalNode<any> | undefined;
            if (isNode(given)) node = given;
            else if (typeof given === 'string' && given.trim()) node = SpinalGraphService.getRealNode(given.trim());
            else if (given === undefined && target.status === 'matched') node = SpinalGraphService.getRealNode(target.candidates[0].staticId);
            if (typeof given === 'string' && given.trim() && !node) {
                errors.push(`target "${target.key}": the node "${given}" is not loaded`);
                continue;
            }
            const label = target.kind === 'anchor' ? 'the anchor' : `the node "${target.node?.name ?? target.key}" (${this.usesText(target)})`;
            if (!node) {
                if (!options.allowUnresolved) {
                    errors.push(
                        `${label} ${target.status === 'ambiguous' ? `matches ${target.candidates.length} nodes of this BOS: choose one` : 'was not found in this BOS: choose the node to use'}` +
                        ` (target "${target.key}")`
                    );
                    continue;
                }
                warnings.push(`${label} has no node here: ${target.kind === 'anchor' ? 'the analysis is created without an anchor' : 'the parameter is left empty'}`);
                if (target.kind === 'node') this.applyParameter(analysis, macros, target, undefined);
                resolved.push({ key: target.key });
                continue;
            }
            SpinalGraphService._addNode(node);
            if (target.kind === 'anchor') {
                analysis.anchorNodeId = node.getId().get();
            } else {
                if (node._server_id === undefined) {
                    errors.push(`${label}: the node chosen has no server id yet`);
                    continue;
                }
                this.applyParameter(analysis, macros, target, node._server_id);
            }
            resolved.push({ key: target.key, resolvedTo: node.getName().get() });
        }
        if (errors.length > 0) throw new AnalysisImportError(errors);

        // ── The macros: create, reuse, replace, or import under another name ──
        const catalog = await loadMacroCatalog(graph);
        const taken = new Set([...catalog.keys(), ...macros.map((macro) => macro.name)]);
        const renames = new Map<string, string>();
        const actions = new Map<string, 'created' | 'reused' | 'replaced' | 'renamed'>();
        const bundled = new Map(macros.map((macro) => [macro.name, macro]));
        // In call order: what is done with a macro depends on what was done with those it calls.
        for (const planned of plan.macros) {
            const asked = options.macros?.[planned.name];
            // Reused as it is, it would call this BOS's macro and not the one imported beside it.
            const callsRenamed = calledMacroNames(bundled.get(planned.name)?.blocks).some((called) => actions.get(called) === 'renamed');
            if (planned.status === 'missing') actions.set(planned.name, 'created');
            else if (planned.status === 'same') actions.set(planned.name, asked === 'rename' || (callsRenamed && asked !== 'reuse' && asked !== 'replace') ? 'renamed' : asked === 'replace' ? 'replaced' : 'reused');
            else actions.set(planned.name, asked === 'reuse' ? 'reused' : asked === 'replace' ? 'replaced' : 'renamed');
            if (actions.get(planned.name) === 'renamed') {
                let name = `${planned.name} (import)`;
                for (let n = 2; taken.has(name); n++) name = `${planned.name} (import ${n})`;
                taken.add(name);
                renames.set(planned.name, name);
            }
        }
        analysis.contextName = options.contextName.trim();
        if (options.analysisName && options.analysisName.trim()) analysis.analysisName = options.analysisName.trim();
        analysis.status = 'Inactive';
        for (const workflow of WORKFLOWS) {
            const given = analysis[workflow];
            if (given && Array.isArray(given.blocks)) given.blocks = renameCalls(given.blocks, renames);
        }

        const created: SpinalNode<any>[] = [];
        const imported: IImportResult['macros'] = [];
        try {
            for (const macro of macros) {
                const action = actions.get(macro.name) ?? 'created';
                const config: IMacroConfigJSON = { ...macro, name: renames.get(macro.name) ?? macro.name, blocks: renameCalls(macro.blocks, renames) };
                if (action === 'created' || action === 'renamed') {
                    created.push(await this.macros.createMacro(graph, config));
                } else if (action === 'replaced') {
                    const node = await this.macros.findMacroNode(graph, macro.name);
                    if (node) await this.macros.updateMacro(graph, node, config);
                }
                imported.push({ name: macro.name, importedAs: config.name, action });
            }
            const analysisNode = await this.factory.createFromJSON(analysis, graph);
            logMessage(`[AnalysisExport] Analysis "${analysis.analysisName}" imported in "${analysis.contextName}"`);
            return {
                analysisNode,
                macros: imported,
                targets: resolved,
                warnings,
                ...(bundle.layout !== undefined ? { layout: bundle.layout } : {}),
            };
        } catch (error) {
            // What this import created goes with it; a macro it replaced stays replaced.
            for (const macroNode of created.reverse()) {
                try {
                    await this.macros.deleteMacro(graph, macroNode, { force: true });
                } catch (cleanupError) {
                    console.error('[AnalysisExport] Could not remove a macro created by the failed import', cleanupError);
                }
            }
            throw error;
        }
    }

    /** Writes a target's new value where the bundle holds it; `undefined` empties the parameter. */
    private applyParameter(
        analysis: IAnalysisConfigJSON,
        macros: IMacroConfigJSON[],
        target: IExportTarget,
        value: string | number | undefined
    ): void {
        for (const use of target.uses ?? []) {
            const blocks = use.macro !== undefined
                ? macros.find((macro) => macro.name === use.macro)?.blocks
                : use.workflow ? analysis[use.workflow]?.blocks : undefined;
            const block = blockAt(blocks, use.path ?? []);
            if (!block) continue;
            if (value === undefined) {
                if (block.parameters) delete block.parameters[use.parameter];
            } else {
                block.parameters = { ...(block.parameters ?? {}), [use.parameter]: value };
            }
        }
    }
}
