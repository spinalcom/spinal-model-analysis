/* eslint-disable @typescript-eslint/no-explicit-any */
import {
    SpinalGraph,
    SpinalGraphService,
    SpinalNode,
    SpinalContext,
} from 'spinal-env-viewer-graph-service';
import {
    ANALYSIS_MACRO_CONTEXT_NAME,
    ANALYSIS_MACRO_CONTEXT_TYPE,
    ANALYSIS_MACRO_NODE_TYPE,
    MACRO_CONTEXT_TO_MACRO_RELATION,
    MACRO_TO_BODY_RELATION,
} from '../constants/analysisMacro';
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

const isGraph = (node: any): node is SpinalGraph<any> =>
    !!node && (node instanceof SpinalGraph || typeof node.addContext === 'function');

/** The contexts that hold macros: one per graph, read as several if it ever came to that. */
async function macroContexts(graph: SpinalGraph<any>): Promise<SpinalNode<any>[]> {
    const contexts = await graph.getChildren();
    return contexts.filter((context) => context.getType().get() === ANALYSIS_MACRO_CONTEXT_TYPE);
}

/** The context that holds the macros of a graph, when it has one. */
export async function getMacroContext(graph: SpinalGraph<any>): Promise<SpinalNode<any> | undefined> {
    return (await macroContexts(graph))[0];
}

const creatingContext = new WeakMap<object, Promise<SpinalNode<any>>>();

/** The context that holds the macros of a graph, created at the first macro. */
export function getOrCreateMacroContext(graph: SpinalGraph<any>): Promise<SpinalNode<any>> {
    // Two macros created at once must not make two contexts.
    let pending = creatingContext.get(graph);
    if (!pending) {
        pending = (async () => {
            const existing = await getMacroContext(graph);
            if (existing) return existing;
            const context = new SpinalContext(ANALYSIS_MACRO_CONTEXT_NAME, ANALYSIS_MACRO_CONTEXT_TYPE);
            return graph.addContext(context);
        })();
        creatingContext.set(graph, pending);
        const done = () => {
            if (creatingContext.get(graph) === pending) creatingContext.delete(graph);
        };
        pending.then(done, done);
    }
    return pending;
}

/** A macro node that is still a macro of its graph (a deleted one is marked, see markMacroDeleted). */
export function isLiveMacroNode(node: SpinalNode<any> | undefined | null): node is SpinalNode<any> {
    if (!node || typeof node.getType !== 'function') return false;
    if (node.getType().get() !== ANALYSIS_MACRO_NODE_TYPE) return false;
    return node.info.deleted?.get?.() !== true;
}

/**
 * Marks a macro node as deleted: a process that still knows the node (this one, or the organ, which
 * found it by its id) then reads it as gone, like a process that looks for it in the graph.
 */
export function markMacroDeleted(macroNode: SpinalNode<any>): void {
    if (macroNode.info.deleted) macroNode.info.deleted.set(true);
    else macroNode.info.add_attr('deleted', true);
}

/** The macro nodes of a graph. */
export async function getMacroNodes(graph: SpinalGraph<any>): Promise<SpinalNode<any>[]> {
    const nodes: SpinalNode<any>[] = [];
    for (const context of await macroContexts(graph)) {
        for (const node of await context.getChildren(MACRO_CONTEXT_TO_MACRO_RELATION)) {
            if (!isLiveMacroNode(node)) continue;
            SpinalGraphService._addNode(node);
            nodes.push(node);
        }
    }
    return nodes;
}

/** The graphs a node hangs from: its parents, theirs, and so on up to the graphs. */
export async function graphsOf(node: SpinalNode<any>, maxDepth = 10): Promise<SpinalGraph<any>[]> {
    const graphs = new Set<SpinalGraph<any>>();
    const seen = new Set<SpinalNode<any>>();
    let level: SpinalNode<any>[] = [node];
    for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
        const next: SpinalNode<any>[] = [];
        for (const current of level) {
            if (!current || seen.has(current)) continue;
            seen.add(current);
            if (isGraph(current)) {
                graphs.add(current);
                continue;
            }
            try {
                next.push(...(await current.getParents()));
            } catch {
                /* a parent that cannot be loaded leads nowhere */
            }
        }
        level = next;
    }
    return [...graphs];
}

/** The graph this process works on, when it said so (SpinalGraphService.setGraph — the organ does). */
export function processGraph(): SpinalGraph<any> | undefined {
    try {
        const main = SpinalGraphService.getGraph();
        return isGraph(main) ? main : undefined;
    } catch {
        return undefined;
    }
}

