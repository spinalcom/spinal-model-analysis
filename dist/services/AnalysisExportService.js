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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnalysisImportError = exports.ANALYSIS_EXPORT_VERSION = exports.ANALYSIS_EXPORT_FORMAT = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const AnalysisFactoryService_1 = require("./AnalysisFactoryService");
const node_algorithms_1 = require("../algorithms/definitions/node.algorithms");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const analysisMacro_1 = require("../constants/analysisMacro");
const analysisContext_1 = require("../constants/analysisContext");
const macroLibrary_1 = require("./macroLibrary");
const version_1 = require("../version");
const utils_1 = require("./utils");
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
exports.ANALYSIS_EXPORT_FORMAT = 'spinal-analysis-export';
exports.ANALYSIS_EXPORT_VERSION = 1;
/** A bundle the import refuses: why. */
class AnalysisImportError extends Error {
    constructor(errors) {
        super(`The analysis cannot be imported:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'AnalysisImportError';
        this.errors = errors;
    }
}
exports.AnalysisImportError = AnalysisImportError;
const SUB_WORKFLOWS = ['subWorkflow', 'thenWorkflow', 'elseWorkflow'];
const WORKFLOWS = ['worknodeResolver', 'inputWorkflow', 'executionWorkflow'];
const clone = (value) => JSON.parse(JSON.stringify(value));
const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';
/** Every block of a list, those inside FOREACH / FILTER / IF included, each with its path. */
function walkBlocks(blocks, visit, prefix = []) {
    var _a;
    for (const block of Array.isArray(blocks) ? blocks : []) {
        if (!block || typeof block.ref !== 'string')
            continue;
        const path = [...prefix, block.ref];
        visit(block, path);
        for (const slot of SUB_WORKFLOWS)
            walkBlocks((_a = block[slot]) === null || _a === void 0 ? void 0 : _a.blocks, visit, [...path, slot]);
    }
}
/** The block a path names (see IExportTargetUse.path). */
function blockAt(blocks, path) {
    var _a;
    let list = blocks;
    let found;
    for (let index = 0; index < path.length; index += 2) {
        found = (Array.isArray(list) ? list : []).find((block) => (block === null || block === void 0 ? void 0 : block.ref) === path[index]);
        if (!found)
            return undefined;
        const slot = path[index + 1];
        list = slot ? (_a = found[slot]) === null || _a === void 0 ? void 0 : _a.blocks : undefined;
    }
    return found;
}
/** The macros, each after the macros it calls (those of the list). Undefined when they call each other in a cycle. */
function inCallOrder(macros) {
    const byName = new Map(macros.map((macro) => [macro.name, macro]));
    const ordered = [];
    const state = new Map();
    const visit = (macro) => {
        if (state.get(macro.name) === 'done')
            return true;
        if (state.get(macro.name) === 'visiting')
            return false;
        state.set(macro.name, 'visiting');
        for (const called of (0, AnalysisFactoryService_1.calledMacroNames)(macro.blocks)) {
            const inner = byName.get(called);
            if (inner && !visit(inner))
                return false;
        }
        state.set(macro.name, 'done');
        ordered.push(macro);
        return true;
    };
    for (const macro of macros)
        if (!visit(macro))
            return undefined;
    return ordered;
}
/** A macro's blocks and output in one text, the same for two macros that run the same. */
function macroFingerprint(macro, effectiveOutput) {
    var _a;
    const sorted = (value) => {
        if (Array.isArray(value))
            return value.map(sorted);
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
        }
        return value;
    };
    const blocks = [...((_a = macro.blocks) !== null && _a !== void 0 ? _a : [])].sort((a, b) => String(a === null || a === void 0 ? void 0 : a.ref).localeCompare(String(b === null || b === void 0 ? void 0 : b.ref)));
    return JSON.stringify(sorted({ outputRef: effectiveOutput !== null && effectiveOutput !== void 0 ? effectiveOutput : '', blocks }));
}
/** The blocks, the calls to the renamed macros naming them by their new name. */
function renameCalls(blocks, renames) {
    return (blocks !== null && blocks !== void 0 ? blocks : []).map((block) => {
        const copy = Object.assign({}, block);
        if ((0, analysisMacro_1.isMacroBlock)(block.algorithmName) && typeof block.macro === 'string' && renames.has(block.macro.trim())) {
            copy.macro = renames.get(block.macro.trim());
        }
        for (const slot of SUB_WORKFLOWS) {
            const sub = block[slot];
            if (sub && Array.isArray(sub.blocks))
                copy[slot] = Object.assign(Object.assign({}, sub), { blocks: renameCalls(sub.blocks, renames) });
        }
        return copy;
    });
}
const isNode = (value) => !!value && typeof value === 'object' && typeof value.getId === 'function' && 'info' in value;
class AnalysisExportService {
    constructor(nodeManager, factory, macros, registry) {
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
    exportAnalysis(analysisNode, options = {}) {
        var _a, _b, _c, _d;
        return __awaiter(this, void 0, void 0, function* () {
            spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(analysisNode);
            const graph = (_a = options.graph) !== null && _a !== void 0 ? _a : (yield (0, macroLibrary_1.graphsOf)(analysisNode))[0];
            const config = yield this.nodeManager.getAnalyticDetails(analysisNode);
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { analysisId } = config, analysis = __rest(config, ["analysisId"]);
            analysis.status = 'Inactive';
            // The macros it calls, and those they call.
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph !== null && graph !== void 0 ? graph : analysisNode);
            const macros = [];
            const pending = WORKFLOWS.flatMap((workflow) => { var _a; return (0, AnalysisFactoryService_1.calledMacroNames)((_a = analysis[workflow]) === null || _a === void 0 ? void 0 : _a.blocks); });
            const seen = new Set();
            while (pending.length > 0) {
                const name = pending.shift();
                if (seen.has(name))
                    continue;
                seen.add(name);
                const macroNode = graph ? yield this.macros.findMacroNode(graph, (_c = (_b = catalog.get(name)) === null || _b === void 0 ? void 0 : _b.id) !== null && _c !== void 0 ? _c : name) : undefined;
                if (!macroNode)
                    continue; // a call to a macro that is gone: the import says the macro is unknown
                const macro = yield this.macros.getMacroConfig(macroNode);
                macros.push(macro);
                pending.push(...(0, AnalysisFactoryService_1.calledMacroNames)(macro.blocks));
            }
            const targets = [];
            const contexts = graph ? yield graph.getChildren() : [];
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            const [anchorTarget] = yield anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION);
            if (anchorTarget) {
                targets.push({ key: 'anchor', kind: 'anchor', node: yield this.describeNode(anchorTarget, contexts), uses: [] });
            }
            targets.push(...(yield this.parameterTargets(analysis, macros, contexts)));
            return Object.assign({ format: exports.ANALYSIS_EXPORT_FORMAT, version: exports.ANALYSIS_EXPORT_VERSION, moduleVersion: version_1.VERSION, exportedAt: new Date().toISOString(), analysis, macros: (_d = inCallOrder(macros)) !== null && _d !== void 0 ? _d : macros, targets }, (options.layout !== undefined ? { layout: options.layout } : {}));
        });
    }
    /** The nodes and contexts the parameters of the analysis's and the macros' blocks name, each once with its uses. */
    parameterTargets(analysis, macros, contexts) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const byKey = new Map();
            const serverIds = new Map();
            const collect = (blocks, where) => {
                walkBlocks(blocks, (block, path) => {
                    var _a;
                    if (!this.registry.has(block.algorithmName))
                        return;
                    for (const parameter of this.registry.get(block.algorithmName).parameters) {
                        const value = (_a = block.parameters) === null || _a === void 0 ? void 0 : _a[parameter.name];
                        if (isBlank(value))
                            continue;
                        let key;
                        if (parameter.format === 'serverId' && Number.isFinite(Number(value))) {
                            key = `node:${Number(value)}`;
                            serverIds.set(key, Number(value));
                            if (!byKey.has(key))
                                byKey.set(key, { key, kind: 'node', uses: [] });
                        }
                        else if (parameter.format === 'contextName') {
                            const name = String(value).trim();
                            key = `context:${name}`;
                            if (!byKey.has(key)) {
                                const context = contexts.find((candidate) => candidate.getName().get() === name);
                                byKey.set(key, Object.assign(Object.assign({ key, kind: 'context', name }, (context ? { type: context.getType().get() } : {})), { uses: [] }));
                            }
                        }
                        if (key)
                            byKey.get(key).uses.push(Object.assign(Object.assign({}, where), { path, parameter: parameter.name }));
                    }
                });
            };
            for (const workflow of WORKFLOWS)
                collect((_a = analysis[workflow]) === null || _a === void 0 ? void 0 : _a.blocks, { workflow });
            for (const macro of macros)
                collect(macro.blocks, { macro: macro.name });
            for (const [key, serverId] of serverIds) {
                try {
                    const node = yield (0, node_algorithms_1.loadByServerId)(serverId);
                    if (isNode(node))
                        byKey.get(key).node = yield this.describeNode(node, contexts);
                }
                catch (_b) {
                    /* a node that cannot be loaded is exported by its id alone: the import asks for it */
                }
            }
            return [...byKey.values()];
        });
    }
    /** A node as an export keeps it: its ids, name, type, and its path in up to four of its contexts. */
    describeNode(node, contexts) {
        return __awaiter(this, void 0, void 0, function* () {
            const description = Object.assign(Object.assign({}, (node._server_id !== undefined ? { serverId: node._server_id } : {})), { staticId: node.getId().get(), name: node.getName().get(), type: node.getType().get(), paths: [] });
            const own = contexts.find((context) => context.getId().get() === description.staticId);
            if (own) {
                description.paths.push({ context: { name: own.getName().get(), type: own.getType().get() }, steps: [] });
                return description;
            }
            const contextIds = typeof node.getContextIds === 'function' ? node.getContextIds() : [];
            for (const context of contexts) {
                if (description.paths.length >= 4)
                    break;
                if (!contextIds.includes(context.getId().get()))
                    continue;
                // An anchor is linked in its analysis's context: that is not where the node stands.
                if ([analysisContext_1.ANALYSIS_CONTEXT_NODE_TYPE, analysisMacro_1.ANALYSIS_MACRO_CONTEXT_TYPE].includes(context.getType().get()))
                    continue;
                const steps = yield this.pathInContext(node, context);
                if (steps)
                    description.paths.push({ context: { name: context.getName().get(), type: context.getType().get() }, steps });
            }
            return description;
        });
    }
    /** The nodes from a context down to a node (the node last), following its parents in that context; undefined when it does not lead there. */
    pathInContext(node, context) {
        return __awaiter(this, void 0, void 0, function* () {
            const contextId = context.getId().get();
            const steps = [];
            const seen = new Set();
            let current = node;
            for (let depth = 0; depth < 40; depth++) {
                if (current.getId().get() === contextId)
                    return steps.reverse();
                steps.push({ name: current.getName().get(), type: current.getType().get() });
                seen.add(current.getId().get());
                let parents;
                try {
                    parents = yield current.getParentsInContext(context);
                }
                catch (_a) {
                    return undefined;
                }
                const next = parents.find((parent) => !seen.has(parent.getId().get()));
                if (!next)
                    return undefined;
                current = next;
            }
            return undefined;
        });
    }
    // ─────────────────────────────────────────────────────
    //  IMPORT: THE PLAN
    // ─────────────────────────────────────────────────────
    /** What is wrong with a bundle before it is even read against a BOS; [] when it is one. */
    bundleProblems(bundle) {
        const given = bundle;
        if (!given || typeof given !== 'object' || given.format !== exports.ANALYSIS_EXPORT_FORMAT) {
            return [`not an analysis export: "format" must be "${exports.ANALYSIS_EXPORT_FORMAT}"`];
        }
        const problems = [];
        if (typeof given.version !== 'number' || given.version < 1)
            problems.push('"version" is missing');
        else if (given.version > exports.ANALYSIS_EXPORT_VERSION) {
            problems.push(`written in version ${given.version} of the export format; this module (${version_1.VERSION}) reads up to version ${exports.ANALYSIS_EXPORT_VERSION}: update it`);
        }
        if (!given.analysis || typeof given.analysis !== 'object')
            problems.push('"analysis" (the analysis\'s config) is missing');
        if (given.macros !== undefined && !Array.isArray(given.macros))
            problems.push('"macros" must be a list');
        if (given.targets !== undefined && !Array.isArray(given.targets))
            problems.push('"targets" must be a list');
        return problems;
    }
    /**
     * Reads a bundle against the BOS it would be imported in. Reads only: nothing is created.
     */
    planImport(bundle, graph) {
        var _a, _b, _c, _d;
        return __awaiter(this, void 0, void 0, function* () {
            const plan = { problems: this.bundleProblems(bundle), warnings: [], analysisName: '', macros: [], targets: [], contexts: [] };
            if (plan.problems.length > 0)
                return plan;
            plan.analysisName = String((_a = bundle.analysis.analysisName) !== null && _a !== void 0 ? _a : '');
            if (bundle.moduleVersion && bundle.moduleVersion !== version_1.VERSION) {
                plan.warnings.push(`exported by the module ${bundle.moduleVersion}; this BOS runs ${version_1.VERSION}`);
            }
            const contexts = yield graph.getChildren();
            plan.contexts = contexts.map((context) => ({ name: context.getName().get(), type: context.getType().get() }));
            // ── The macros: those the BOS has, and the bundle read as it would be saved ──
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const bundled = inCallOrder((_b = bundle.macros) !== null && _b !== void 0 ? _b : []);
            if (!bundled)
                plan.problems.push('the macros of the bundle call each other in a cycle');
            const combined = new Map(catalog);
            for (const macro of bundled !== null && bundled !== void 0 ? bundled : []) {
                const existing = catalog.get(macro.name);
                const errors = this.factory.validateMacro(macro, combined, { replaces: macro.name });
                if (errors.length > 0) {
                    plan.problems.push(...errors.map((error) => `macro "${macro.name}": ${error}`));
                    continue;
                }
                const others = new Map([...combined].filter(([name]) => name !== macro.name));
                const signature = this.factory.macroSignature(macro, others);
                let status = 'missing';
                if (existing) {
                    const node = yield this.macros.findMacroNode(graph, existing.id);
                    const stored = node ? yield this.macros.getMacroConfig(node) : undefined;
                    const outputOf = (config) => { var _a, _b; return (_a = config.outputRef) !== null && _a !== void 0 ? _a : (0, AnalysisFactoryService_1.resolverLeaves)((_b = config.blocks) !== null && _b !== void 0 ? _b : [])[0]; };
                    status = stored && macroFingerprint(stored, outputOf(stored)) === macroFingerprint(macro, outputOf(macro)) ? 'same' : 'different';
                }
                // The same blocks, but calling a macro that is imported under another name: it follows.
                const callsRenamed = status === 'same'
                    ? (0, AnalysisFactoryService_1.calledMacroNames)(macro.blocks).filter((called) => plan.macros.some((other) => other.name === called && other.defaultAction === 'rename'))
                    : [];
                plan.macros.push(Object.assign({ name: macro.name, status, defaultAction: status === 'missing' ? 'create' : status === 'same' && callsRenamed.length === 0 ? 'reuse' : 'rename' }, (callsRenamed.length > 0 ? { callsRenamed } : {})));
                combined.set(macro.name, { id: (_c = existing === null || existing === void 0 ? void 0 : existing.id) !== null && _c !== void 0 ? _c : `bundle:${macro.name}`, signature });
            }
            // ── The analysis, as a save would check it (its anchor is pointed again below) ──
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const _e = bundle.analysis, { anchorNodeId, analysisId } = _e, analysis = __rest(_e, ["anchorNodeId", "analysisId"]);
            const checked = Object.assign(Object.assign({}, analysis), { contextName: analysis.contextName || 'Import', analysisName: analysis.analysisName || 'Import' });
            plan.problems.push(...this.factory.validateConfig(checked, { macros: combined }));
            // ── The targets ──
            for (const target of (_d = bundle.targets) !== null && _d !== void 0 ? _d : []) {
                if (target.kind === 'context') {
                    const found = contexts.filter((context) => context.getName().get() === target.name);
                    plan.targets.push(Object.assign(Object.assign({}, target), { status: found.length > 0 ? 'matched' : 'missing', candidates: found.slice(0, 1).map((context) => this.candidateOf(context, context.getName().get(), 'path')) }));
                    if (found.length === 0)
                        plan.warnings.push(`this BOS has no context named "${target.name}" (${this.usesText(target)})`);
                    continue;
                }
                const candidates = target.node ? yield this.findCandidates(target.node, contexts) : [];
                const certain = candidates.filter((candidate) => candidate.by === 'staticId');
                const status = certain.length === 1 || candidates.length === 1 ? 'matched' : candidates.length > 1 ? 'ambiguous' : 'missing';
                plan.targets.push(Object.assign(Object.assign({}, target), { status, candidates: certain.length === 1 ? [certain[0], ...candidates.filter((c) => c !== certain[0])] : candidates }));
            }
            if (!plan.targets.some((target) => target.kind === 'anchor')) {
                plan.warnings.push('the analysis had no anchor: choose the node it works from after the import');
            }
            return plan;
        });
    }
    usesText(target) {
        return target.uses
            .map((use) => `${use.macro ? `macro "${use.macro}"` : use.workflow}.${use.path.join('.')} → ${use.parameter}`)
            .join(', ');
    }
    candidateOf(node, path, by) {
        spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(node);
        return Object.assign(Object.assign({}, (node._server_id !== undefined ? { serverId: node._server_id } : {})), { staticId: node.getId().get(), name: node.getName().get(), type: node.getType().get(), path,
            by });
    }
    /**
     * The nodes of this BOS that may be the node described: the node of the same id when this BOS
     * has it (a copy of the BOS it comes from), and the nodes reached by the same names and types
     * from a context of the same name. At most 20.
     */
    findCandidates(description, contexts) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const candidates = new Map();
            const add = (node, path) => {
                const id = node.getId().get();
                if (candidates.has(id) || candidates.size >= 20)
                    return;
                candidates.set(id, this.candidateOf(node, path, id === description.staticId ? 'staticId' : 'path'));
            };
            for (const path of (_a = description.paths) !== null && _a !== void 0 ? _a : []) {
                const roots = contexts.filter((context) => context.getName().get() === path.context.name && (!path.context.type || context.getType().get() === path.context.type));
                for (const context of roots) {
                    let level = [{ node: context, path: context.getName().get() }];
                    for (const step of path.steps) {
                        const next = new Map();
                        for (const current of level) {
                            let children = [];
                            try {
                                children = yield current.node.getChildrenInContext(context);
                            }
                            catch (_b) {
                                children = [];
                            }
                            for (const child of children) {
                                if (child.getName().get() !== step.name || child.getType().get() !== step.type)
                                    continue;
                                if (next.size < 50)
                                    next.set(child.getId().get(), { node: child, path: `${current.path} › ${step.name}` });
                            }
                        }
                        level = [...next.values()];
                        if (level.length === 0)
                            break;
                    }
                    for (const reached of level)
                        add(reached.node, reached.path);
                }
            }
            // The very node, when this process knows it and it is in one of these contexts.
            const known = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(description.staticId);
            if (known && !candidates.has(description.staticId)) {
                const contextIds = new Set(contexts.map((context) => context.getId().get()));
                const own = typeof known.getContextIds === 'function' ? known.getContextIds() : [];
                if (contextIds.has(description.staticId) || own.some((id) => contextIds.has(id)))
                    add(known, known.getName().get());
            }
            return [...candidates.values()];
        });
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
    importAnalysis(bundle, graph, options) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
        return __awaiter(this, void 0, void 0, function* () {
            if (!options || typeof options.contextName !== 'string' || options.contextName.trim() === '') {
                throw new AnalysisImportError(['the analysis context to import in ("contextName") is missing']);
            }
            const plan = yield this.planImport(bundle, graph);
            if (plan.problems.length > 0)
                throw new AnalysisImportError(plan.problems);
            const warnings = [...plan.warnings];
            const analysis = clone(bundle.analysis);
            const macros = clone((_b = inCallOrder((_a = bundle.macros) !== null && _a !== void 0 ? _a : [])) !== null && _b !== void 0 ? _b : []);
            delete analysis.analysisId;
            // ── Point the targets again ──
            const errors = [];
            const resolved = [];
            delete analysis.anchorNodeId;
            for (const target of plan.targets) {
                const given = (_c = options.targets) === null || _c === void 0 ? void 0 : _c[target.key];
                if (target.kind === 'context') {
                    const name = typeof given === 'string' && given.trim() ? given.trim() : (_d = target.name) !== null && _d !== void 0 ? _d : '';
                    if (name !== target.name)
                        this.applyParameter(analysis, macros, target, name);
                    resolved.push({ key: target.key, resolvedTo: name });
                    continue;
                }
                let node;
                if (isNode(given))
                    node = given;
                else if (typeof given === 'string' && given.trim())
                    node = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(given.trim());
                else if (given === undefined && target.status === 'matched')
                    node = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(target.candidates[0].staticId);
                if (typeof given === 'string' && given.trim() && !node) {
                    errors.push(`target "${target.key}": the node "${given}" is not loaded`);
                    continue;
                }
                const label = target.kind === 'anchor' ? 'the anchor' : `the node "${(_f = (_e = target.node) === null || _e === void 0 ? void 0 : _e.name) !== null && _f !== void 0 ? _f : target.key}" (${this.usesText(target)})`;
                if (!node) {
                    if (!options.allowUnresolved) {
                        errors.push(`${label} ${target.status === 'ambiguous' ? `matches ${target.candidates.length} nodes of this BOS: choose one` : 'was not found in this BOS: choose the node to use'}` +
                            ` (target "${target.key}")`);
                        continue;
                    }
                    warnings.push(`${label} has no node here: ${target.kind === 'anchor' ? 'the analysis is created without an anchor' : 'the parameter is left empty'}`);
                    if (target.kind === 'node')
                        this.applyParameter(analysis, macros, target, undefined);
                    resolved.push({ key: target.key });
                    continue;
                }
                spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(node);
                if (target.kind === 'anchor') {
                    analysis.anchorNodeId = node.getId().get();
                }
                else {
                    if (node._server_id === undefined) {
                        errors.push(`${label}: the node chosen has no server id yet`);
                        continue;
                    }
                    this.applyParameter(analysis, macros, target, node._server_id);
                }
                resolved.push({ key: target.key, resolvedTo: node.getName().get() });
            }
            if (errors.length > 0)
                throw new AnalysisImportError(errors);
            // ── The macros: create, reuse, replace, or import under another name ──
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const taken = new Set([...catalog.keys(), ...macros.map((macro) => macro.name)]);
            const renames = new Map();
            const actions = new Map();
            const bundled = new Map(macros.map((macro) => [macro.name, macro]));
            // In call order: what is done with a macro depends on what was done with those it calls.
            for (const planned of plan.macros) {
                const asked = (_g = options.macros) === null || _g === void 0 ? void 0 : _g[planned.name];
                // Reused as it is, it would call this BOS's macro and not the one imported beside it.
                const callsRenamed = (0, AnalysisFactoryService_1.calledMacroNames)((_h = bundled.get(planned.name)) === null || _h === void 0 ? void 0 : _h.blocks).some((called) => actions.get(called) === 'renamed');
                if (planned.status === 'missing')
                    actions.set(planned.name, 'created');
                else if (planned.status === 'same')
                    actions.set(planned.name, asked === 'rename' || (callsRenamed && asked !== 'reuse' && asked !== 'replace') ? 'renamed' : asked === 'replace' ? 'replaced' : 'reused');
                else
                    actions.set(planned.name, asked === 'reuse' ? 'reused' : asked === 'replace' ? 'replaced' : 'renamed');
                if (actions.get(planned.name) === 'renamed') {
                    let name = `${planned.name} (import)`;
                    for (let n = 2; taken.has(name); n++)
                        name = `${planned.name} (import ${n})`;
                    taken.add(name);
                    renames.set(planned.name, name);
                }
            }
            analysis.contextName = options.contextName.trim();
            if (options.analysisName && options.analysisName.trim())
                analysis.analysisName = options.analysisName.trim();
            analysis.status = 'Inactive';
            for (const workflow of WORKFLOWS) {
                const given = analysis[workflow];
                if (given && Array.isArray(given.blocks))
                    given.blocks = renameCalls(given.blocks, renames);
            }
            const created = [];
            const imported = [];
            try {
                for (const macro of macros) {
                    const action = (_j = actions.get(macro.name)) !== null && _j !== void 0 ? _j : 'created';
                    const config = Object.assign(Object.assign({}, macro), { name: (_k = renames.get(macro.name)) !== null && _k !== void 0 ? _k : macro.name, blocks: renameCalls(macro.blocks, renames) });
                    if (action === 'created' || action === 'renamed') {
                        created.push(yield this.macros.createMacro(graph, config));
                    }
                    else if (action === 'replaced') {
                        const node = yield this.macros.findMacroNode(graph, macro.name);
                        if (node)
                            yield this.macros.updateMacro(graph, node, config);
                    }
                    imported.push({ name: macro.name, importedAs: config.name, action });
                }
                const analysisNode = yield this.factory.createFromJSON(analysis, graph);
                (0, utils_1.logMessage)(`[AnalysisExport] Analysis "${analysis.analysisName}" imported in "${analysis.contextName}"`);
                return Object.assign({ analysisNode, macros: imported, targets: resolved, warnings }, (bundle.layout !== undefined ? { layout: bundle.layout } : {}));
            }
            catch (error) {
                // What this import created goes with it; a macro it replaced stays replaced.
                for (const macroNode of created.reverse()) {
                    try {
                        yield this.macros.deleteMacro(graph, macroNode, { force: true });
                    }
                    catch (cleanupError) {
                        console.error('[AnalysisExport] Could not remove a macro created by the failed import', cleanupError);
                    }
                }
                throw error;
            }
        });
    }
    /** Writes a target's new value where the bundle holds it; `undefined` empties the parameter. */
    applyParameter(analysis, macros, target, value) {
        var _a, _b, _c, _d, _e;
        for (const use of (_a = target.uses) !== null && _a !== void 0 ? _a : []) {
            const blocks = use.macro !== undefined
                ? (_b = macros.find((macro) => macro.name === use.macro)) === null || _b === void 0 ? void 0 : _b.blocks
                : use.workflow ? (_c = analysis[use.workflow]) === null || _c === void 0 ? void 0 : _c.blocks : undefined;
            const block = blockAt(blocks, (_d = use.path) !== null && _d !== void 0 ? _d : []);
            if (!block)
                continue;
            if (value === undefined) {
                if (block.parameters)
                    delete block.parameters[use.parameter];
            }
            else {
                block.parameters = Object.assign(Object.assign({}, ((_e = block.parameters) !== null && _e !== void 0 ? _e : {})), { [use.parameter]: value });
            }
        }
    }
}
exports.default = AnalysisExportService;
//# sourceMappingURL=AnalysisExportService.js.map