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
exports.MacroInUseError = exports.MacroConfigError = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const analysisMacro_1 = require("../constants/analysisMacro");
const macroLibrary_1 = require("./macroLibrary");
const covTarget_1 = require("./covTarget");
const utils_1 = require("./utils");
/** A macro the save refuses: its errors, as validateMacro gives them. */
class MacroConfigError extends Error {
    constructor(errors) {
        super(`Invalid macro:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'MacroConfigError';
        this.errors = errors;
    }
}
exports.MacroConfigError = MacroConfigError;
/** A macro that cannot be deleted because blocks call it: where from. */
class MacroInUseError extends Error {
    constructor(name, usage) {
        const callers = [
            ...usage.analyses.map((analysis) => `the analysis "${analysis.analysisName}" (${analysis.contextName})`),
            ...usage.macros.map((macro) => `the macro "${macro.name}"`),
        ];
        super(`The macro "${name}" is called by ${callers.join(', ')}: remove those calls first, or delete it anyway (force).`);
        this.name = 'MacroInUseError';
        this.usage = usage;
    }
}
exports.MacroInUseError = MacroInUseError;
/**
 * The macros of a BOS: workflows defined once (IMacroConfigJSON) and called by MACRO blocks from
 * any analysis or from other macros. A macro lives in the graph (see constants/analysisMacro): a
 * block that calls it keeps its id, and each run loads the macro as it then is — so saving a
 * macro changes what every block that calls it runs, with nothing to copy.
 */
class AnalysisMacroService {
    constructor(nodeManager, blockManager, factory) {
        this.nodeManager = nodeManager;
        this.blockManager = blockManager;
        this.factory = factory;
    }
    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────
    /** The macros of the graph, by name: what a config's MACRO blocks are checked against. */
    getCatalog(graph) {
        return (0, macroLibrary_1.loadMacroCatalog)(graph);
    }
    /** The macros of the graph, as a library lists them, by name. */
    listMacros(graph) {
        return __awaiter(this, void 0, void 0, function* () {
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const infos = [];
            for (const node of yield (0, macroLibrary_1.getMacroNodes)(graph)) {
                const entry = catalog.get(node.getName().get());
                if (!entry || entry.id !== node.getId().get())
                    continue;
                infos.push(this.infoOf(node, entry.signature));
            }
            return infos.sort((a, b) => a.name.localeCompare(b.name));
        });
    }
    /**
     * The macro node for a key: its server id, its id in the graph, or its name. Undefined when
     * the graph has no such macro.
     */
    findMacroNode(graph, key) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const wanted = String(key !== null && key !== void 0 ? key : '').trim();
            if (!wanted)
                return undefined;
            const nodes = yield (0, macroLibrary_1.getMacroNodes)(graph);
            return (_b = (_a = nodes.find((node) => node._server_id !== undefined && String(node._server_id) === wanted)) !== null && _a !== void 0 ? _a : nodes.find((node) => node.getId().get() === wanted)) !== null && _b !== void 0 ? _b : nodes.find((node) => node.getName().get() === wanted);
        });
    }
    /** A macro as the library lists it. */
    getMacroInfo(macroNode) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const signature = (0, macroLibrary_1.readMacroSignature)(macroNode);
            if (!signature)
                throw new Error(`The macro "${macroNode.getName().get()}" cannot be read: its signature is missing.`);
            // Under the names the macros it calls have now.
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(macroNode);
            return this.infoOf(macroNode, (_b = (_a = catalog.get(signature.name)) === null || _a === void 0 ? void 0 : _a.signature) !== null && _b !== void 0 ? _b : signature);
        });
    }
    infoOf(macroNode, signature) {
        var _a, _b, _c, _d, _e, _f;
        let blockCount = 0;
        try {
            blockCount = Number(JSON.parse((_c = (_b = (_a = macroNode.info.signature) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : '{}').blockCount) || 0;
        }
        catch (_g) {
            blockCount = 0;
        }
        return Object.assign(Object.assign(Object.assign({}, signature), (macroNode._server_id !== undefined ? { id: macroNode._server_id } : {})), { staticId: macroNode.getId().get(), lastUpdate: Number((_f = (_e = (_d = macroNode.info.lastUpdate) === null || _d === void 0 ? void 0 : _d.get) === null || _e === void 0 ? void 0 : _e.call(_d)) !== null && _f !== void 0 ? _f : 0), blockCount });
    }
    /**
     * A macro's config, read back from the graph: what createMacro / updateMacro take, with the
     * macros it calls under the names they have now.
     */
    getMacroConfig(macroNode) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            this.assertMacro(macroNode);
            const bodyNode = yield (0, macroLibrary_1.currentMacroBody)(macroNode);
            const workflow = bodyNode
                ? this.nodeManager.workflowToConfig(yield this.blockManager.loadWorkflowDAG(bodyNode))
                : { blocks: [] };
            return Object.assign(Object.assign({ name: macroNode.getName().get(), description: String((_c = (_b = (_a = macroNode.info.description) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : '') }, (workflow.outputRef ? { outputRef: workflow.outputRef } : {})), { blocks: workflow.blocks });
        });
    }
    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────
    /** What keeps this config from being created as a macro of the graph; [] when it can be. */
    validateNewMacro(graph, config) {
        return __awaiter(this, void 0, void 0, function* () {
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            return this.errorsOf(config, catalog);
        });
    }
    errorsOf(config, catalog, replaces) {
        const errors = this.factory.validateMacro(config, catalog, { replaces });
        const name = typeof (config === null || config === void 0 ? void 0 : config.name) === 'string' ? config.name.trim() : '';
        if (name && name !== replaces && catalog.has(name)) {
            errors.unshift(`macro: a macro named "${name}" already exists — a macro's name is what blocks call it by`);
        }
        return errors;
    }
    /**
     * Creates a macro in the graph. Throws a MacroConfigError when the config is refused (its
     * blocks, its inputs, its output, a name already taken).
     */
    createMacro(graph, config) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const errors = this.errorsOf(config, catalog);
            if (errors.length > 0)
                throw new MacroConfigError(errors);
            const context = yield (0, macroLibrary_1.getOrCreateMacroContext)(graph);
            const macroId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
                name: config.name,
                type: analysisMacro_1.ANALYSIS_MACRO_NODE_TYPE,
                description: (_a = config.description) !== null && _a !== void 0 ? _a : '',
                signature: '',
                lastUpdate: 0,
            });
            const macroNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(macroId);
            if (!macroNode)
                throw new Error('Failed to create the macro node');
            try {
                yield this.writeBody(macroNode, context, config, catalog);
                // Listed once it is whole: a library read meanwhile does not see a macro without blocks.
                yield context.addChildInContext(macroNode, analysisMacro_1.MACRO_CONTEXT_TO_MACRO_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, context);
            }
            catch (error) {
                (0, macroLibrary_1.markMacroDeleted)(macroNode);
                throw error;
            }
            (0, utils_1.logMessage)(`[AnalysisMacro] Macro "${config.name}" created`);
            return macroNode;
        });
    }
    /**
     * Saves a macro again: its blocks, its description, and its name when the config gives
     * another (the blocks that call it keep its id, so they follow). Every block that calls it runs
     * the new blocks at its next run. Throws a MacroConfigError when the config is refused — the
     * calls the change breaks do not refuse it: checkMacroChange lists them before.
     */
    updateMacro(graph, macroNode, config) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            this.assertMacro(macroNode);
            const previousName = macroNode.getName().get();
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const errors = this.errorsOf(config, catalog, previousName);
            if (errors.length > 0)
                throw new MacroConfigError(errors);
            const context = yield (0, macroLibrary_1.getOrCreateMacroContext)(graph);
            yield this.writeBody(macroNode, context, config, catalog, previousName);
            macroNode.info.name.set(config.name);
            if (macroNode.info.description)
                macroNode.info.description.set((_a = config.description) !== null && _a !== void 0 ? _a : '');
            else
                macroNode.info.add_attr('description', (_b = config.description) !== null && _b !== void 0 ? _b : '');
            yield this.refreshCallerSignatures(graph, macroNode);
            yield this.touchCallers(graph, macroNode);
            (0, utils_1.logMessage)(`[AnalysisMacro] Macro "${config.name}" updated${previousName !== config.name ? ` (was "${previousName}")` : ''}`);
            return macroNode;
        });
    }
    /**
     * Writes again the signature of the macros that call the macro, directly or through others:
     * the type of their output and whether they write may come from it, and a block that calls
     * one of them is checked against that signature. Innermost first, each read from its blocks.
     */
    refreshCallerSignatures(graph, macroNode) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const reaching = yield this.macrosReaching(graph, macroNode);
                reaching.delete(macroNode.getId().get());
                let pending = (yield (0, macroLibrary_1.getMacroNodes)(graph)).filter((node) => reaching.has(node.getId().get()));
                // A caller is written once the callers it calls itself are: at most one pass per macro.
                for (let pass = 0; pass < 50 && pending.length > 0; pass++) {
                    const waiting = new Set(pending.map((node) => node.getId().get()));
                    const ready = pending.filter((node) => !(0, macroLibrary_1.readUsedMacroIds)(node).some((id) => waiting.has(id) && id !== node.getId().get()));
                    if (ready.length === 0)
                        break;
                    for (const node of ready) {
                        const config = yield this.getMacroConfig(node);
                        const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
                        const others = new Map([...catalog].filter(([name]) => name !== config.name));
                        const signature = this.factory.macroSignature(config, others);
                        node.info.signature.set(JSON.stringify(Object.assign(Object.assign({}, signature), { blockCount: (0, covTarget_1.allBlocks)(config.blocks).length })));
                    }
                    pending = pending.filter((node) => !ready.includes(node));
                }
            }
            catch (error) {
                console.error('[AnalysisMacro] Could not refresh the signatures of the macros that call the macro', error);
            }
        });
    }
    /**
     * Builds the macro's blocks in a new body, then makes it the macro's body and drops the old
     * one: a workflow loaded meanwhile reads a whole body, the old one or the new one. Writes the
     * macro's signature, the macros it calls and its revision.
     */
    writeBody(macroNode, context, config, catalog, previousName) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            // The macros it may call: the library without itself.
            const others = new Map([...catalog].filter(([name]) => name !== config.name && name !== previousName));
            const previousBodies = yield macroNode.getChildren(analysisMacro_1.MACRO_TO_BODY_RELATION);
            const revision = Math.max(Date.now(), Number((_c = (_b = (_a = macroNode.info.lastUpdate) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : 0) + 1);
            const bodyId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
                name: analysisMacro_1.ANALYSIS_MACRO_BODY_NODE_NAME,
                type: analysisMacro_1.ANALYSIS_MACRO_BODY_NODE_TYPE,
                revision,
            });
            const bodyNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(bodyId);
            if (!bodyNode)
                throw new Error('Failed to create the macro body node');
            const usedIds = yield this.factory.buildMacroBody(bodyNode, context, config, others);
            yield macroNode.addChildInContext(bodyNode, analysisMacro_1.MACRO_TO_BODY_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, context);
            for (const previous of previousBodies) {
                try {
                    yield previous.removeFromGraph();
                }
                catch (error) {
                    console.error('[AnalysisMacro] Could not remove a previous body of the macro', error);
                }
            }
            const signature = this.factory.macroSignature(config, others);
            const stored = JSON.stringify(Object.assign(Object.assign({}, signature), { blockCount: (0, covTarget_1.allBlocks)(config.blocks).length }));
            if (macroNode.info.signature)
                macroNode.info.signature.set(stored);
            else
                macroNode.info.add_attr('signature', stored);
            if (!macroNode.info.usedMacros)
                macroNode.info.add_attr('usedMacros', '[]');
            (0, macroLibrary_1.writeUsedMacroIds)(macroNode, usedIds);
            if (macroNode.info.lastUpdate)
                macroNode.info.lastUpdate.set(revision);
            else
                macroNode.info.add_attr('lastUpdate', revision);
        });
    }
    /**
     * Deletes a macro. Refused (MacroInUseError) while blocks call it, unless `force`: the blocks
     * that call it then fail at their next run, saying the macro no longer exists.
     */
    deleteMacro(graph, macroNode, options = {}) {
        return __awaiter(this, void 0, void 0, function* () {
            this.assertMacro(macroNode);
            const usage = yield this.getMacroUsage(graph, macroNode);
            if (!options.force && usage.analyses.length + usage.macros.length > 0) {
                throw new MacroInUseError(macroNode.getName().get(), usage);
            }
            (0, macroLibrary_1.markMacroDeleted)(macroNode);
            yield this.touchCallers(graph, macroNode);
            yield macroNode.removeFromGraph();
            (0, utils_1.logMessage)(`[AnalysisMacro] Macro "${macroNode.getName().get()}" deleted`);
        });
    }
    assertMacro(macroNode) {
        if (!(0, macroLibrary_1.isLiveMacroNode)(macroNode))
            throw new Error('Node is not a macro');
    }
    // ─────────────────────────────────────────────────────
    //  WHO CALLS A MACRO
    // ─────────────────────────────────────────────────────
    /** The analysis nodes of the graph, each with its context. */
    analysisNodes(graph) {
        return __awaiter(this, void 0, void 0, function* () {
            const found = [];
            for (const contextNode of yield this.nodeManager.getContexts(graph)) {
                for (const analysisNode of yield this.nodeManager.getAnalysisNodesByContextNode(contextNode)) {
                    found.push({ analysisNode, contextNode });
                }
            }
            return found;
        });
    }
    /** The analyses and macros whose blocks call the macro directly. */
    getMacroUsage(graph, macroNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const id = macroNode.getId().get();
            const usage = { analyses: [], macros: [] };
            for (const { analysisNode, contextNode } of yield this.analysisNodes(graph)) {
                if (!(0, macroLibrary_1.readUsedMacroIds)(analysisNode).includes(id))
                    continue;
                usage.analyses.push(Object.assign(Object.assign(Object.assign(Object.assign({}, (analysisNode._server_id !== undefined ? { analysisId: analysisNode._server_id } : {})), { analysisName: analysisNode.getName().get() }), (contextNode._server_id !== undefined ? { contextId: contextNode._server_id } : {})), { contextName: contextNode.getName().get(), active: yield this.isActive(analysisNode) }));
            }
            for (const other of yield (0, macroLibrary_1.getMacroNodes)(graph)) {
                if (other === macroNode || !(0, macroLibrary_1.readUsedMacroIds)(other).includes(id))
                    continue;
                usage.macros.push(Object.assign(Object.assign({}, (other._server_id !== undefined ? { id: other._server_id } : {})), { name: other.getName().get() }));
            }
            return usage;
        });
    }
    isActive(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                return yield this.nodeManager.isAnalysisActive(analysisNode);
            }
            catch (_a) {
                return false;
            }
        });
    }
    /** The macro and the macros that end up calling it, through any number of macros: their ids. */
    macrosReaching(graph, macroNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const nodes = yield (0, macroLibrary_1.getMacroNodes)(graph);
            const reaching = new Set([macroNode.getId().get()]);
            let grew = true;
            while (grew) {
                grew = false;
                for (const node of nodes) {
                    const id = node.getId().get();
                    if (reaching.has(id))
                        continue;
                    if ((0, macroLibrary_1.readUsedMacroIds)(node).some((used) => reaching.has(used))) {
                        reaching.add(id);
                        grew = true;
                    }
                }
            }
            return reaching;
        });
    }
    /**
     * Tells the organ that the analyses that run the macro — directly or through other macros —
     * and are bound on a change of value have changed: it binds them again at its next sync, on
     * what their COV block gives now. The others read the macro again at each run anyway.
     */
    touchCallers(graph, macroNode) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const reaching = yield this.macrosReaching(graph, macroNode);
                for (const { analysisNode } of yield this.analysisNodes(graph)) {
                    if (!(0, macroLibrary_1.readUsedMacroIds)(analysisNode).some((id) => reaching.has(id)))
                        continue;
                    const triggers = yield this.nodeManager.getTriggerConfigs(analysisNode);
                    if (triggers.some((trigger) => trigger.type === 'COV'))
                        this.nodeManager.setLastUpdate(analysisNode);
                }
            }
            catch (error) {
                console.error('[AnalysisMacro] Could not tell the analyses that call the macro that it changed', error);
            }
        });
    }
    /**
     * What saving `config` in place of the macro would do: whether it would be saved, and the
     * analyses and macros that call it that it would break — an input it now requires that they do
     * not wire, a link whose type no longer fits, a parameter it now requires… What a call gives
     * to an input or a parameter the macro no longer has is not a problem: nothing reads it.
     * Reads only.
     */
    checkMacroChange(graph, macroNode, config) {
        return __awaiter(this, void 0, void 0, function* () {
            this.assertMacro(macroNode);
            const currentName = macroNode.getName().get();
            const catalog = yield (0, macroLibrary_1.loadMacroCatalog)(graph);
            const usage = yield this.getMacroUsage(graph, macroNode);
            const callers = usage.analyses.length + usage.macros.length;
            const errors = this.errorsOf(config, catalog, currentName);
            if (errors.length > 0)
                return { errors, broken: [], callers };
            const others = new Map([...catalog].filter(([name]) => name !== config.name && name !== currentName));
            const signature = this.factory.macroSignature(config, others);
            // The library once saved, the macro still under the name the stored calls give it.
            const changed = new Map(catalog);
            changed.set(currentName, { id: macroNode.getId().get(), signature: Object.assign(Object.assign({}, signature), { name: currentName }) });
            const id = macroNode.getId().get();
            const broken = [];
            for (const { analysisNode, contextNode } of yield this.analysisNodes(graph)) {
                if (!(0, macroLibrary_1.readUsedMacroIds)(analysisNode).includes(id))
                    continue;
                let stored;
                try {
                    spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(analysisNode);
                    stored = yield this.nodeManager.getAnalyticDetails(analysisNode);
                }
                catch (_a) {
                    continue; // an analysis that cannot be read is not this change's doing
                }
                const before = new Set(this.factory.validateConfig(stored, { macros: catalog }));
                const pruned = pruneCalls(stored, currentName, signature);
                const problems = this.factory.validateConfig(pruned, { macros: changed }).filter((error) => !before.has(error));
                if (problems.length === 0)
                    continue;
                broken.push(Object.assign(Object.assign({}, (analysisNode._server_id !== undefined ? { analysisId: analysisNode._server_id } : {})), { analysisName: analysisNode.getName().get(), contextName: contextNode.getName().get(), active: yield this.isActive(analysisNode), problems }));
            }
            for (const other of yield (0, macroLibrary_1.getMacroNodes)(graph)) {
                if (other === macroNode || !(0, macroLibrary_1.readUsedMacroIds)(other).includes(id))
                    continue;
                let stored;
                try {
                    stored = yield this.getMacroConfig(other);
                }
                catch (_b) {
                    continue;
                }
                const before = new Set(this.factory.validateMacro(stored, catalog, { replaces: stored.name }));
                const pruned = Object.assign(Object.assign({}, stored), { blocks: pruneBlocks(stored.blocks, currentName, signature) });
                const problems = this.factory.validateMacro(pruned, changed, { replaces: stored.name }).filter((error) => !before.has(error));
                if (problems.length > 0)
                    broken.push({ macroName: stored.name, problems });
            }
            return { errors: [], signature, broken, callers };
        });
    }
}
exports.default = AnalysisMacroService;
/**
 * The blocks, with the calls to the macro `name` left as a read would give them once the macro
 * has `signature`: without what they give to an input or a parameter it no longer has.
 */
