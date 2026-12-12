"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.currentMacroBody = exports.writeUsedMacroIds = exports.readUsedMacroIds = exports.loadMacroCatalog = exports.readMacroSignature = exports.resolveMacroNode = exports.processGraph = exports.graphsOf = exports.getMacroNodes = exports.markMacroDeleted = exports.isLiveMacroNode = exports.getOrCreateMacroContext = exports.getMacroContext = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const analysisMacro_1 = require("../constants/analysisMacro");
const isGraph = (node) => !!node && (node instanceof spinal_env_viewer_graph_service_1.SpinalGraph || typeof node.addContext === 'function');
/** The contexts that hold macros: one per graph, read as several if it ever came to that. */
function macroContexts(graph) {
    return __awaiter(this, void 0, void 0, function* () {
        const contexts = yield graph.getChildren();
        return contexts.filter((context) => context.getType().get() === analysisMacro_1.ANALYSIS_MACRO_CONTEXT_TYPE);
    });
}
/** The context that holds the macros of a graph, when it has one. */
function getMacroContext(graph) {
    return __awaiter(this, void 0, void 0, function* () {
        return (yield macroContexts(graph))[0];
    });
}
exports.getMacroContext = getMacroContext;
const creatingContext = new WeakMap();
/** The context that holds the macros of a graph, created at the first macro. */
function getOrCreateMacroContext(graph) {
    // Two macros created at once must not make two contexts.
    let pending = creatingContext.get(graph);
    if (!pending) {
        pending = (() => __awaiter(this, void 0, void 0, function* () {
            const existing = yield getMacroContext(graph);
            if (existing)
                return existing;
            const context = new spinal_env_viewer_graph_service_1.SpinalContext(analysisMacro_1.ANALYSIS_MACRO_CONTEXT_NAME, analysisMacro_1.ANALYSIS_MACRO_CONTEXT_TYPE);
            return graph.addContext(context);
        }))();
        creatingContext.set(graph, pending);
        const done = () => {
            if (creatingContext.get(graph) === pending)
                creatingContext.delete(graph);
        };
        pending.then(done, done);
    }
    return pending;
}
exports.getOrCreateMacroContext = getOrCreateMacroContext;
/** A macro node that is still a macro of its graph (a deleted one is marked, see markMacroDeleted). */
function isLiveMacroNode(node) {
    var _a, _b;
    if (!node || typeof node.getType !== 'function')
        return false;
    if (node.getType().get() !== analysisMacro_1.ANALYSIS_MACRO_NODE_TYPE)
        return false;
    return ((_b = (_a = node.info.deleted) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a)) !== true;
}
exports.isLiveMacroNode = isLiveMacroNode;
/**
 * Marks a macro node as deleted: a process that still knows the node (this one, or the organ, which
 * found it by its id) then reads it as gone, like a process that looks for it in the graph.
 */
function markMacroDeleted(macroNode) {
    if (macroNode.info.deleted)
        macroNode.info.deleted.set(true);
    else
        macroNode.info.add_attr('deleted', true);
}
exports.markMacroDeleted = markMacroDeleted;
/** The macro nodes of a graph. */
function getMacroNodes(graph) {
    return __awaiter(this, void 0, void 0, function* () {
        const nodes = [];
        for (const context of yield macroContexts(graph)) {
            for (const node of yield context.getChildren(analysisMacro_1.MACRO_CONTEXT_TO_MACRO_RELATION)) {
                if (!isLiveMacroNode(node))
                    continue;
                spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(node);
                nodes.push(node);
            }
        }
        return nodes;
    });
}
exports.getMacroNodes = getMacroNodes;
/** The graphs a node hangs from: its parents, theirs, and so on up to the graphs. */
function graphsOf(node, maxDepth = 10) {
    return __awaiter(this, void 0, void 0, function* () {
        const graphs = new Set();
        const seen = new Set();
        let level = [node];
        for (let depth = 0; depth <= maxDepth && level.length > 0; depth++) {
            const next = [];
            for (const current of level) {
                if (!current || seen.has(current))
                    continue;
                seen.add(current);
                if (isGraph(current)) {
                    graphs.add(current);
                    continue;
                }
                try {
                    next.push(...(yield current.getParents()));
                }
                catch (_a) {
                    /* a parent that cannot be loaded leads nowhere */
                }
            }
            level = next;
        }
        return [...graphs];
    });
}
exports.graphsOf = graphsOf;
/** The graph this process works on, when it said so (SpinalGraphService.setGraph — the organ does). */
function processGraph() {
    try {
        const main = spinal_env_viewer_graph_service_1.SpinalGraphService.getGraph();
        return isGraph(main) ? main : undefined;
    }
    catch (_a) {
        return undefined;
    }
}
exports.processGraph = processGraph;
/**
 * The graphs to look for macros in: the graph given; or the graphs a node hangs from; or — when
 * nothing is given, or the node hangs from none (an analysis built in a private graph) — the
 * process's own graph. Never two BOS at once: a graph that is given is the only one read.
 */