/**
 * The graphs to look for macros in: the graph given; or the graphs a node hangs from; or — when
 * nothing is given, or the node hangs from none (an analysis built in a private graph) — the
 * process's own graph. Never two BOS at once: a graph that is given is the only one read.
 */
async function graphsToSearch(from: SpinalGraph<any> | SpinalNode<any> | undefined): Promise<SpinalGraph<any>[]> {
    if (from && isGraph(from)) return [from];
    const graphs = from ? await graphsOf(from) : [];
    if (graphs.length > 0) return graphs;
    const main = processGraph();
    return main ? [main] : [];
}

/**
 * The macro node a block calls, by the id the block keeps: the node when this process knows it,
 * else looked for in the macros of the graphs `hint` hangs from (the workflow that calls it), then
 * of the process's graph. Undefined when it is gone.
 */
export async function resolveMacroNode(
    macroId: string,
    hint?: SpinalGraph<any> | SpinalNode<any>
): Promise<SpinalNode<any> | undefined> {
    if (!macroId) return undefined;
    const known = SpinalGraphService.getRealNode(macroId);
    if (known) return isLiveMacroNode(known) ? known : undefined;
    for (const graph of await graphsToSearch(hint)) {
        const found = (await getMacroNodes(graph)).find((node) => node.getId().get() === macroId);
        if (found) return found;
    }
    return undefined;
}

/** What a macro node says of its macro from outside (written at each save); undefined when unreadable. */
export function readMacroSignature(macroNode: SpinalNode<any>): IMacroSignature | undefined {
    try {
        const raw = macroNode.info.signature?.get?.();
        const parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
        if (!parsed || typeof parsed !== 'object') return undefined;
        return {
            name: macroNode.getName().get(),
            description: String(macroNode.info.description?.get?.() ?? ''),
            inputs: Array.isArray(parsed.inputs) ? parsed.inputs : [],
            parameters: Array.isArray(parsed.parameters) ? parsed.parameters : [],
            outputType: typeof parsed.outputType === 'string' ? parsed.outputType : 'any',
            writes: parsed.writes === true,
            uses: Array.isArray(parsed.uses) ? parsed.uses.filter((name: unknown) => typeof name === 'string') : [],
        };
    } catch {
        return undefined;
    }
}

/**
 * The macros of the graph (or of the graphs a node hangs from — an analysis, its context), by
 * name. `uses` is read again from the ids each macro keeps, so a renamed macro is under its new
 * name in the macros that call it.
 */
export async function loadMacroCatalog(from: SpinalGraph<any> | SpinalNode<any> | undefined): Promise<MacroCatalog> {
    const catalog: MacroCatalog = new Map();
    const nameById = new Map<string, string>();
    const nodes: SpinalNode<any>[] = [];
    for (const graph of await graphsToSearch(from)) {
        for (const node of await getMacroNodes(graph)) {
            if (nameById.has(node.getId().get())) continue;
            nameById.set(node.getId().get(), node.getName().get());
            nodes.push(node);
        }
    }
    for (const node of nodes) {
        const signature = readMacroSignature(node);
        if (!signature || catalog.has(signature.name)) continue;
        const usedIds = readUsedMacroIds(node);
        if (usedIds.length > 0) {
            signature.uses = usedIds.map((id) => nameById.get(id)).filter((name): name is string => typeof name === 'string');
        }
        catalog.set(signature.name, { id: node.getId().get(), signature });
    }
    return catalog;
}

/** The ids of the macros a node's blocks call directly — an analysis node, or a macro node. */
export function readUsedMacroIds(node: SpinalNode<any>): string[] {
    try {
        const raw = node.info.usedMacros?.get?.();
        const parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

/** Keeps, on an analysis node or a macro node, the ids of the macros its blocks call directly. */
export function writeUsedMacroIds(node: SpinalNode<any>, ids: string[]): void {
    const json = JSON.stringify([...new Set(ids)]);
    if (node.info.usedMacros) node.info.usedMacros.set(json);
    else if (ids.length > 0) node.info.add_attr('usedMacros', json);
}

/** The body a macro runs now: the one of its latest revision (an update swaps bodies, see AnalysisMacroService). */
export async function currentMacroBody(macroNode: SpinalNode<any>): Promise<SpinalNode<any> | undefined> {
    const bodies = await macroNode.getChildren(MACRO_TO_BODY_RELATION);
    let latest: SpinalNode<any> | undefined;
    let latestRevision = -Infinity;
    for (const body of bodies) {
        const revision = Number(body.info.revision?.get?.() ?? 0);
        if (revision >= latestRevision) {
            latest = body;
            latestRevision = revision;
        }
    }
    return latest;
}