function pruneBlocks(blocks, name, signature) {
    const inputs = new Set(signature.inputs.map((input) => input.name));
    const parameters = new Set(signature.parameters.map((parameter) => parameter.name));
    const keep = (record, names) => {
        if (!record || typeof record !== 'object')
            return record;
        const kept = Object.entries(record).filter(([key]) => names.has(key));
        return kept.length > 0 ? Object.fromEntries(kept) : undefined;
    };
    return (blocks !== null && blocks !== void 0 ? blocks : []).map((block) => {
        const copy = Object.assign({}, block);
        if ((0, analysisMacro_1.isMacroBlock)(block.algorithmName) && typeof block.macro === 'string' && block.macro.trim() === name) {
            for (const [field, names] of [['macroInputs', inputs], ['parameters', parameters], ['parameterInputs', parameters]]) {
                const kept = keep(block[field], names);
                if (kept === undefined)
                    delete copy[field];
                else
                    copy[field] = kept;
            }
        }
        for (const slot of ['subWorkflow', 'thenWorkflow', 'elseWorkflow']) {
            const sub = block[slot];
            if (sub && Array.isArray(sub.blocks))
                copy[slot] = Object.assign(Object.assign({}, sub), { blocks: pruneBlocks(sub.blocks, name, signature) });
        }
        return copy;
    });
}
function pruneCalls(config, name, signature) {
    const copy = Object.assign({}, config);
    for (const workflow of ['worknodeResolver', 'inputWorkflow', 'executionWorkflow']) {
        const given = config[workflow];
        if (given && Array.isArray(given.blocks))
            copy[workflow] = Object.assign(Object.assign({}, given), { blocks: pruneBlocks(given.blocks, name, signature) });
    }
    return copy;
}
//# sourceMappingURL=AnalysisMacroService.js.map