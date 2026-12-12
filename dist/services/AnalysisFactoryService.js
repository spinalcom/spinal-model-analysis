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
exports.resolverLeaves = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const analysisNode_1 = require("../constants/analysisNode");
const analysisWorkflowBlock_1 = require("../constants/analysisWorkflowBlock");
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
const utils_1 = require("./utils");
const algorithms_1 = require("../algorithms/algorithms");
const core_1 = require("../algorithms/definitions/core");
const covTarget_1 = require("./covTarget");
const regex_1 = require("../algorithms/definitions/regex");
const nodePath_1 = require("../algorithms/definitions/nodePath");
const flowTypes_1 = require("./flowTypes");
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
/** A parameter left empty: absent, null, or blank text. */
const isBlankParameter = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
/**
 * The types the module's blocks use (normalized), read once from its catalog: the types an input
 * check knows. Any other type — one a block added to a custom registry brings, a typo — is
 * unknown, and accepted.
 */
let KNOWN_FLOW_TYPES;
function knownFlowTypes() {
    if (!KNOWN_FLOW_TYPES) {
        KNOWN_FLOW_TYPES = new Set();
        for (const definition of algorithms_1.ALGORITHM_REGISTRY.list()) {
            KNOWN_FLOW_TYPES.add((0, flowTypes_1.flowTypeKey)(definition.outputType));
            for (const input of definition.inputs)
                for (const type of input.types)
                    KNOWN_FLOW_TYPES.add((0, flowTypes_1.flowTypeKey)(type));
        }
        KNOWN_FLOW_TYPES.delete('any');
    }
    return KNOWN_FLOW_TYPES;
}
/** What a block waits for, in a config: its inputs, its `after` and the blocks giving its parameters. */
function configDependencies(block) {
    const refs = [
        ...(Array.isArray(block.inputs) ? block.inputs : []),
        ...(Array.isArray(block.after) ? block.after : []),
        ...(block.parameterInputs && typeof block.parameterInputs === 'object' ? Object.values(block.parameterInputs) : []),
    ];
    return refs.filter((ref) => typeof ref === 'string');
}
/**
 * The refs the sub-workflows of a container read from outside them (blocks of an enclosing
 * scope): the build makes the container wait for them, like for an input.
 */
