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
exports.AnalysisConfigError = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const AnalysisFactoryService_1 = require("./AnalysisFactoryService");
const macroLibrary_1 = require("./macroLibrary");
const WorkflowBlockManagerService_1 = require("./WorkflowBlockManagerService");
const AnalysisExecutionService_1 = require("./AnalysisExecutionService");
/**
 * Simulating an analysis that is not created: its JSON config is run on the building's real nodes,
 * as a dry run — it writes nothing (see AnalysisRunOptions.dryRun) — and is not kept anywhere.
 *
 * The analysis is built by the same factory as a creation (same checks, same errors: what is
 * simulated is what would be created), but in a private graph of its own that is never sent to
 * the hub: a model reaches the hub only once it has a server id, that is once a synced model
 * points at it. So the one link a creation makes to the building — its anchor, attached to the
 * target node — is not made: the target is given to the run instead. Once the run is over, the
 * private nodes are taken out of SpinalGraphService's index, so nothing of them is left.
 */
/** A config the factory refuses: its errors, as validateConfig gives them. */
class AnalysisConfigError extends Error {
    constructor(errors) {
        super(`Invalid analysis config:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'AnalysisConfigError';
        this.errors = errors;
    }
}
exports.AnalysisConfigError = AnalysisConfigError;
class AnalysisSimulationService {
    constructor(nodeManager, registry) {
        this.factory = new AnalysisFactoryService_1.default(nodeManager, new WorkflowBlockManagerService_1.default(), registry);
        this.executions = new AnalysisExecutionService_1.default(nodeManager, registry);
    }
    /**
     * What keeps this config from being simulated (or created): [] when it can run. Its MACRO
     * blocks are checked against the macros given — not at all without them.
     */
    validate(config, options = {}) {
        return this.factory.validateConfig(prepare(config), options);
    }
    /**
     * Runs the config as a dry run on the building, without creating it. Throws an
     * AnalysisConfigError when the config is refused, an Error when there is no node to run on.
     */
    simulate(config, options = {}) {
        var _a, _b, _c, _d, _e;
        return __awaiter(this, void 0, void 0, function* () {
            const prepared = prepare(config);
            // The macros it calls are the building's: read where the run takes place, not in the
            // private graph the analysis is built in.
            const macros = (0, AnalysisFactoryService_1.callsMacros)(prepared.worknodeResolver, prepared.inputWorkflow, prepared.executionWorkflow)
                ? yield (0, macroLibrary_1.loadMacroCatalog)((_c = (_b = (_a = options.graph) !== null && _a !== void 0 ? _a : (0, macroLibrary_1.processGraph)()) !== null && _b !== void 0 ? _b : options.anchorTarget) !== null && _c !== void 0 ? _c : safeNode(config.anchorNodeId))
                : undefined;
            const errors = this.factory.validateConfig(prepared, { macros });
            if (errors.length)
                throw new AnalysisConfigError(errors);
            const anchorTarget = (_d = options.anchorTarget) !== null && _d !== void 0 ? _d : findAnchorTarget(config.anchorNodeId);
            const graph = new spinal_env_viewer_graph_service_1.SpinalGraph('analysis-simulation');
            try {
                const analysisNode = yield this.factory.createFromJSON(prepared, graph, { macros });
                return yield this.executions.executeAnalysis(analysisNode, {
                    dryRun: true,
                    anchorTarget,
                    trace: (_e = options.trace) !== null && _e !== void 0 ? _e : true,
                    referenceTime: options.referenceTime,
                });
            }
            finally {
                yield forgetPrivateNodes(graph);
            }
        });
    }
}
exports.default = AnalysisSimulationService;
/**
 * The config as it is built for a simulation: no anchor link (the target is given to the run),
 * no triggers (they do not change a run, and an unfinished one must not stop a simulation),
 * never Active, and a name and context even when the draft has none yet.
 */
function prepare(config) {
    const raw = (config !== null && config !== void 0 ? config : {});
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { anchorNodeId, triggers, status, analysisId, reports } = raw, rest = __rest(raw, ["anchorNodeId", "triggers", "status", "analysisId", "reports"]);
    return Object.assign(Object.assign({}, rest), { contextName: typeof raw.contextName === 'string' && raw.contextName.trim() ? raw.contextName : 'Simulation', analysisName: typeof raw.analysisName === 'string' && raw.analysisName.trim() ? raw.analysisName : 'Simulation', status: 'Inactive' });
}
/** The node of an id, when SpinalGraphService knows it. */
function safeNode(anchorNodeId) {
    const id = anchorNodeId === undefined || anchorNodeId === null ? '' : String(anchorNodeId).trim();
    return id ? spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(id) : undefined;
}
function findAnchorTarget(anchorNodeId) {
    const id = anchorNodeId === undefined || anchorNodeId === null ? '' : String(anchorNodeId).trim();
    if (!id) {
        throw new Error('No node to run on: give the analysis its entity (anchorNodeId) — a simulation runs on the building\'s nodes.');
    }
    const node = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(id);
    if (!node) {
        throw new Error(`Node "${id}" (anchorNodeId) is not loaded: load it in SpinalGraphService before simulating.`);
    }
    return node;
}
/**
 * Takes the nodes of a private graph out of SpinalGraphService's index, where creating them put
 * them. Stops at any node that has a server id: such a node is the hub's, not the simulation's.
 */
function forgetPrivateNodes(graph) {
    var _a, _b, _c, _d;
    return __awaiter(this, void 0, void 0, function* () {
        const index = (_a = spinal_env_viewer_graph_service_1.SpinalGraphService.nodes) !== null && _a !== void 0 ? _a : {};
        const infos = spinal_env_viewer_graph_service_1.SpinalGraphService.nodesInfo;
        const seen = new Set();
        let generation = [];
        try {
            generation = yield graph.getChildren();
        }
        catch (_e) {
            return;
        }
        while (generation.length) {
            const next = [];
            for (const node of generation) {
                if (!node || seen.has(node) || node._server_id)
                    continue;
                seen.add(node);
                const id = (_d = (_c = (_b = node.getId) === null || _b === void 0 ? void 0 : _b.call(node)) === null || _c === void 0 ? void 0 : _c.get) === null || _d === void 0 ? void 0 : _d.call(_c);
                if (id) {
                    if (index[id] === node)
                        delete index[id];
                    if (infos && infos[id])
                        delete infos[id];
                }
                try {
                    next.push(...(yield node.getChildren()));
                }
                catch (_f) {
                    /* a relation that cannot be read holds nothing of ours */
                }
            }
            generation = next;
        }
    });
}
//# sourceMappingURL=AnalysisSimulationService.js.map