function graphsToSearch(from) {
    return __awaiter(this, void 0, void 0, function* () {
        if (from && isGraph(from))
            return [from];
        const graphs = from ? yield graphsOf(from) : [];
        if (graphs.length > 0)
            return graphs;
        const main = processGraph();
        return main ? [main] : [];
    });
}
/**
 * The macro node a block calls, by the id the block keeps: the node when this process knows it,
 * else looked for in the macros of the graphs `hint` hangs from (the workflow that calls it), then
 * of the process's graph. Undefined when it is gone.
 */
function resolveMacroNode(macroId, hint) {
    return __awaiter(this, void 0, void 0, function* () {
        if (!macroId)
            return undefined;
        const known = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(macroId);
        if (known)
            return isLiveMacroNode(known) ? known : undefined;
        for (const graph of yield graphsToSearch(hint)) {
            const found = (yield getMacroNodes(graph)).find((node) => node.getId().get() === macroId);
            if (found)
                return found;
        }
        return undefined;
    });
}
exports.resolveMacroNode = resolveMacroNode;
/** What a macro node says of its macro from outside (written at each save); undefined when unreadable. */
function readMacroSignature(macroNode) {
    var _a, _b, _c, _d, _e;
    try {
        const raw = (_b = (_a = macroNode.info.signature) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a);
        const parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
        if (!parsed || typeof parsed !== 'object')
            return undefined;
        return {
            name: macroNode.getName().get(),
            description: String((_e = (_d = (_c = macroNode.info.description) === null || _c === void 0 ? void 0 : _c.get) === null || _d === void 0 ? void 0 : _d.call(_c)) !== null && _e !== void 0 ? _e : ''),
            inputs: Array.isArray(parsed.inputs) ? parsed.inputs : [],
            parameters: Array.isArray(parsed.parameters) ? parsed.parameters : [],
            outputType: typeof parsed.outputType === 'string' ? parsed.outputType : 'any',
            writes: parsed.writes === true,
            uses: Array.isArray(parsed.uses) ? parsed.uses.filter((name) => typeof name === 'string') : [],
        };
    }
    catch (_f) {
        return undefined;
    }
}
exports.readMacroSignature = readMacroSignature;
/**
 * The macros of the graph (or of the graphs a node hangs from — an analysis, its context), by
 * name. `uses` is read again from the ids each macro keeps, so a renamed macro is under its new
 * name in the macros that call it.
 */
function loadMacroCatalog(from) {
    return __awaiter(this, void 0, void 0, function* () {
        const catalog = new Map();
        const nameById = new Map();
        const nodes = [];
        for (const graph of yield graphsToSearch(from)) {
            for (const node of yield getMacroNodes(graph)) {
                if (nameById.has(node.getId().get()))
                    continue;
                nameById.set(node.getId().get(), node.getName().get());
                nodes.push(node);
            }
        }
        for (const node of nodes) {
            const signature = readMacroSignature(node);
            if (!signature || catalog.has(signature.name))
                continue;
            const usedIds = readUsedMacroIds(node);
            if (usedIds.length > 0) {
                signature.uses = usedIds.map((id) => nameById.get(id)).filter((name) => typeof name === 'string');
            }
            catalog.set(signature.name, { id: node.getId().get(), signature });
        }
        return catalog;
    });
}
exports.loadMacroCatalog = loadMacroCatalog;
/** The ids of the macros a node's blocks call directly — an analysis node, or a macro node. */
function readUsedMacroIds(node) {
    var _a, _b;
    try {
        const raw = (_b = (_a = node.info.usedMacros) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a);
        const parsed = typeof raw === 'string' && raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    }
    catch (_c) {
        return [];
    }
}
exports.readUsedMacroIds = readUsedMacroIds;
/** Keeps, on an analysis node or a macro node, the ids of the macros its blocks call directly. */
function writeUsedMacroIds(node, ids) {
    const json = JSON.stringify([...new Set(ids)]);
    if (node.info.usedMacros)
        node.info.usedMacros.set(json);
    else if (ids.length > 0)
        node.info.add_attr('usedMacros', json);
}
exports.writeUsedMacroIds = writeUsedMacroIds;
/** The body a macro runs now: the one of its latest revision (an update swaps bodies, see AnalysisMacroService). */
function currentMacroBody(macroNode) {
    var _a, _b, _c;
    return __awaiter(this, void 0, void 0, function* () {
        const bodies = yield macroNode.getChildren(analysisMacro_1.MACRO_TO_BODY_RELATION);
        let latest;
        let latestRevision = -Infinity;
        for (const body of bodies) {
            const revision = Number((_c = (_b = (_a = body.info.revision) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : 0);
            if (revision >= latestRevision) {
                latest = body;
                latestRevision = revision;
            }
        }
        return latest;
    });
}
exports.currentMacroBody = currentMacroBody;
//# sourceMappingURL=macroLibrary.js.map