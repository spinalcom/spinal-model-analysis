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
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const analysisTrigger_1 = require("../constants/analysisTrigger");
const WorkflowBlockManagerService_1 = require("./WorkflowBlockManagerService");
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
const core_1 = require("../algorithms/definitions/core");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const workNodes_1 = require("./workNodes");
const covTarget_1 = require("./covTarget");
/**
 * Service responsible for managing trigger configurations on analysis nodes.
 *
 * Trigger configs are stored as a JSON attribute on the analysis trigger node.
 * The orchestrator program uses this service to:
 * 1. Load trigger configurations for an analysis
 * 2. For COV triggers, resolve the models to bind on: what the block each trigger names gives
 *    (or, for an analysis saved before 3.11.0, the register its input workflow sets)
 */
class AnalysisTriggerService {
    constructor(nodeManager, registry) {
        this.nodeManager = nodeManager;
        this.blockManager = new WorkflowBlockManagerService_1.default();
        this.executor = new WorkflowExecutionService_1.default(registry);
    }
    // ─────────────────────────────────────────────────────
    //  TRIGGER CONFIGURATION STORAGE
    // ─────────────────────────────────────────────────────
    /**
     * Stores trigger configurations on the analysis trigger node.
     * @param analysisNode - The analysis node
     * @param triggers - Array of trigger configurations
     */
    setTriggerConfig(analysisNode, triggers) {
        return __awaiter(this, void 0, void 0, function* () {
            const triggerNode = yield this.nodeManager.getAnalysisTriggerNode(analysisNode);
            yield spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(triggerNode, analysisTrigger_1.TRIGGER_CATEGORY, { [analysisTrigger_1.TRIGGER_ATTR_CONFIGS]: JSON.stringify(triggers) });
        });
    }
    /**
     * Loads trigger configurations from the analysis trigger node.
     * @param analysisNode - The analysis node
     * @returns Array of resolved trigger configs
     */
    getTriggerConfig(analysisNode) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const triggerNode = yield this.nodeManager.getAnalysisTriggerNode(analysisNode);
            const attrs = yield spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(triggerNode, analysisTrigger_1.TRIGGER_CATEGORY);
            const configAttr = attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisTrigger_1.TRIGGER_ATTR_CONFIGS; });
            if (!configAttr)
                return [];
            const raw = (_a = configAttr.value) === null || _a === void 0 ? void 0 : _a.get();
            if (typeof raw !== 'string')
                return [];
            const parsed = JSON.parse(raw);
            return parsed.map((t) => this.normalizeTriggerConfig(t));
        });
    }
    /**
     * Checks whether an analysis has a specific trigger type configured.
     */
    hasTriggerType(analysisNode, type) {
        return __awaiter(this, void 0, void 0, function* () {
            const triggers = yield this.getTriggerConfig(analysisNode);
            return triggers.some((t) => t.type === type);
        });
    }
    // ─────────────────────────────────────────────────────
    //  COV BINDING RESOLUTION
    // ─────────────────────────────────────────────────────
    /**
     * Resolves the input register models for COV binding, for every current work node, and
     * logs the work nodes it had to skip. Kept for callers that bind once; an organ that keeps
     * its binds in sync with new work nodes uses resolveCOVWorkNodes + resolveCOVBindings.
     *
     * @param analysisNode - The analysis node
     * @returns Array of COV binding results (one per work node and COV trigger)
     */
    resolveInputRegistersForBinding(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const { bindings, skipped } = yield this.resolveCOVBindings(analysisNode);
            for (const skip of skipped) {
                console.warn(`[AnalysisTrigger] Skipping work node "${skip.workNode.getName().get()}" for COV binding — ${skip.reason}`);
            }
            return bindings;
        });
    }
    /**
     * The analysis's CURRENT work nodes: its anchor target run through the worknode resolver.
     * Cheap compared to resolveCOVBindings (no input workflow), so an organ can call it on every
     * sync to notice work nodes that appeared or disappeared since it bound them — e.g. tickets
     * created after the organ started.
     */
    resolveCOVWorkNodes(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            const targets = yield anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION);
            if (targets.length === 0) {
                throw new Error(`Analysis "${analysisNode.getName().get()}" anchor has no linked target node`);
            }
            return this.resolveWorkNodes(analysisNode, targets[0]);
        });
    }
    /**
     * The models the COV triggers of each work node bind on: one binding per (work node, COV
     * trigger). A trigger that names a block (blockRef) binds on what that block gives, computed by
     * running only it and the blocks it depends on, writing nothing; one saved with a register
     * (before 3.11.0) on what the input workflow puts in it. A work node that does not give a
     * trigger its model is reported in `skipped` (not thrown) — the others still bind. Nothing is
     * logged: the caller decides how to report skips.
     *
     * @param workNodes - Only these work nodes (e.g. the new ones since the last pass); default:
     *                    all current work nodes (resolveCOVWorkNodes).
     */
    resolveCOVBindings(analysisNode, workNodes) {
        return __awaiter(this, void 0, void 0, function* () {
            const triggers = yield this.getTriggerConfig(analysisNode);
            const covTriggers = triggers.filter((t) => t.type === analysisTrigger_1.TRIGGER_TYPE.COV);
            if (covTriggers.length === 0)
                return { bindings: [], skipped: [] };
            // A trigger that names nothing is a config error, not work-node specific: fail loudly.
            for (const trigger of covTriggers) {
                if (!trigger.blockRef && !trigger.inputRegister) {
                    throw new Error(`COV trigger${trigger.id ? ` "${trigger.id}"` : ''} names no block (blockRef)`);
                }
            }
            const blockTriggers = covTriggers.filter((t) => t.blockRef);
            const registerTriggers = covTriggers.filter((t) => !t.blockRef);
            // The blocks to run for the triggers that name one: theirs and those they depend on, once.
            let cone = { blocks: [] };
            const targetIds = new Map();
            const namedBlocks = blockTriggers.filter((t) => t.blockRef !== covTarget_1.COV_WORK_NODE_REF);
            if (namedBlocks.length > 0) {
                const executionDAG = yield this.blockManager.loadWorkflowDAG(yield this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode));
                const needed = new Set();
                for (const trigger of namedBlocks) {
                    const target = executionDAG.blocks.find((block) => block.name === trigger.blockRef);
                    if (!target) {
                        throw new Error(`COV trigger${trigger.id ? ` "${trigger.id}"` : ''}: blockRef "${trigger.blockRef}" ` +
                            'is not a top-level block of the execution workflow');
                    }
                    targetIds.set(trigger.blockRef, target.id);
                    for (const block of (0, covTarget_1.upstreamBlocks)(executionDAG.blocks, target.id))
                        needed.add(block.id);
                }
                cone = { blocks: executionDAG.blocks.filter((block) => needed.has(block.id)) };
            }
            const nodes = workNodes !== null && workNodes !== void 0 ? workNodes : (yield this.resolveCOVWorkNodes(analysisNode));
            const bindings = [];
            const skipped = [];
            if (nodes.length === 0)
                return { bindings, skipped };
            // Read once and run on every work node, rather than read again for each of them.
            const inputDAG = registerTriggers.length > 0
                ? yield this.blockManager.loadWorkflowDAG(yield this.nodeManager.getAnalysisInputNode(analysisNode))
                : undefined;
            // One pass over the work nodes is one run, as far as what the blocks compute once goes.
            const runCache = (0, core_1.createRunCache)();
            for (const workNode of nodes) {
                if (blockTriggers.length > 0) {
                    yield this.bindBlockTriggers(blockTriggers, cone, targetIds, workNode, runCache, bindings, skipped);
                }
                if (!inputDAG)
                    continue;
                let inputRegisters;
                try {
                    inputRegisters = yield this.executeInputWorkflow(inputDAG, workNode, runCache);
                }
                catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    skipped.push({ workNode, reason: `input workflow failed: ${message}` });
                    continue;
                }
                for (const trigger of registerTriggers) {
                    const register = trigger.inputRegister;
                    if (!inputRegisters.has(register)) {
                        skipped.push({
                            workNode,
                            triggerId: trigger.id,
                            inputRegister: register,
                            reason: `input register "${register}" was not produced` +
                                `${trigger.id ? ` (trigger "${trigger.id}")` : ''}. ` +
                                `Available: [${[...inputRegisters.keys()].join(', ')}]`,
                        });
                        continue;
                    }
                    bindings.push({
                        workNode,
                        triggerId: trigger.id,
                        inputRegister: register,
                        threshold: trigger.threshold,
                        model: inputRegisters.get(register),
                    });
                }
            }
            return { bindings, skipped };
        });
    }
    /**
     * Binds the triggers that name a block, on one work node: runs the blocks they need (`cone`),
     * writing nothing — a block that writes or acts does not run, and what depends on it gets no
     * value — then takes the model of what each named block gave.
     */
    bindBlockTriggers(triggers, cone, targetIds, workNode, runCache, bindings, skipped) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const failures = [];
            const context = {
                workNode,
                inputRegisters: new Map(),
                blockOutputs: new Map(),
                failures,
                execution: Object.assign(Object.assign({}, this.getDefaultExecutionMetadata()), { runCache, errorPolicy: 'continue', dryRun: { journal: { write: () => undefined } } }),
            };
            if (cone.blocks.length > 0) {
                try {
                    yield this.executor.executeDAG(cone, context);
                }
                catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    for (const trigger of triggers) {
                        skipped.push({ workNode, triggerId: trigger.id, inputRegister: trigger.inputRegister, reason: `the blocks before it failed: ${message}` });
                    }
                    return;
                }
            }
            for (const trigger of triggers) {
                const ref = trigger.blockRef;
                const name = (_a = trigger.inputRegister) !== null && _a !== void 0 ? _a : ref;
                const skip = (reason) => skipped.push({ workNode, triggerId: trigger.id, inputRegister: name, reason: `block "${ref}": ${reason}` });
                const value = ref === covTarget_1.COV_WORK_NODE_REF ? workNode : context.blockOutputs.get(targetIds.get(ref));
                if (ref !== covTarget_1.COV_WORK_NODE_REF && !context.blockOutputs.has(targetIds.get(ref))) {
                    const failure = rootFailure(failures, targetIds.get(ref));
                    skip(failure ? `it gave nothing (${describeFailure(failure)})` : 'it gave nothing');
                    continue;
                }
                let found;
                try {
                    found = yield (0, covTarget_1.bindableModelOf)(value);
                }
                catch (error) {
                    skip(error instanceof Error ? error.message : String(error));
                    continue;
                }
                if ('reason' in found) {
                    skip(found.reason);
                    continue;
                }
                bindings.push({
                    workNode,
                    triggerId: trigger.id,
                    blockRef: ref,
                    inputRegister: name,
                    threshold: trigger.threshold,
                    model: found.model,
                });
            }
        });
    }
    // ─────────────────────────────────────────────────────
    //  PRIVATE HELPERS
    // ─────────────────────────────────────────────────────
    resolveWorkNodes(analysisNode, targetNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolverNode = yield this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);
            const dag = yield this.blockManager.loadWorkflowDAG(resolverNode);
            if (dag.blocks.length === 0) {
                return [targetNode];
            }
            const context = {
                workNode: targetNode,
                inputRegisters: new Map(),
                blockOutputs: new Map(),
                // The resolver decides WHAT gets bound — fail fast, like AnalysisExecutionService. Under
                // 'continue' a failing resolver left no output, and the fallback below bound the anchor
                // target instead of the real work nodes.
                execution: Object.assign(Object.assign({}, this.getDefaultExecutionMetadata()), { errorPolicy: 'stop' }),
            };
            yield this.executor.executeDAG(dag, context);
            // The output of the resolver's output block: its outputRef, else its last block.
            return (0, workNodes_1.toWorkNodes)(context.blockOutputs.get((0, workNodes_1.resolverOutputBlock)(dag).id));
        });
    }
    executeInputWorkflow(dag, workNode, runCache) {
        return __awaiter(this, void 0, void 0, function* () {
            if (dag.blocks.length === 0) {
                return new Map();
            }
            const context = {
                workNode,
                inputRegisters: new Map(),
                blockOutputs: new Map(),
                execution: Object.assign(Object.assign({}, this.getDefaultExecutionMetadata()), { runCache }),
            };
            yield this.executor.executeDAG(dag, context);
            return context.inputRegisters;
        });
    }
    normalizeTriggerConfig(trigger) {
        var _a;
        if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.INTERVAL_TIME) {
            const interval = typeof trigger.intervalTimeMs === 'number'
                ? trigger.intervalTimeMs
                : typeof trigger.value === 'number'
                    ? trigger.value
                    : undefined;
            return {
                id: trigger.id,
                type: analysisTrigger_1.TRIGGER_TYPE.INTERVAL_TIME,
                intervalTimeMs: interval,
            };
        }
        if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.CRON) {
            const cron = typeof trigger.cronExpression === 'string'
                ? trigger.cronExpression
                : typeof trigger.value === 'string'
                    ? trigger.value
                    : undefined;
            return {
                id: trigger.id,
                type: analysisTrigger_1.TRIGGER_TYPE.CRON,
                cronExpression: cron,
            };
        }
        const blockRef = typeof trigger.blockRef === 'string' && trigger.blockRef.trim() ? trigger.blockRef : undefined;
        return Object.assign(Object.assign({ id: trigger.id, type: analysisTrigger_1.TRIGGER_TYPE.COV }, (blockRef ? { blockRef } : {})), { inputRegister: (_a = trigger.inputRegister) !== null && _a !== void 0 ? _a : blockRef, threshold: trigger.threshold });
    }
    getDefaultExecutionMetadata() {
        return {
            referenceTime: Date.now(),
        };
    }
}
exports.default = AnalysisTriggerService;
/** The failure that kept a block from giving its value: its own, or the one it waited on, and so on. */
function rootFailure(failures, blockId) {
    let failure = failures.find((f) => f.blockId === blockId);
    const seen = new Set();
    while ((failure === null || failure === void 0 ? void 0 : failure.reason) === 'skipped' && failure.blockedBy && !seen.has(failure.blockedBy)) {
        seen.add(failure.blockedBy);
        const next = failures.find((f) => f.blockId === failure.blockedBy);
        if (!next)
            break;
        failure = next;
    }
    return failure;
}
/** Why a block of a COV's blocks gave nothing, for the skip's reason. */
function describeFailure(failure) {
    if (failure.reason === 'dryRun')
        return `"${failure.blockName}" writes or acts, and does not run while binding`;
    if (failure.reason === 'skipped')
        return `"${failure.blockName}" did not run: a block before it gave nothing`;
    if (failure.reason === 'error')
        return `"${failure.blockName}" failed: ${failure.error}`;
    return `"${failure.blockName}" did not run`;
}
//# sourceMappingURL=AnalysisTriggerService.js.map