function containerOuterRefs(block, itemRefs) {
    const inner = (0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.itemRef ? new Set([...itemRefs, block.itemRef]) : itemRefs;
    return [block.subWorkflow, block.thenWorkflow, block.elseWorkflow]
        .filter((sub) => sub && Array.isArray(sub.blocks))
        .flatMap((sub) => [...outerRefsOf(sub.blocks, inner)]);
}
/** The refs a list of blocks (and the containers among them) reads that none of them is — '$node' and the item refs aside. */
function outerRefsOf(blocks, itemRefs) {
    const local = new Set(blocks.map((block) => block.ref));
    const outer = new Set();
    for (const block of blocks) {
        for (const ref of [...configDependencies(block), ...containerOuterRefs(block, itemRefs)]) {
            if (ref !== '$node' && !itemRefs.has(ref) && !local.has(ref))
                outer.add(ref);
        }
    }
    return outer;
}
/** The refs of a workflow's blocks that no other block waits for — its last blocks. */
function resolverLeaves(blocks) {
    const used = new Set();
    for (const block of blocks) {
        for (const ref of [...configDependencies(block), ...containerOuterRefs(block, new Set())])
            used.add(ref);
    }
    return blocks.map((block) => block.ref).filter((ref) => typeof ref === 'string' && !used.has(ref));
}
exports.resolverLeaves = resolverLeaves;
/** Edit distance between two names (case-insensitive), to suggest the one a typo meant. */
function editDistance(a, b) {
    const s = a.toLowerCase();
    const t = b.toLowerCase();
    let previous = Array.from({ length: t.length + 1 }, (_, j) => j);
    for (let i = 1; i <= s.length; i++) {
        const current = [i];
        for (let j = 1; j <= t.length; j++) {
            current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
        }
        previous = current;
    }
    return previous[t.length];
}
/** ` — did you mean "X"?` for the candidate closest to a mistyped name, or '' when none is close. */
function didYouMean(name, candidates) {
    let best;
    let bestDistance = Infinity;
    for (const candidate of candidates) {
        const distance = editDistance(name, candidate);
        if (distance < bestDistance) {
            best = candidate;
            bestDistance = distance;
        }
    }
    return best !== undefined && bestDistance <= Math.max(2, Math.floor(name.length / 3)) ? ` — did you mean "${best}"?` : '';
}
class AnalysisFactoryService {
    constructor(nodeManager, blockManager, registry = algorithms_1.ALGORITHM_REGISTRY) {
        this.nodeManager = nodeManager;
        this.blockManager = blockManager;
        this.registry = registry;
    }
    /**
     * Has every save keep a version of the analysis (AnalysisVersionService). A factory without
     * one saves as before, and keeps none.
     */
    setVersionRecorder(recorder) {
        this.versions = recorder;
    }
    // ─────────────────────────────────────────────────────
    //  MAIN ENTRY POINT
    // ─────────────────────────────────────────────────────
    /**
     * Validates a JSON config without touching the database.
     * Returns an array of error messages. Empty array = valid config.
     *
     * Call this before createFromJSON to avoid partial writes on invalid configs.
     */
    validateConfig(config) {
        var _a;
        const errors = [];
        if (!config.contextName || typeof config.contextName !== 'string') {
            errors.push('Missing or invalid "contextName"');
        }
        if (!config.analysisName || typeof config.analysisName !== 'string') {
            errors.push('Missing or invalid "analysisName"');
        }
        if (config.worknodeResolver) {
            errors.push(...this.validateWorkflow(config.worknodeResolver, 'worknodeResolver', new Set()));
            errors.push(...this.validateResolverOutput(config.worknodeResolver));
        }
        // Since 3.11.0 an analysis has one workflow after the resolver: the input workflow's blocks
        // belong in the execution workflow. One saved before still runs (the migration check moves them).
        if (Array.isArray((_a = config.inputWorkflow) === null || _a === void 0 ? void 0 : _a.blocks) && config.inputWorkflow.blocks.length > 0) {
            errors.push('inputWorkflow: no longer accepted (3.11.0): its blocks belong at the start of the executionWorkflow, ' +
                'linked straight to the blocks that read their registers — the migration check moves them');
        }
        for (const name of ['executionWorkflow']) {
            const workflow = config[name];
            if (!workflow)
                continue;
            errors.push(...this.validateWorkflow(workflow, name, new Set()));
            if (workflow.outputRef !== undefined) {
                errors.push(`${name}: "outputRef" only applies to the worknodeResolver, whose output is the list of work nodes`);
            }
        }
        if (config.triggers) {
            errors.push(...this.validateTriggers(config.triggers, config));
        }
        if (config.concurrency !== undefined) {
            errors.push(...this.validateConcurrency(config.concurrency));
        }
        if (config.status !== undefined && config.status !== 'Active' && config.status !== 'Inactive') {
            errors.push('status: must be either "Active" or "Inactive"');
        }
        if (config.errorPolicy !== undefined && config.errorPolicy !== 'stop' && config.errorPolicy !== 'continue') {
            errors.push('errorPolicy: must be either "stop" or "continue"');
        }
        if (config.reports !== undefined) {
            errors.push(...this.validateReportSettings(config.reports));
        }
        return errors;
    }
    /**
     * Validates the optional concurrency config. Mode must be one of the known
     * strategies; for BOUNDED, an explicit limit (if given) must be a positive integer.
     */
    validateConcurrency(concurrency) {
        const errors = [];
        const validModes = ['BOUNDED', 'FULL', 'SEQUENTIAL'];
        if (!concurrency || typeof concurrency !== 'object') {
            errors.push('concurrency: must be an object with a "mode" field');
            return errors;
        }
        if (!validModes.includes(concurrency.mode)) {
            errors.push(`concurrency.mode: must be one of ${validModes.join(', ')}`);
        }
        if (concurrency.limit !== undefined) {
            if (typeof concurrency.limit !== 'number' ||
                !Number.isFinite(concurrency.limit) ||
                concurrency.limit < 1 ||
                !Number.isInteger(concurrency.limit)) {
                errors.push('concurrency.limit: must be a positive integer');
            }
        }
        return errors;
    }
    /**
     * Creates a complete analysis from a JSON configuration.
     * Validates the config first — throws if invalid to prevent partial writes.
     *
     * @param config - The JSON analysis descriptor
     * @returns The created analysis SpinalNode
     */
    createFromJSON(config, graph, options = {}) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            // Validate before touching the database
            const errors = this.validateConfig(config);
            if (errors.length > 0) {
                throw new Error(`[AnalysisFactory] Invalid config for "${(_a = config.analysisName) !== null && _a !== void 0 ? _a : '(unnamed)'}": \n` +
                    errors.map((e) => `  - ${e}`).join('\n'));
            }
            (0, utils_1.logMessage)(`[AnalysisFactory] Creating analysis: ${config.analysisName}`);
            // ── 1. Create or get context ──
            const contextExisted = (yield this.nodeManager.getContext(config.contextName, graph)) !== undefined;
            const contextNode = yield this.nodeManager.createContext(config.contextName, graph);
            (0, utils_1.logMessage)(`[AnalysisFactory] Context: ${config.contextName}`);
            // ── 2. Create analysis node (creates all mandatory sub-nodes) ──
            const analysisNode = yield this.nodeManager.addAnalysisNode(config.analysisName, (_b = config.description) !== null && _b !== void 0 ? _b : '', contextNode, config.concurrency, config.status, config.errorPolicy, config.reports);
            (0, utils_1.logMessage)(`[AnalysisFactory] Analysis node created: ${config.analysisName}`);
            // ── 3. Link anchor, build workflows, store triggers ──
            // validateConfig can't catch everything the build rejects (e.g. an anchor node that
            // isn't loaded), so undo the partial analysis instead of leaving it in the graph.
            try {
                yield this.populateAnalysis(analysisNode, contextNode, config);
            }
            catch (error) {
                yield this.rollbackCreate(analysisNode, contextExisted ? undefined : contextNode);
                throw error;
            }
            // ── 4. Its first version ──
            if (this.versions && !((_c = options.version) === null || _c === void 0 ? void 0 : _c.skip)) {
                yield this.versions.recordVersion(analysisNode, Object.assign({ origin: 'create' }, versionNote(options)));
            }
            (0, utils_1.logMessage)(`[AnalysisFactory] Analysis "${config.analysisName}" fully created`);
            return analysisNode;
        });
    }
    /**
     * Updates an existing analysis in place from a full JSON config (a PUT-style
     * full replace). The analysis node keeps its id/server_id; everything below it
     * is rebuilt from the config:
     *
     * - **name / description / concurrency / status** — set directly on the node.
     * - **anchor / workflows / triggers** — the entire sub-node structure is wiped
     *   and recreated from the config (the workflow DAGs are far simpler to rebuild
     *   than to diff-and-patch).
     *
     * Because this is a full replace, optional fields that are omitted revert to
     * their defaults (concurrency → BOUNDED/10, status → Inactive, no triggers).
     * Callers that want to preserve those should read the current config (via
     * getAnalyticDetails) and send it back with their changes applied.
     *
     * @param analysisNode - The existing analysis node to update
     * @param config - The new full configuration
     * @returns The same analysis node, updated
     */
    updateFromJSON(analysisNode, config, options = {}) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const errors = this.validateConfig(config);
            if (errors.length > 0) {
                throw new Error(`[AnalysisFactory] Invalid config for "${(_a = config.analysisName) !== null && _a !== void 0 ? _a : '(unnamed)'}": \n` +
                    errors.map((e) => `  - ${e}`).join('\n'));
            }
            const contextNode = yield this.nodeManager.getContextOfAnalytic(analysisNode);
            (0, utils_1.logMessage)(`[AnalysisFactory] Updating analysis: ${analysisNode.getName().get()}`);
            // An analysis that keeps no version yet (it was saved before versions were kept): what it
            // is now is kept first, as its baseline — so this change can be compared with it, and undone.
            if (this.versions && !(yield this.versions.hasVersions(analysisNode))) {
                yield this.versions.recordVersion(analysisNode, { origin: 'baseline' });
            }
            // The rebuild wipes the sub-structure before recreating it, so a failing build would
            // leave a working analysis half-deleted. Snapshot it first so it can be put back.
            let previous;
            try {
                previous = yield this.snapshotAnalysis(analysisNode);
            }
            catch (snapshotError) {
                // A broken stored definition must still be fixable by a PUT — go ahead, just
                // without the ability to restore it.
                console.error(`[AnalysisFactory] Could not snapshot "${analysisNode.getName().get()}" before updating; ` +
                    'a failed update will not be rolled back.', snapshotError);
            }
            try {
                // ── 1. Update scalar properties on the analysis node itself ──
                yield this.applyScalarConfig(analysisNode, config);
                // ── 2. Wipe the whole sub-structure (keeping the analysis node) ──
                yield this.nodeManager.resetAnalysisSubNodes(analysisNode);
                // ── 3. Recreate mandatory sub-nodes, then anchor / workflows / triggers ──
                yield this.nodeManager.addMandatorySubNodes(analysisNode, contextNode);
                yield this.populateAnalysis(analysisNode, contextNode, config);
            }
            catch (error) {
                if (previous)
                    yield this.restoreSnapshot(analysisNode, contextNode, previous);
                throw error;
            }
            // ── 4. Bump the revision so the organ re-assesses this analysis ──
            this.nodeManager.setLastUpdate(analysisNode);
            // ── 5. Keep the analysis as it now is, as a version ──
            if (this.versions && !((_b = options.version) === null || _b === void 0 ? void 0 : _b.skip)) {
                yield this.versions.recordVersion(analysisNode, Object.assign({ origin: 'update' }, versionNote(options)));
            }
            (0, utils_1.logMessage)(`[AnalysisFactory] Analysis "${config.analysisName}" fully updated`);
            return analysisNode;
        });
    }
    /**
     * Partially updates an analysis's scalar metadata — name, description, concurrency
     * and/or status — without touching its workflows, anchor or triggers. Only the
     * fields present in `patch` are applied (a PATCH, unlike updateFromJSON's full replace).
     *
     * Deliberately does NOT bump the revision (setLastUpdate): none of these fields require
     * the organ to rebuild triggers/bindings — status is handled by the organ's active-gate,
     * and concurrency is read fresh on each execution. Bumping would force a needless re-setup.
     *
     * @param analysisNode - The existing analysis node to patch
     * @param patch - The subset of metadata fields to change
     * @returns The same analysis node, updated
     */
    patchAnalysis(analysisNode, patch) {
        return __awaiter(this, void 0, void 0, function* () {
            // ── Validate only the provided fields ──
            const errors = [];
            if (patch.analysisName !== undefined && (typeof patch.analysisName !== 'string' || patch.analysisName.trim() === '')) {
                errors.push('analysisName: must be a non-empty string');
            }
            if (patch.description !== undefined && typeof patch.description !== 'string') {
                errors.push('description: must be a string');
            }
            if (patch.concurrency !== undefined) {
                errors.push(...this.validateConcurrency(patch.concurrency));
            }
            if (patch.status !== undefined && patch.status !== 'Active' && patch.status !== 'Inactive') {
                errors.push('status: must be either "Active" or "Inactive"');
            }
            if (patch.errorPolicy !== undefined && patch.errorPolicy !== 'stop' && patch.errorPolicy !== 'continue') {
                errors.push('errorPolicy: must be either "stop" or "continue"');
            }
            if (patch.reports !== undefined) {
                errors.push(...this.validateReportSettings(patch.reports));
            }
            if (errors.length > 0) {
                throw new Error(`[AnalysisFactory] Invalid patch for "${analysisNode.getName().get()}": \n` +
                    errors.map((e) => `  - ${e}`).join('\n'));
            }
            // ── Apply only the provided fields ──
            if (patch.analysisName !== undefined) {
                analysisNode.info.name.set(patch.analysisName);
            }
            if (patch.description !== undefined) {
                if (analysisNode.info.description) {
                    analysisNode.info.description.set(patch.description);
                }
                else {
                    analysisNode.info.add_attr('description', patch.description);
                }
            }
            if (patch.concurrency !== undefined) {
                yield this.nodeManager.setConcurrencyConfig(analysisNode, patch.concurrency);
            }
            if (patch.status !== undefined) {
                yield this.nodeManager.setStatus(analysisNode, patch.status);
            }
            if (patch.errorPolicy !== undefined) {
                yield this.nodeManager.setErrorPolicy(analysisNode, patch.errorPolicy);
            }
            if (patch.reports !== undefined) {
                // The fields not given keep their value.
                const current = yield this.nodeManager.getReportSettings(analysisNode);
                yield this.nodeManager.setReportSettings(analysisNode, Object.assign(Object.assign({}, current), patch.reports));
            }
            (0, utils_1.logMessage)(`[AnalysisFactory] Analysis "${analysisNode.getName().get()}" patched`);
            return analysisNode;
        });
    }
    /** Sets name / description / concurrency / status / errorPolicy / reports on the analysis node. */
    applyScalarConfig(analysisNode, config) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            analysisNode.info.name.set(config.analysisName);
            if (analysisNode.info.description) {
                analysisNode.info.description.set((_a = config.description) !== null && _a !== void 0 ? _a : '');
            }
            else {
                analysisNode.info.add_attr('description', (_b = config.description) !== null && _b !== void 0 ? _b : '');
            }
            yield this.nodeManager.setConcurrencyConfig(analysisNode, config.concurrency);
            yield this.nodeManager.setStatus(analysisNode, config.status);
            yield this.nodeManager.setErrorPolicy(analysisNode, config.errorPolicy);
            yield this.nodeManager.setReportSettings(analysisNode, config.reports);
        });
    }
    /** Errors of a `reports` setting (IAnalysisConfigJSON.reports); [] when valid. */
    validateReportSettings(reports) {
        if (!reports || typeof reports !== 'object' || Array.isArray(reports)) {
            return ['reports: must be an object { keep?, keepFailed?, detailed? }'];
        }
        const errors = [];
        const settings = reports;
        for (const key of ['keep', 'keepFailed']) {
            const value = settings[key];
            if (value === undefined)
                continue;
            if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > analysisNode_1.MAX_REPORTS_KEPT) {
                errors.push(`reports.${key}: must be a whole number from 0 to ${analysisNode_1.MAX_REPORTS_KEPT}`);
            }
        }
        if (settings.detailed !== undefined && typeof settings.detailed !== 'boolean') {
            errors.push('reports.detailed: must be true or false');
        }
        const unknown = Object.keys(settings).filter((key) => !['keep', 'keepFailed', 'detailed'].includes(key));
        if (unknown.length)
            errors.push(`reports: unknown field(s) ${unknown.map((key) => `"${key}"`).join(', ')}`);
        return errors;
    }
    /**
     * Best-effort undo of a create whose build failed: removes the partial analysis (its
     * anchor target is detached first, so the linked building node survives), plus the
     * context when this create made it and it is left empty. Cleanup failures are logged,
     * not thrown — the build error is the one the caller needs to see.
     */
    rollbackCreate(analysisNode, createdContext) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                yield this.nodeManager.deleteAnalysisNode(analysisNode);
            }
            catch (cleanupError) {
                console.error('[AnalysisFactory] Rollback: could not remove the partially created analysis', cleanupError);
                return;
            }
            if (!createdContext)
                return;
            try {
                const remaining = yield this.nodeManager.getAnalysisNodesByContextNode(createdContext);
                if (remaining.length === 0)
                    yield createdContext.removeFromGraph();
            }
            catch (cleanupError) {
                console.error('[AnalysisFactory] Rollback: could not remove the empty context', cleanupError);
            }
        });
    }
    /**
     * Captures an analysis as a config populateAnalysis can rebuild. getAnalyticDetails
     * exposes the anchor by server_id, but linkAnchorTarget resolves node ids through
     * SpinalGraphService — so the anchor is re-read here as a registered node id.
     */
    snapshotAnalysis(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const snapshot = yield this.nodeManager.getAnalyticDetails(analysisNode);
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            const targets = yield anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION);
            if (targets.length > 0) {
                spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(targets[0]);
                snapshot.anchorNodeId = targets[0].getId().get();
            }
            else {
                delete snapshot.anchorNodeId;
            }
            return snapshot;
        });
    }
    /**
     * Rebuilds an analysis from a snapshot after a failed update. Best-effort: a failure here
     * is logged loudly (the analysis may be incomplete) but never masks the update error.
     */
    restoreSnapshot(analysisNode, contextNode, snapshot) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                yield this.applyScalarConfig(analysisNode, snapshot);
                yield this.nodeManager.resetAnalysisSubNodes(analysisNode);
                yield this.nodeManager.addMandatorySubNodes(analysisNode, contextNode);
                yield this.populateAnalysis(analysisNode, contextNode, snapshot);
                (0, utils_1.logMessage)(`[AnalysisFactory] Update failed — restored the previous definition of "${snapshot.analysisName}"`);
            }
            catch (restoreError) {
                console.error(`[AnalysisFactory] Update failed AND restoring the previous definition of "${snapshot.analysisName}" ` +
                    'failed — the analysis may be incomplete.', restoreError);
            }
        });
    }
    /**
     * Links the anchor target, builds the three workflow DAGs, and stores the
     * trigger configs from a config object onto an analysis node whose mandatory
     * sub-nodes already exist. Shared by createFromJSON and updateFromJSON.
     */
    populateAnalysis(analysisNode, contextNode, config) {
        return __awaiter(this, void 0, void 0, function* () {
            // ── Link anchor to target node ──
            if (config.anchorNodeId) {
                yield this.linkAnchorTarget(analysisNode, config.anchorNodeId, contextNode);
                (0, utils_1.logMessage)(`[AnalysisFactory] Anchor linked to node: ${config.anchorNodeId}`);
            }
            // ── Build workflow DAGs ──
            if (config.worknodeResolver && config.worknodeResolver.blocks.length > 0) {
                const resolverNode = yield this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);
                const refToNode = yield this.buildWorkflow(resolverNode, contextNode, config.worknodeResolver);
                // The block whose output is the list of work nodes, when the config names it.
                const outputRef = config.worknodeResolver.outputRef;
                if (outputRef) {
                    const outputNode = refToNode.get(outputRef);
                    if (!outputNode) {
                        throw new Error(`[AnalysisFactory] worknodeResolver outputRef "${outputRef}" does not match any block ref`);
                    }
                    this.blockManager.setWorkflowOutputBlockId(resolverNode, outputNode.getId().get());
                }
                (0, utils_1.logMessage)(`[AnalysisFactory] Worknode resolver workflow created (${config.worknodeResolver.blocks.length} blocks)`);
            }
            if (config.inputWorkflow && config.inputWorkflow.blocks.length > 0) {
                const inputNode = yield this.nodeManager.getAnalysisInputNode(analysisNode);
                yield this.buildWorkflow(inputNode, contextNode, config.inputWorkflow);
                (0, utils_1.logMessage)(`[AnalysisFactory] Input workflow created (${config.inputWorkflow.blocks.length} blocks)`);
            }
            if (config.executionWorkflow && config.executionWorkflow.blocks.length > 0) {
                const executionNode = yield this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode);
                yield this.buildWorkflow(executionNode, contextNode, config.executionWorkflow);
                (0, utils_1.logMessage)(`[AnalysisFactory] Execution workflow created (${config.executionWorkflow.blocks.length} blocks)`);
            }
            // ── Store trigger configurations ──
            if (config.triggers && config.triggers.length > 0) {
                yield this.storeTriggerConfig(analysisNode, config.triggers);
                (0, utils_1.logMessage)(`[AnalysisFactory] Trigger config stored (${config.triggers.length} trigger(s))`);
            }
        });
    }
    // ─────────────────────────────────────────────────────
    //  ANCHOR LINKING
    // ─────────────────────────────────────────────────────
    /**
     * Links the analysis anchor node to the target node in the database.
     */
    linkAnchorTarget(analysisNode, targetNodeId, contextNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const anchorNode = yield this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
            // Try to find the target node by ID
            const targetNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(targetNodeId);
            if (!targetNode) {
                throw new Error(`[AnalysisFactory] Target node "${targetNodeId}" not found in graph. ` +
                    'Make sure the node is loaded in SpinalGraphService before creating the analysis.');
            }
            yield anchorNode.addChildInContext(targetNode, analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        });
    }
    // ─────────────────────────────────────────────────────
    //  WORKFLOW BUILDING
    // ─────────────────────────────────────────────────────
    /**
     * Builds a complete workflow DAG from the JSON block definitions.
     *
     * Strategy:
     * 1. Determine which blocks are roots (no inputs, or only '$node') vs dependents
     * 2. Create root blocks as children of the workflow node
     * 3. Create dependent blocks as orphans
     * 4. Wire dependencies — dependent blocks become children of their source blocks
     *
     * The special ref '$node' maps to WORK_NODE_RESERVED_ID and does NOT require
     * a SpinalNode — it's automatically available at execution time.
     *
     * @param workflowNode - The parent workflow SpinalNode (resolver, input, or execution)
     * @param contextNode - The analysis context
     * @param workflowConfig - The JSON workflow descriptor with block definitions
     */
    buildWorkflow(workflowNode, contextNode, workflowConfig) {
        var _a, _b, _c, _d, _e, _f, _g;
        return __awaiter(this, void 0, void 0, function* () {
            // Map of ref → created SpinalNode
            const refToNode = new Map();
            // Determine which blocks are "root" (no real block inputs)
            // A block is root if it has no inputs, or all its inputs are '$node'
            const isRootBlock = (blockDef) => {
                if (!blockDef.inputs || blockDef.inputs.length === 0)
                    return true;
                return blockDef.inputs.every((ref) => ref === '$node');
            };
            // ── Phase 1: Create block nodes ──
            // Root blocks → children of workflow node
            // Dependent blocks → orphans (will be parented in Phase 2)
            for (const blockDef of workflowConfig.blocks) {
                let blockNode;
                if (isRootBlock(blockDef)) {
                    blockNode = yield this.blockManager.createBlock(workflowNode, contextNode, blockDef.algorithmName, (_a = blockDef.parameters) !== null && _a !== void 0 ? _a : {}, {
                        name: (_b = blockDef.name) !== null && _b !== void 0 ? _b : blockDef.ref,
                        registerAs: blockDef.registerAs,
                    });
                }
                else {
                    blockNode = this.blockManager.createOrphanBlock(blockDef.algorithmName, (_c = blockDef.parameters) !== null && _c !== void 0 ? _c : {}, {
                        name: (_d = blockDef.name) !== null && _d !== void 0 ? _d : blockDef.ref,
                        registerAs: blockDef.registerAs,
                    });
                }
                refToNode.set(blockDef.ref, blockNode);
            }
            // ── Phase 1b: Build FOREACH / IF sub-workflows ──
            // Deferred until every top-level node exists, so a sub-block may reference a parent
            // block declared later in the array — the workflow is a DAG, declaration order must
            // not matter (building inline in Phase 1 only saw blocks defined before the FOREACH/IF).
            // Each build returns the outer refs its subtree reads; at this level they must all be
            // top-level blocks, and each becomes an ordering dep of its container (applied after
            // Phase 2, so the container's real inputs keep their slots).
            const containerDeps = new Map();
            const unresolvedRefs = new Set();
            yield this.buildNestedContainers(workflowConfig.blocks, refToNode, refToNode, contextNode, new Set(), containerDeps, unresolvedRefs);
            // Unreachable in practice (sub-blocks only report refs they resolved in an enclosing
            // scope, and here that scope is this workflow) — kept as a guard against drift.
            if (unresolvedRefs.size > 0) {
                throw new Error(`[AnalysisFactory] Sub-workflow blocks reference ${[...unresolvedRefs].map((r) => `"${r}"`).join(', ')} ` +
                    'which do not exist in any enclosing workflow. Check your workflow block refs.');
            }
            // ── Phase 2: Wire dependencies ──
            for (const blockDef of workflowConfig.blocks) {
                if (!blockDef.inputs || blockDef.inputs.length === 0)
                    continue;
                const dependentNode = refToNode.get(blockDef.ref);
                if (!dependentNode)
                    continue;
                // Resolve '$node' refs to WORK_NODE_RESERVED_ID in inputBlockIds
                // but skip graph edges for '$node' (it's virtual)
                const resolvedInputBlockIds = [];
                for (let slot = 0; slot < blockDef.inputs.length; slot++) {
                    const sourceRef = blockDef.inputs[slot];
                    if (sourceRef === '$node') {
                        // Virtual reference — just record the reserved ID, no graph edge
                        resolvedInputBlockIds.push(WorkflowExecutionService_1.WORK_NODE_RESERVED_ID);
                        continue;
                    }
                    const sourceNode = refToNode.get(sourceRef);
                    if (!sourceNode) {
                        throw new Error(`[AnalysisFactory] Block "${blockDef.ref}" references input "${sourceRef}" ` +
                            'which does not exist. Check your workflow block refs.');
                    }
                    yield this.blockManager.addDependency(sourceNode, dependentNode, contextNode, slot);
                }
                // If there were '$node' refs, merge them into the inputBlockIds
                if (resolvedInputBlockIds.some((id) => id === WorkflowExecutionService_1.WORK_NODE_RESERVED_ID)) {
                    const currentIds = JSON.parse((_f = (_e = dependentNode.info.inputBlockIds) === null || _e === void 0 ? void 0 : _e.get()) !== null && _f !== void 0 ? _f : '[]');
                    // Build final ordered list: for each slot, use the '$node' ID or the
                    // already-wired ID. addDependency() inserts each real input at its real
                    // slot index (padding earlier slots with ''), so currentIds is already
                    // slot-aligned — read it by the actual slot, not a compacted counter.
                    const finalIds = [];
                    for (let slot = 0; slot < blockDef.inputs.length; slot++) {
                        if (blockDef.inputs[slot] === '$node') {
                            finalIds.push(WorkflowExecutionService_1.WORK_NODE_RESERVED_ID);
                        }
                        else {
                            finalIds.push((_g = currentIds[slot]) !== null && _g !== void 0 ? _g : '');
                        }
                    }
                    dependentNode.info.inputBlockIds.set(JSON.stringify(finalIds));
                }
            }
            // ── Phase 2b: Order FOREACH / IF containers after the blocks their sub-workflows read ──
            yield this.applyContainerDeps(containerDeps, refToNode, contextNode);
            // ── Phase 3: Wire order-only dependencies (`after`) and the blocks giving parameters ──
            this.wireAfter(workflowConfig.blocks, 'workflow', refToNode);
            this.wireParameterInputs(workflowConfig.blocks, 'workflow', refToNode);
            return refToNode;
        });
    }
    /**
     * Resolves the order-only dependencies (`after`) of each block to block IDs and
     * stores them. Order-only deps gate execution but pass no data, so — unlike inputs —
     * they add no graph edge and no input slot; they only widen the topological sort.
     */
    wireAfter(blocks, scope, refToNode, parentRefToNode, knownItemRefs) {
        for (const blockDef of blocks) {
            if (!blockDef.after || blockDef.after.length === 0)
                continue;
            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode)
                continue;
            const orderIds = blockDef.after.map((ref) => this.resolveOrderRef(ref, blockDef.ref, scope, refToNode, parentRefToNode, knownItemRefs));
            this.blockManager.setOrderBlockIds(dependentNode, orderIds);
        }
    }
    /**
     * Resolves the blocks that give each block's parameters (`parameterInputs`) to block IDs and
     * stores them. Like `after`, they add no graph edge and no input slot: the block runs after
     * them and reads their outputs as parameter values.
     */
    wireParameterInputs(blocks, scope, refToNode, parentRefToNode, knownItemRefs) {
        var _a;
        for (const blockDef of blocks) {
            const entries = Object.entries((_a = blockDef.parameterInputs) !== null && _a !== void 0 ? _a : {});
            if (entries.length === 0)
                continue;
            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode)
                continue;
            const ids = {};
            for (const [parameter, ref] of entries) {
                ids[parameter] = this.resolveOrderRef(ref, blockDef.ref, scope, refToNode, parentRefToNode, knownItemRefs, `parameterInputs.${parameter}`);
            }
            this.blockManager.setParameterBlockIds(dependentNode, ids);
        }
    }
    /**
     * Resolves a single `after` ref to a block ID (or virtual ID for $node / itemRefs).
     * Virtual / parent IDs are always available before the block runs, so when they
     * fall outside the current DAG the topological sort simply skips them (a no-op).
     */
    resolveOrderRef(ref, ownRef, scope, refToNode, parentRefToNode, knownItemRefs, field = 'after') {
        if (ref === '$node')
            return WorkflowExecutionService_1.WORK_NODE_RESERVED_ID;
        const itemVirtual = this.resolveItemRef(ref, undefined, knownItemRefs);
        if (itemVirtual)
            return itemVirtual;
        const local = refToNode.get(ref);
        if (local)
            return local.getId().get();
        if (parentRefToNode) {
            const parent = parentRefToNode.get(ref);
            if (parent)
                return parent.getId().get();
        }
        throw new Error(`[AnalysisFactory] ${scope} block "${ownRef}" has a "${field}" ref "${ref}" that does not ` +
            'resolve to a known block, itemRef, or "$node".');
    }
    /**
     * Builds the nested sub-workflows of the container blocks (FOREACH / FILTER / IF) among
     * `blocks`, and routes the outer refs each subtree reads: a ref owned by this scope becomes
     * an ordering dependency of its container (into `containerDeps`), anything further out
     * goes to `passUp` for the enclosing scope. Called once per scope, after every block of the
     * scope exists (so a sub-block may reference a sibling declared later).
     *
     * @param scopeRefToNode - what nested sub-workflows can resolve: every enclosing scope plus
     *                         this one (this scope shadowing outer names)
     */
    buildNestedContainers(blocks, refToNode, scopeRefToNode, contextNode, knownItemRefs, containerDeps, passUp) {
        return __awaiter(this, void 0, void 0, function* () {
            for (const blockDef of blocks) {
                const blockNode = refToNode.get(blockDef.ref);
                if (!blockNode)
                    continue;
                if ((0, analysisWorkflowBlock_1.isIterationBlock)(blockDef.algorithmName) && blockDef.subWorkflow) {
                    if (!blockDef.itemRef) {
                        throw new Error(`[AnalysisFactory] ${blockDef.algorithmName} block "${blockDef.ref}" is missing itemRef. ` +
                            `Each ${blockDef.algorithmName} must declare a named ref for its iteration element.`);
                    }
                    // Store itemRef + (optional) iteration concurrency on the node
                    this.blockManager.updateBlock(blockNode, {
                        foreachItemRef: blockDef.itemRef,
                        foreachConcurrency: blockDef.concurrency
                            ? JSON.stringify(blockDef.concurrency)
                            : undefined,
                    });
                    const nestedRefs = yield this.buildSubWorkflow(blockNode, contextNode, blockDef.subWorkflow, analysisWorkflowBlock_1.ITERATION_SUB_WORKFLOW_SLOT, blockDef.algorithmName, scopeRefToNode, new Set([...knownItemRefs, blockDef.itemRef]));
                    this.routeExternalRefs(blockDef, nestedRefs, refToNode, containerDeps, passUp);
                }
                if (blockDef.algorithmName === 'IF') {
                    const branches = [
                        [analysisWorkflowBlock_1.IF_THEN_SUB_WORKFLOW_SLOT, 'IF then', blockDef.thenWorkflow],
                        [analysisWorkflowBlock_1.IF_ELSE_SUB_WORKFLOW_SLOT, 'IF else', blockDef.elseWorkflow],
                    ];
                    for (const [slot, label, branchConfig] of branches) {
                        if (!branchConfig)
                            continue;
                        const nestedRefs = yield this.buildSubWorkflow(blockNode, contextNode, branchConfig, slot, label, scopeRefToNode, knownItemRefs);
                        this.routeExternalRefs(blockDef, nestedRefs, refToNode, containerDeps, passUp);
                    }
                }
            }
        });
    }
    /**
     * Builds one sub-workflow of a container block — the iteration body of a FOREACH / FILTER
     * or a branch of an IF — into the given slot.
     *
     * Sub-blocks can reference: '$node', any known itemRef (the element of this or any
     * enclosing FOREACH / FILTER, resolved to a virtual id), sibling sub-blocks, and any block
     * of an enclosing scope (`ancestorRefToNode`, nearest scope winning on a name clash) —
     * sub-workflows inherit the whole enclosing context at runtime.
     *
     * @param label - how the container reads in error messages ("FOREACH", "IF then", …)
     * @returns the refs this subtree reads from enclosing scopes. The caller wires each one as
     *          an ordering dependency in the scope that owns it (see routeExternalRefs).
     */
    buildSubWorkflow(containerNode, contextNode, subWorkflowConfig, slot, label, ancestorRefToNode, knownItemRefs) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const refToNode = new Map();
            const externalRefs = new Set();
            const containerDeps = new Map();
            // Phase 1: Create sub-blocks
            for (const blockDef of subWorkflowConfig.blocks) {
                const subBlockNode = yield this.blockManager.createSubBlock(containerNode, contextNode, slot, blockDef.algorithmName, (_a = blockDef.parameters) !== null && _a !== void 0 ? _a : {}, {
                    name: (_b = blockDef.name) !== null && _b !== void 0 ? _b : blockDef.ref,
                    registerAs: blockDef.registerAs,
                });
                refToNode.set(blockDef.ref, subBlockNode);
            }
            // Phase 1b: Build nested containers (after all siblings exist, so a nested sub-block
            // may reference a sibling declared later in this sub-workflow).
            const scopeRefToNode = new Map([...ancestorRefToNode, ...refToNode]);
            yield this.buildNestedContainers(subWorkflowConfig.blocks, refToNode, scopeRefToNode, contextNode, knownItemRefs, containerDeps, externalRefs);
            // Phase 2: Wire dependencies and build inputBlockIds
            for (const blockDef of subWorkflowConfig.blocks) {
                if (!blockDef.inputs || blockDef.inputs.length === 0)
                    continue;
                const dependentNode = refToNode.get(blockDef.ref);
                if (!dependentNode)
                    continue;
                const finalIds = [];
                for (const sourceRef of blockDef.inputs) {
                    // '$node' is the implicit work node — pre-seeded at runtime under
                    // WORK_NODE_RESERVED_ID, so it needs no graph edge.
                    if (sourceRef === '$node') {
                        finalIds.push(WorkflowExecutionService_1.WORK_NODE_RESERVED_ID);
                        continue;
                    }
                    // The element of this or any enclosing FOREACH / FILTER
                    const virtualId = this.resolveItemRef(sourceRef, undefined, knownItemRefs);
                    if (virtualId) {
                        finalIds.push(virtualId);
                        continue;
                    }
                    // Sibling sub-block
                    const localNode = refToNode.get(sourceRef);
                    if (localNode) {
                        yield this.blockManager.addSubBlockDependency(localNode, dependentNode, contextNode);
                        finalIds.push(localNode.getId().get());
                        continue;
                    }
                    // Enclosing-scope ref: no edge here (it would cross scopes). The value comes from
                    // the inherited context; the owning scope wires the ordering dependency.
                    const ancestorNode = ancestorRefToNode.get(sourceRef);
                    if (ancestorNode) {
                        finalIds.push(ancestorNode.getId().get());
                        externalRefs.add(sourceRef);
                        continue;
                    }
                    const itemHint = knownItemRefs.size > 0
                        ? ` Use ${[...knownItemRefs].map((r) => `"${r}"`).join(' / ')} to reference an iteration element.`
                        : '';
                    throw new Error(`[AnalysisFactory] ${label} sub-block "${blockDef.ref}" references input "${sourceRef}" ` +
                        `which does not exist in the sub-workflow or any enclosing workflow.${itemHint}`);
                }
                // Set the correctly ordered inputBlockIds (overrides addSubBlockDependency side effects)
                dependentNode.info.inputBlockIds.set(JSON.stringify(finalIds));
            }
            // Phase 2b: order nested containers after the sibling blocks their subtrees read.
            yield this.applyContainerDeps(containerDeps, refToNode, contextNode);
            // Order-only dependencies (`after`); outer ones also constrain the enclosing order.
            this.wireAfter(subWorkflowConfig.blocks, label, refToNode, ancestorRefToNode, knownItemRefs);
            this.wireParameterInputs(subWorkflowConfig.blocks, label, refToNode, ancestorRefToNode, knownItemRefs);
            this.collectExternalAfterRefs(subWorkflowConfig.blocks, refToNode, ancestorRefToNode, knownItemRefs, externalRefs);
            // Record the sub-workflow's output block on the container
            const outputRef = subWorkflowConfig.outputRef;
            const outputNode = refToNode.get(outputRef);
            if (!outputNode) {
                throw new Error(`[AnalysisFactory] ${label} outputRef "${outputRef}" does not match any sub-block ref`);
            }
            this.blockManager.updateBlock(containerNode, {
                [slot.outputField]: outputNode.getId().get(),
            });
            return externalRefs;
        });
    }
    /**
     * Routes the refs a container's subtree reads from outside its own sub-workflow.
     *
     * A ref that is a block of THIS scope becomes an ordering dependency of the container
     * (recorded in `containerDeps`, applied by applyContainerDeps), so this scope runs that
     * block first and its output is in the context every iteration / branch inherits. Any
     * other ref belongs to a scope further out and goes to `passUp`. Dependencies are only
     * drawn between blocks of the same scope: loadWorkflowDAG pulls every edge target into
     * the DAG being loaded, so an edge from an outer block to a nested one would leak it.
     */
    routeExternalRefs(containerDef, externalRefs, refToNode, containerDeps, passUp) {
        var _a;
        for (const ref of externalRefs) {
            if (!refToNode.has(ref)) {
                passUp.add(ref);
                continue;
            }
            if (ref === containerDef.ref) {
                throw new Error(`[AnalysisFactory] "${containerDef.ref}" is referenced from inside its own sub-workflow, which is a cycle.`);
            }
            // Already a real input of the container → already wired and ordered.
            if ((_a = containerDef.inputs) === null || _a === void 0 ? void 0 : _a.includes(ref))
                continue;
            let deps = containerDeps.get(containerDef.ref);
            if (!deps) {
                deps = new Set();
                containerDeps.set(containerDef.ref, deps);
            }
            deps.add(ref);
        }
    }
    /**
     * Appends each container's recorded ordering deps to its inputBlockIds and draws the
     * matching same-scope edge. Runs after the scope's Phase 2, which (re)sets the container's
     * real inputs — appending here keeps slot 0 as the FOREACH collection / IF predicate, the
     * only slot those executors read, and keeps the deps from being overwritten.
     */
    applyContainerDeps(containerDeps, refToNode, contextNode) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            for (const [containerRef, depRefs] of containerDeps) {
                const containerNode = refToNode.get(containerRef);
                if (!containerNode)
                    continue;
                const ids = JSON.parse((_b = (_a = containerNode.info.inputBlockIds) === null || _a === void 0 ? void 0 : _a.get()) !== null && _b !== void 0 ? _b : '[]');
                for (const depRef of depRefs) {
                    const depNode = refToNode.get(depRef);
                    if (!depNode)
                        continue;
                    const depId = depNode.getId().get();
                    if (ids.includes(depId))
                        continue;
                    ids.push(depId);
                    yield this.blockManager.addEdge(depNode, containerNode, contextNode);
                }
                containerNode.info.inputBlockIds.set(JSON.stringify(ids));
            }
        });
    }
    /**
     * Adds to `externalRefs` the `after` and `parameterInputs` refs of these blocks that point to
     * an enclosing scope (not local, not an itemRef, not '$node') — they constrain the enclosing
     * order too.
     */
    collectExternalAfterRefs(blocks, refToNode, ancestorRefToNode, knownItemRefs, externalRefs) {
        var _a, _b;
        if (!ancestorRefToNode)
            return;
        for (const blockDef of blocks) {
            for (const ref of [...((_a = blockDef.after) !== null && _a !== void 0 ? _a : []), ...Object.values((_b = blockDef.parameterInputs) !== null && _b !== void 0 ? _b : {})]) {
                if (ref === '$node' || knownItemRefs.has(ref) || refToNode.has(ref))
                    continue;
                if (ancestorRefToNode.has(ref))
                    externalRefs.add(ref);
            }
        }
    }
    // ─────────────────────────────────────────────────────
    //  HELPERS
    // ─────────────────────────────────────────────────────
    /**
     * Checks if a source ref matches any known FOREACH itemRef.
     * Returns the virtual ID if it matches, otherwise undefined.
     */
    resolveItemRef(sourceRef, currentItemRef, knownItemRefs) {
        // Direct match with the current FOREACH's itemRef
        if (currentItemRef && sourceRef === currentItemRef) {
            return (0, WorkflowExecutionService_1.foreachItemVirtualId)(sourceRef);
        }
        // Match with any ancestor FOREACH's itemRef
        if (knownItemRefs && knownItemRefs.has(sourceRef)) {
            return (0, WorkflowExecutionService_1.foreachItemVirtualId)(sourceRef);
        }
        return undefined;
    }
    // ─────────────────────────────────────────────────────
    //  VALIDATION
    // ─────────────────────────────────────────────────────
    /**
     * Validates a workflow config (top-level: worknodeResolver, inputWorkflow, executionWorkflow).
     */
    validateWorkflow(workflow, path, parentItemRefs) {
        const errors = [];
        if (!workflow.blocks || !Array.isArray(workflow.blocks)) {
            errors.push(`${path}: "blocks" must be an array`);
            return errors;
        }
        const refs = new Set();
        const knownItemRefs = new Set(parentItemRefs);
        // What each block outputs, to check the inputs it feeds.
        const refTypes = new Map();
        // Collect all refs first (for forward-reference resolution)
        for (const block of workflow.blocks) {
            if (!block.ref) {
                errors.push(`${path}: block is missing "ref"`);
                continue;
            }
            if (refs.has(block.ref)) {
                errors.push(`${path}: duplicate block ref "${block.ref}"`);
            }
            refs.add(block.ref);
            refTypes.set(block.ref, this.outputTypeOf(block));
            if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.itemRef) {
                knownItemRefs.add(block.itemRef);
            }
        }
        // Validate each block
        for (const block of workflow.blocks) {
            if (!block.ref)
                continue;
            errors.push(...this.validateBlock(block, refs, knownItemRefs, `${path}.${block.ref}`, refTypes));
        }
        return errors;
    }
    /**
     * What a block outputs, as far as the blocks it feeds are concerned: its algorithm's
     * outputType — but "any" for a FOREACH / FILTER / IF, whose output depends on what runs inside
     * (the builder gives their outputs no type either), and for an unknown algorithm.
     */
    outputTypeOf(block) {
        if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) || block.algorithmName === 'IF')
            return 'any';
        return this.registry.has(block.algorithmName) ? this.registry.get(block.algorithmName).outputType : 'any';
    }
    isKnownFlowType(type) {
        return knownFlowTypes().has((0, flowTypes_1.flowTypeKey)(type));
    }
    /**
     * Whether an output of type `source` can feed an input taking `targets`: the builder's rule
     * (areFlowTypesCompatible), with "any" and the types the catalog does not know accepted.
     */
    canFeed(source, targets) {
        if (!this.isKnownFlowType(source))
            return true;
        return targets.some((target) => !this.isKnownFlowType(target) || (0, flowTypes_1.areFlowTypesCompatible)(source, target));
    }
    /** The type a ref gives: the work node, an iteration element (unknown), or a block's output. */
    typeOfRef(ref, knownItemRefs, refTypes) {
        var _a;
        if (ref === '$node')
            return 'SpinalNode';
        if (knownItemRefs.has(ref))
            return 'any';
        return (_a = refTypes.get(ref)) !== null && _a !== void 0 ? _a : 'any';
    }
    /**
     * Checks the inputs wired to a block against its algorithm's declaration, so that a block
     * cannot be saved with an input missing, one too many, or one the builder would refuse to
     * draw: every required input wired, no more inputs than declared unless the last one takes
     * several (variadic), and each wired output of a type the input takes.
     */
    validateInputs(block, definition, knownItemRefs, refTypes, path) {
        var _a;
        if (block.inputs !== undefined && !Array.isArray(block.inputs))
            return [`${path}: "inputs" must be a list of refs`];
        const errors = [];
        const wired = (_a = block.inputs) !== null && _a !== void 0 ? _a : [];
        const declared = definition.inputs;
        const variadic = declared.length > 0 && declared[declared.length - 1].variadic === true;
        const describeInput = (index) => {
            const input = declared[index];
            return `input ${index + 1} "${input.name}" (${input.types.join(' | ')})`;
        };
        // An IF without its predicate is reported by the IF checks.
        if (definition.name !== 'IF') {
            declared.forEach((input, index) => {
                if (input.required !== false && index >= wired.length) {
                    errors.push(`${path}: ${definition.name}'s ${describeInput(index)} is not wired`);
                }
            });
        }
        if (!variadic && wired.length > declared.length) {
            errors.push(`${path}: ${definition.name} takes ${declared.length === 0 ? 'no input' : `${declared.length} input(s) (${declared.map((input) => input.name).join(', ')})`}` +
                `, ${wired.length} wired`);
        }
        wired.forEach((ref, index) => {
            var _a;
            const input = (_a = declared[index]) !== null && _a !== void 0 ? _a : (variadic ? declared[declared.length - 1] : undefined);
            if (!input || typeof ref !== 'string')
                return;
            const source = this.typeOfRef(ref, knownItemRefs, refTypes);
            if (this.canFeed(source, input.types))
                return;
            errors.push(`${path}: ${definition.name}'s input ${index + 1} "${input.name}" takes ${input.types.join(' | ')}, ` +
                `but "${ref}" gives ${source}`);
        });
        return errors;
    }
    /**
     * The worknode resolver's output: the block its `outputRef` names — a block of the resolver,
     * not one inside a container — or else the one block no other block uses. Several such
     * blocks without an `outputRef` are refused: which one gives the work nodes would be a guess.
     */
    validateResolverOutput(workflow) {
        if (!Array.isArray(workflow.blocks))
            return [];
        const refs = workflow.blocks.map((block) => block.ref).filter((ref) => typeof ref === 'string');
        if (workflow.outputRef !== undefined) {
            if (typeof workflow.outputRef !== 'string' || !refs.includes(workflow.outputRef)) {
                return [
                    `worknodeResolver: outputRef ${JSON.stringify(workflow.outputRef)} does not match any block ref of the resolver` +
                        (typeof workflow.outputRef === 'string' ? didYouMean(workflow.outputRef, refs) : ''),
                ];
            }
            return [];
        }
        const leaves = resolverLeaves(workflow.blocks);
        if (leaves.length <= 1)
            return [];
        return [
            `worknodeResolver: ${leaves.length} blocks are used by no other block (${leaves.map((ref) => `"${ref}"`).join(', ')}) — ` +
                'set "outputRef" to the one whose output is the list of work nodes',
        ];
    }
    /**
     * Validates a single block definition.
     */
    validateBlock(block, availableRefs, knownItemRefs, path, refTypes) {
        const errors = [];
        if (!block.algorithmName || typeof block.algorithmName !== 'string') {
            errors.push(`${path}: missing or invalid "algorithmName"`);
        }
        else if (!this.registry.has(block.algorithmName)) {
            const known = this.registry.list().map((algorithm) => algorithm.name);
            errors.push(`${path}: unknown algorithm "${block.algorithmName}"${didYouMean(block.algorithmName, known)}`);
        }
        else if (this.registry.get(block.algorithmName).deprecated) {
            errors.push(`${path}: ${block.algorithmName} is no longer accepted: ${this.registry.get(block.algorithmName).deprecated}`);
        }
        else {
            const definition = this.registry.get(block.algorithmName);
            errors.push(...this.validateParameters(block, definition, path));
            errors.push(...this.validateParameterInputs(block, definition, availableRefs, knownItemRefs, path, refTypes));
            errors.push(...this.validateInputs(block, definition, knownItemRefs, refTypes, path));
        }
        if (block.registerAs !== undefined) {
            errors.push(`${path}: "registerAs" is no longer accepted (3.11.0): registers are gone — link the block straight to ` +
                'the blocks that use its output, and name it in a COV trigger with "blockRef"');
        }
        // Validate inputs
        if (block.inputs) {
            for (const inputRef of block.inputs) {
                if (inputRef === '$node')
                    continue;
                if (knownItemRefs.has(inputRef))
                    continue;
                if (availableRefs.has(inputRef))
                    continue;
                errors.push(`${path}: input "${inputRef}" does not resolve to a known block ref, itemRef, or "$node"`);
            }
            // Self-reference check
            if (block.inputs.includes(block.ref)) {
                errors.push(`${path}: block references itself`);
            }
        }
        // Validate order-only deps (`after`) — same ref rules as inputs
        if (block.after) {
            for (const afterRef of block.after) {
                if (afterRef === '$node')
                    continue;
                if (knownItemRefs.has(afterRef))
                    continue;
                if (availableRefs.has(afterRef))
                    continue;
                errors.push(`${path}: after "${afterRef}" does not resolve to a known block ref, itemRef, or "$node"`);
            }
            if (block.after.includes(block.ref)) {
                errors.push(`${path}: block lists itself in "after"`);
            }
        }
        // FOREACH / FILTER validation
        if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName)) {
            if (!block.itemRef) {
                errors.push(`${path}: ${block.algorithmName} block must have "itemRef"`);
            }
            if (!block.subWorkflow) {
                errors.push(`${path}: ${block.algorithmName} block must have "subWorkflow"`);
            }
            else {
                if (block.itemRef && availableRefs.has(block.itemRef)) {
                    errors.push(`${path}: itemRef "${block.itemRef}" conflicts with an existing block ref`);
                }
                errors.push(...this.validateSubWorkflow(block.subWorkflow, availableRefs, knownItemRefs, `${path}.subWorkflow`, refTypes));
            }
        }
        // IF validation
        if (block.algorithmName === 'IF') {
            if (!block.inputs || block.inputs.length < 1) {
                errors.push(`${path}: IF block must have at least 1 input (the predicate)`);
            }
            if (!block.thenWorkflow && !block.elseWorkflow) {
                errors.push(`${path}: IF block must have at least "thenWorkflow" or "elseWorkflow"`);
            }
            if (block.thenWorkflow) {
                errors.push(...this.validateSubWorkflow(block.thenWorkflow, availableRefs, knownItemRefs, `${path}.thenWorkflow`, refTypes));
            }
            if (block.elseWorkflow) {
                errors.push(...this.validateSubWorkflow(block.elseWorkflow, availableRefs, knownItemRefs, `${path}.elseWorkflow`, refTypes));
            }
        }
        return errors;
    }
    /**
     * Validates a block's parameters against its algorithm's declaration, so a mistake is refused
     * when the analytic is saved instead of failing — or being silently ignored — at every run:
     * an unknown parameter name, a required parameter left empty, a value outside the allowed
     * choices, text where a number or a boolean is expected.
     */
    validateParameters(block, definition, path) {
        var _a, _b;
        const errors = [];
        const declared = new Map(definition.parameters.map((parameter) => [parameter.name, parameter]));
        const given = (_a = block.parameters) !== null && _a !== void 0 ? _a : {};
        for (const [name, value] of Object.entries(given)) {
            const parameter = declared.get(name);
            if (!parameter) {
                const names = [...declared.keys()];
                errors.push(`${path}: unknown parameter "${name}" for ${definition.name}${didYouMean(name, names)}` +
                    (names.length ? ` (its parameters: ${names.join(', ')})` : ' (it takes no parameter)'));
                continue;
            }
            if (isBlankParameter(value))
                continue;
            const text = String(value).trim();
            if (parameter.options) {
                if (!parameter.options.some((option) => String(option).toLowerCase() === text.toLowerCase())) {
                    errors.push(`${path}: parameter "${name}" must be one of ${parameter.options.map((o) => JSON.stringify(o)).join(', ')}, ` +
                        `got ${JSON.stringify(value)}`);
                }
            }
            else if (parameter.type === 'number' && !(typeof value === 'number' ? Number.isFinite(value) : !isNaN(Number(text)))) {
                errors.push(`${path}: parameter "${name}" must be a number, got ${JSON.stringify(value)}`);
            }
            else if (parameter.type === 'boolean' && typeof value !== 'boolean' && !/^(true|false)$/i.test(text)) {
                errors.push(`${path}: parameter "${name}" must be true or false, got ${JSON.stringify(value)}`);
            }
        }
        const bound = (_b = block.parameterInputs) !== null && _b !== void 0 ? _b : {};
        for (const parameter of definition.parameters) {
            // A parameter a block gives is there at run time: the block checks it then.
            if (parameter.required && isBlankParameter(given[parameter.name]) && !(parameter.name in bound && parameter.dynamic !== false)) {
                errors.push(`${path}: missing required parameter "${parameter.name}" of ${definition.name}`);
            }
        }
        errors.push(...this.validateParameterFormats(definition, given, path));
        return errors;
    }
    /**
     * Checks the static values of the parameters declared with a `format` (IAlgorithmParameter):
     * a regex that does not compile, bad regex flags, a GET_NODES_BY_PATH path that cannot be
     * read — refused at save, with the message the block would fail with at every run. A value
     * given by a block (parameterInputs) is checked when the block runs.
     */
    validateParameterFormats(definition, given, path) {
        const errors = [];
        // The block's regex is compiled with its static flags, when they are valid.
        let flags = '';
        for (const parameter of definition.parameters.filter((candidate) => candidate.format === 'regexFlags')) {
            const value = given[parameter.name];
            if (isBlankParameter(value))
                continue;
            try {
                (0, regex_1.checkRegexFlags)(String(value), `${path}: invalid "${parameter.name}"`);
                flags = String(value);
            }
            catch (error) {
                errors.push(messageOf(error));
            }
        }
        for (const parameter of definition.parameters) {
            const value = given[parameter.name];
            if (isBlankParameter(value))
                continue;
            try {
                if (parameter.format === 'regex')
                    (0, regex_1.compileRegex)(String(value), flags, `${path}: invalid "${parameter.name}"`);
                if (parameter.format === 'nodePath')
                    (0, nodePath_1.parseNodePath)(String(value));
            }
            catch (error) {
                errors.push(parameter.format === 'nodePath' ? `${path}: invalid "${parameter.name}": ${messageOf(error)}` : messageOf(error));
            }
        }
        return errors;
    }
    /**
     * Validates `parameterInputs`: an object of parameter name → ref, each parameter declared by
     * the block and not static-only (`dynamic: false`), each ref a block, an itemRef or '$node'.
     */
    validateParameterInputs(block, definition, availableRefs, knownItemRefs, path, refTypes) {
        const bound = block.parameterInputs;
        if (bound === undefined)
            return [];
        if (!bound || typeof bound !== 'object' || Array.isArray(bound)) {
            return [`${path}: "parameterInputs" must be an object of parameter name → block ref`];
        }
        const errors = [];
        const declared = new Map(definition.parameters.map((parameter) => [parameter.name, parameter]));
        for (const [name, ref] of Object.entries(bound)) {
            const parameter = declared.get(name);
            if (!parameter) {
                const names = [...declared.keys()];
                errors.push(`${path}: parameterInputs names an unknown parameter "${name}" of ${definition.name}${didYouMean(name, names)}` +
                    (names.length ? ` (its parameters: ${names.join(', ')})` : ' (it takes no parameter)'));
                continue;
            }
            if (parameter.dynamic === false) {
                errors.push(`${path}: parameter "${name}" of ${definition.name} must stay static — it cannot be given by a block`);
                continue;
            }
            if (typeof ref !== 'string' || ref.trim() === '') {
                errors.push(`${path}: parameterInputs.${name} must be a block ref, got ${JSON.stringify(ref)}`);
                continue;
            }
            if (ref === block.ref) {
                errors.push(`${path}: parameterInputs.${name} references the block itself`);
                continue;
            }
            if (ref !== '$node' && !knownItemRefs.has(ref) && !availableRefs.has(ref)) {
                errors.push(`${path}: parameterInputs.${name} "${ref}" does not resolve to a known block ref, itemRef, or "$node"` +
                    didYouMean(ref, [...availableRefs, ...knownItemRefs]));
                continue;
            }
            // The run would refuse it (a node is not a parameter value), and so does the builder.
            const source = this.typeOfRef(ref, knownItemRefs, refTypes);
            if ((0, flowTypes_1.isNodeFlowType)(source)) {
                errors.push(`${path}: parameterInputs.${name} "${ref}" gives ${source} — a node or a list of nodes cannot be ` +
                    'the value of a parameter: read the field you need from it first (e.g. GET_NODE_INFO)');
            }
        }
        return errors;
    }
    /**
     * Validates a sub-workflow (FOREACH subWorkflow, IF thenWorkflow/elseWorkflow).
     * Sub-blocks can reference: local refs, parent refs, and known item refs.
     */
    validateSubWorkflow(subWorkflow, parentRefs, parentItemRefs, path, parentTypes) {
        const errors = [];
        if (!subWorkflow.blocks || !Array.isArray(subWorkflow.blocks)) {
            errors.push(`${path}: "blocks" must be an array`);
            return errors;
        }
        if (!subWorkflow.outputRef) {
            errors.push(`${path}: missing "outputRef"`);
        }
        const localRefs = new Set();
        const knownItemRefs = new Set(parentItemRefs);
        // A local block shadows an outer one of the same ref.
        const refTypes = new Map(parentTypes);
        // Collect local refs and nested itemRefs
        for (const block of subWorkflow.blocks) {
            if (!block.ref) {
                errors.push(`${path}: block is missing "ref"`);
                continue;
            }
            if (localRefs.has(block.ref)) {
                errors.push(`${path}: duplicate block ref "${block.ref}"`);
            }
            localRefs.add(block.ref);
            refTypes.set(block.ref, this.outputTypeOf(block));
            if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.itemRef) {
                knownItemRefs.add(block.itemRef);
            }
        }
        // Validate outputRef
        if (subWorkflow.outputRef && !localRefs.has(subWorkflow.outputRef)) {
            errors.push(`${path}: outputRef "${subWorkflow.outputRef}" does not match any block ref`);
        }
        // All resolvable refs: local + parent blocks + item refs
        const allRefs = new Set([...localRefs, ...parentRefs]);
        // Validate each block
        for (const block of subWorkflow.blocks) {
            if (!block.ref)
                continue;
            errors.push(...this.validateBlock(block, allRefs, knownItemRefs, `${path}.${block.ref}`, refTypes));
        }
        return errors;
    }
    /**
     * Validates trigger configurations.
     */
    validateTriggers(triggers, config) {
        const errors = [];
        for (let i = 0; i < triggers.length; i++) {
            const trigger = triggers[i];
            const path = `triggers[${i}]`;
            if (!trigger.type) {
                errors.push(`${path}: missing "type"`);
                continue;
            }
            if (trigger.type === 'INTERVAL_TIME') {
                const interval = typeof trigger.intervalTimeMs === 'number'
                    ? trigger.intervalTimeMs
                    : typeof trigger.value === 'number'
                        ? trigger.value
                        : undefined;
                if (typeof interval !== 'number' || interval <= 0) {
                    errors.push(`${path}: INTERVAL_TIME requires "intervalTimeMs" > 0`);
                }
            }
            if (trigger.type === 'CRON') {
                const cron = typeof trigger.cronExpression === 'string'
                    ? trigger.cronExpression
                    : typeof trigger.value === 'string'
                        ? trigger.value
                        : undefined;
                if (typeof cron !== 'string' || cron.trim().length === 0) {
                    errors.push(`${path}: CRON requires non-empty "cronExpression"`);
                }
            }
            if (trigger.type === 'COV') {
                errors.push(...this.validateCOVTarget(trigger, config, path));
                if (trigger.threshold !== undefined && typeof trigger.threshold !== 'number') {
                    errors.push(`${path}: COV "threshold" must be a number when provided`);
                }
            }
        }
        return errors;
    }
    /**
     * What a COV trigger watches: `blockRef`, "$node" or a top-level block of the execution workflow
     * that gives a value that can be watched (an endpoint node, ENDPOINT_NODE_CURRENT_VALUE_MODEL,
     * GET_ATTRIBUTE_MODEL), and whose blocks before it write nothing — the organ runs them, writing
     * nothing, to get the value to bind. A register (`inputRegister`) is refused since 3.11.0.
     */
    validateCOVTarget(trigger, config, path) {
        var _a;
        const hasRegister = typeof trigger.inputRegister === 'string' && trigger.inputRegister.trim().length > 0;
        if (trigger.blockRef === undefined) {
            return [hasRegister
                    ? `${path}: COV "inputRegister" is no longer accepted (3.11.0): registers are gone — name the watched block with "blockRef"`
                    : `${path}: COV requires "blockRef" (the block whose value is watched, or "$node")`];
        }
        if (typeof trigger.blockRef !== 'string' || trigger.blockRef.trim().length === 0) {
            return [`${path}: COV "blockRef" must be the ref of a block (or "$node")`];
        }
        const errors = [];
        if (trigger.inputRegister !== undefined) {
            errors.push(`${path}: COV takes "blockRef" only: remove "inputRegister"`);
        }
        const ref = trigger.blockRef;
        if (ref === covTarget_1.COV_WORK_NODE_REF)
            return errors;
        const blocks = Array.isArray((_a = config.executionWorkflow) === null || _a === void 0 ? void 0 : _a.blocks) ? config.executionWorkflow.blocks : [];
        const target = blocks.find((block) => block.ref === ref);
        if (!target) {
            const refs = blocks.map((block) => block.ref).filter((r) => typeof r === 'string');
            errors.push(`${path}: COV blockRef "${ref}" is not a top-level block of the executionWorkflow${didYouMean(ref, refs)}`);
            return errors;
        }
        if ((0, analysisWorkflowBlock_1.isIterationBlock)(target.algorithmName) || target.algorithmName === 'IF') {
            errors.push(`${path}: COV blockRef "${ref}" is a ${target.algorithmName}: name the block that gives the endpoint ` +
                '(or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL)');
            return errors;
        }
        const type = this.outputTypeOf(target);
        if (this.isKnownFlowType(type) && !['any', 'spinalnode', 'spinalattribute'].includes((0, flowTypes_1.flowTypeKey)(type))) {
            errors.push(`${path}: COV blockRef "${ref}" gives ${type}, which cannot be watched — name the block that gives the ` +
                'endpoint node, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL');
        }
        // To bind, the organ runs the blocks before the target writing nothing: one that writes or
        // acts would not run, and the target would get nothing.
        const writers = (0, covTarget_1.allBlocks)((0, covTarget_1.upstreamRefs)(blocks, ref))
            .filter((block) => typeof block.algorithmName === 'string' && this.registry.has(block.algorithmName))
            .filter((block) => { var _a; return (0, core_1.dryRunBehaviourOf)(this.registry.get(block.algorithmName), ((_a = block.parameters) !== null && _a !== void 0 ? _a : {})) === 'held'; })
            .map((block) => `"${block.ref}" (${block.algorithmName})`);
        if (writers.length > 0) {
            errors.push(`${path}: COV blockRef "${ref}" depends on ${writers.join(', ')}, which write(s) or act(s): to bind, the ` +
                `blocks before "${ref}" run writing nothing, so it would get no value — make it depend on blocks that only read`);
        }
        return errors;
    }
    // ─────────────────────────────────────────────────────
    //  TRIGGER CONFIGURATION
    // ─────────────────────────────────────────────────────
    /**
     * Stores trigger configurations as an attribute on the analysis trigger node.
     */
    storeTriggerConfig(analysisNode, triggers) {
        return __awaiter(this, void 0, void 0, function* () {
            const triggerNode = yield this.nodeManager.getAnalysisTriggerNode(analysisNode);
            yield spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(triggerNode, 'triggerConfig', { triggers: JSON.stringify(triggers) });
        });
    }
}
exports.default = AnalysisFactoryService;
/** The author and the comment a save gave for its version, if any. */
function versionNote(options) {
    var _a;
    const { author, comment } = (_a = options.version) !== null && _a !== void 0 ? _a : {};
    return Object.assign(Object.assign({}, (author ? { author } : {})), (comment ? { comment } : {}));
}
//# sourceMappingURL=AnalysisFactoryService.js.map