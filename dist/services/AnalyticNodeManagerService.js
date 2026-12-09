"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/* eslint-disable @typescript-eslint/no-explicit-any */
const analysisWorkflowBlock_1 = require("../constants/analysisWorkflowBlock");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const analysisNode_1 = require("../constants/analysisNode");
const analysisContext_1 = require("../constants/analysisContext");
const analysisAnchor_1 = require("../constants/analysisAnchor");
const analysisExecutionWorkflow_1 = require("../constants/analysisExecutionWorkflow");
const analysisInput_1 = require("../constants/analysisInput");
const analysisOutput_1 = require("../constants/analysisOutput");
const analysisTrigger_1 = require("../constants/analysisTrigger");
const analysisWorknodeResolver_1 = require("../constants/analysisWorknodeResolver");
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const version_1 = require("../version");
const WorkflowBlockManagerService_1 = __importDefault(require("./WorkflowBlockManagerService"));
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
class AnalyticNodeManagerService {
    // eslint-disable-next-line @typescript-eslint/no-empty-function
    constructor() { }
    // #region CONTEXT
    /**
     * Retrieves and returns all contexts
     * handled by this service (type analysisContext)
     * @return {*}  {SpinalNode<any>[]}
     * @memberof AnalyticService
     */
    async getContexts(graph) {
        const contexts = await graph.getChildren();
        const analysisContexts = contexts.filter((context) => context.getType().get() === analysisContext_1.ANALYSIS_CONTEXT_NODE_TYPE);
        return analysisContexts;
    }
    /**
     * This method use the context name to find and return the info of that context. If the context does not exist, it returns undefined.
     * If multiple contexts have the same name, it returns the first one.
     * @param {string} contextName
     * @return {*}  {(SpinalNode<any> | undefined)}
     * @memberof AnalyticService
     */
    async getContext(contextName, graph) {
        const contexts = await this.getContexts(graph);
        if (!contexts)
            return undefined;
        return contexts.find((context) => context.getName().get() === contextName);
    }
    /**
     * This method creates a new context and returns the info of the newly created context.
     * If the context already exists (same name), it just returns the info of that context instead of creating a new one.
     * @param {string} contextName
     * @return {*}  {Promise<SpinalNode<any>>}
     * @memberof AnalyticService
     */
    async createContext(contextName, graph) {
        const alreadyExists = await this.getContext(contextName, graph);
        if (alreadyExists) {
            console.error(`Context ${contextName} already exists`);
            return alreadyExists;
        }
        const contextNode = new spinal_env_viewer_graph_service_1.SpinalContext(contextName, analysisContext_1.ANALYSIS_CONTEXT_NODE_TYPE);
        return graph.addContext(contextNode).then((context) => {
            spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(context, "metadata", {
                version: version_1.VERSION
            });
            return context;
        });
    }
    async getContextOfAnalytic(analyticNode) {
        if (analyticNode.getType().get() !== analysisNode_1.ANALYSIS_NODE_TYPE) {
            throw new Error('Node is not an analysis node');
        }
        const parents = await analyticNode.getParents(analysisNode_1.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
        if (parents.length === 0) {
            throw new Error('Node is either not an Analysis node or is not linked to any analysis context ( should not happen since analysis nodes are always linked to a context)');
        }
        return parents[0];
    }
    // #endregion CONTEXT
    // #region ANALYSIS
    /**
     * Adds a new analysis node, also adds the mandatory children nodes of the analysis node, and links the analysis node to the specified context.
     * @async
     * @param {IAnalytic} analysisNodeInfo - The information for the new analytic to add.
     * @param {string} contextId - The ID of the context in which to add the analytic.
     * @returns {Promise<SpinalNode<any>>} A Promise that resolves to the newly created analytic info.
     * @memberof AnalyticService
     */
    async addAnalysisNode(analysisNodeName, analysisNodeDescription, contextNode, concurrency, status, errorPolicy, reports) {
        const analysisNodeInfo = {
            name: analysisNodeName,
            description: analysisNodeDescription,
            type: analysisNode_1.ANALYSIS_NODE_TYPE,
        };
        const analysisNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode(analysisNodeInfo);
        const analysisNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(analysisNodeId);
        if (!analysisNode)
            throw new Error('Failed to create analytic node');
        await contextNode.addChildInContext(analysisNode, analysisNode_1.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        // Store the concurrency config and lifecycle status as visible/editable
        // documentation attributes, and stamp the initial revision.
        await this.setConcurrencyConfig(analysisNode, concurrency);
        await this.setStatus(analysisNode, status);
        await this.setErrorPolicy(analysisNode, errorPolicy);
        await this.setReportSettings(analysisNode, reports);
        this.setLastUpdate(analysisNode);
        // Add mandatory sub-nodes (workflows, anchor, trigger, ...).
        await this.addMandatorySubNodes(analysisNode, contextNode);
        return analysisNode;
    }
    /**
     * Creates the mandatory sub-node structure under an analysis node (execution /
     * input / output workflows, trigger, worknode resolver, anchor). Used both when
     * first creating an analysis and when rebuilding it during an update.
     */
    async addMandatorySubNodes(analysisNode, contextNode) {
        await this.addWorkflowNodeToAnalysisNode(analysisNode, contextNode);
        await this.addInputNodeToAnalysisNode(analysisNode, contextNode);
        await this.addOutputNodeToAnalysisNode(analysisNode, contextNode);
        await this.addTriggerNodeToAnalysisNode(analysisNode, contextNode);
        await this.addWorknodeResolverNodeToAnalysisNode(analysisNode, contextNode);
        await this.addAnchorNodeToAnalysisNode(analysisNode, contextNode);
    }
    /**
     * Wipes everything under an analysis node — all mandatory sub-nodes (workflows,
     * trigger, anchor) and their contents — while keeping the analysis node itself.
     * This is `deleteAnalysisNode` minus the deletion of the analysis node, and is
     * used by the update flow to rebuild the structure from a fresh config.
     *
     * Externally-anchored target nodes are detached (not removed): like delete, only
     * the anchor *relation* is dropped so the building/digital-twin nodes survive.
     */
    async resetAnalysisSubNodes(analysisNode) {
        // Detach the externally-anchored target node(s) first so they aren't removed.
        const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
        if (anchorNode && anchorNode.getRelationNames().includes(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION)) {
            await anchorNode.removeRelation(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        }
        // Remove only the mandatory sub-node relations (containers carry their blocks
        // with them). We target these explicitly — NOT every relation — so the node's
        // own documentation attributes (concurrency, status) are left untouched.
        const mandatoryRelations = [
            analysisExecutionWorkflow_1.ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION,
            analysisInput_1.ANALYSIS_NODE_TO_INPUT_NODE_RELATION,
            analysisOutput_1.ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION,
            analysisTrigger_1.ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION,
            analysisWorknodeResolver_1.ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION,
            analysisAnchor_1.ANALYSIS_NODE_TO_ANCHOR_RELATION,
        ];
        const existing = analysisNode.getRelationNames();
        for (const relation of mandatoryRelations) {
            if (!existing.includes(relation))
                continue;
            const children = await analysisNode.getChildren(relation);
            for (const child of children) {
                await child.removeFromGraph();
            }
        }
    }
    /**
     * Normalizes a (possibly partial / undefined) concurrency config into a complete,
     * validated one, applying defaults. Used both when storing on a node and when
     * reading back, so callers always get a concrete `{ mode, limit }`.
     */
    normalizeConcurrency(concurrency) {
        const mode = (concurrency === null || concurrency === void 0 ? void 0 : concurrency.mode) === 'FULL' || (concurrency === null || concurrency === void 0 ? void 0 : concurrency.mode) === 'SEQUENTIAL' || (concurrency === null || concurrency === void 0 ? void 0 : concurrency.mode) === 'BOUNDED'
            ? concurrency.mode
            : analysisNode_1.DEFAULT_CONCURRENCY.mode;
        let limit = analysisNode_1.DEFAULT_CONCURRENCY_LIMIT;
        if (mode === 'BOUNDED' && typeof (concurrency === null || concurrency === void 0 ? void 0 : concurrency.limit) === 'number' && Number.isFinite(concurrency.limit)) {
            limit = Math.max(1, Math.floor(concurrency.limit));
        }
        return { mode, limit };
    }
    /**
     * Reads the work-node concurrency config from the analysis node's documentation
     * attributes (category {@link CONCURRENCY_CATEGORY}). Falls back to
     * {@link DEFAULT_CONCURRENCY} for any missing/malformed field (e.g. analyses
     * created before this feature existed, or a hand-edited invalid value).
     */
    async getConcurrencyConfig(analysisNode) {
        var _a, _b;
        const attrs = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(analysisNode, analysisNode_1.CONCURRENCY_CATEGORY);
        if (!attrs || attrs.length === 0)
            return { ...analysisNode_1.DEFAULT_CONCURRENCY };
        const modeAttr = attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisNode_1.CONCURRENCY_ATTR_MODE; });
        const limitAttr = attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisNode_1.CONCURRENCY_ATTR_LIMIT; });
        const rawMode = (_a = modeAttr === null || modeAttr === void 0 ? void 0 : modeAttr.value) === null || _a === void 0 ? void 0 : _a.get();
        const rawLimit = (_b = limitAttr === null || limitAttr === void 0 ? void 0 : limitAttr.value) === null || _b === void 0 ? void 0 : _b.get();
        return this.normalizeConcurrency({
            mode: rawMode,
            limit: typeof rawLimit === 'number' ? rawLimit : Number(rawLimit),
        });
    }
    /**
     * Writes the work-node concurrency config as documentation attributes on the
     * analysis node (creating the category/attributes on first write). Normalizes the
     * input first so stored values are always valid.
     */
    async setConcurrencyConfig(analysisNode, concurrency) {
        const normalized = this.normalizeConcurrency(concurrency);
        await spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(analysisNode, analysisNode_1.CONCURRENCY_CATEGORY, {
            [analysisNode_1.CONCURRENCY_ATTR_MODE]: normalized.mode,
            [analysisNode_1.CONCURRENCY_ATTR_LIMIT]: String(normalized.limit),
        });
    }
    /**
     * Coerces an arbitrary value into a valid {@link AnalysisStatus}. Anything that
     * isn't exactly "Active" falls back to {@link DEFAULT_ANALYSIS_STATUS} (Inactive),
     * so a missing/typo'd/hand-edited value never accidentally activates an analysis.
     */
    normalizeStatus(status) {
        return typeof status === 'string' && status.trim().toLowerCase() === 'active'
            ? 'Active'
            : analysisNode_1.DEFAULT_ANALYSIS_STATUS;
    }
    /**
     * Reads the lifecycle status from the analysis node's documentation attributes.
     * Falls back to {@link DEFAULT_ANALYSIS_STATUS} (Inactive) when missing or invalid
     * — including analyses created before this feature existed, which are therefore
     * treated as parked until explicitly activated.
     */
    async getStatus(analysisNode) {
        var _a;
        const attrs = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(analysisNode, analysisNode_1.STATUS_CATEGORY);
        const statusAttr = attrs === null || attrs === void 0 ? void 0 : attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisNode_1.STATUS_ATTR; });
        return this.normalizeStatus((_a = statusAttr === null || statusAttr === void 0 ? void 0 : statusAttr.value) === null || _a === void 0 ? void 0 : _a.get());
    }
    /**
     * Convenience predicate: true when the analysis is Active (the organ should run it).
     */
    async isAnalysisActive(analysisNode) {
        return (await this.getStatus(analysisNode)) === 'Active';
    }
    /**
     * Writes the lifecycle status as a documentation attribute on the analysis node
     * (creating the category/attribute on first write). Normalizes first so the stored
     * value is always a valid status.
     */
    async setStatus(analysisNode, status) {
        await spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(analysisNode, analysisNode_1.STATUS_CATEGORY, { [analysisNode_1.STATUS_ATTR]: this.normalizeStatus(status) });
    }
    /**
     * Coerces an arbitrary value into a valid {@link ErrorPolicy}. Only an explicit "stop"
     * selects fail-fast; anything else (missing, typo'd, or "continue") falls back to
     * {@link DEFAULT_ERROR_POLICY} (continue) — so analyses default to fault-isolated.
     */
    normalizeErrorPolicy(policy) {
        return typeof policy === 'string' && policy.trim().toLowerCase() === 'stop'
            ? 'stop'
            : analysisNode_1.DEFAULT_ERROR_POLICY;
    }
    /**
     * Reads the error policy from the analysis node's documentation attributes. Falls back
     * to {@link DEFAULT_ERROR_POLICY} (continue) when missing or invalid — including analyses
     * created before this feature existed, which therefore become fault-isolated by default.
     */
    async getErrorPolicy(analysisNode) {
        var _a;
        const attrs = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(analysisNode, analysisNode_1.ERROR_POLICY_CATEGORY);
        const policyAttr = attrs === null || attrs === void 0 ? void 0 : attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisNode_1.ERROR_POLICY_ATTR; });
        return this.normalizeErrorPolicy((_a = policyAttr === null || policyAttr === void 0 ? void 0 : policyAttr.value) === null || _a === void 0 ? void 0 : _a.get());
    }
    /**
     * Writes the error policy as a documentation attribute on the analysis node (creating the
     * category/attribute on first write). Normalizes first so the stored value is always valid.
     */
    async setErrorPolicy(analysisNode, policy) {
        await spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(analysisNode, analysisNode_1.ERROR_POLICY_CATEGORY, { [analysisNode_1.ERROR_POLICY_ATTR]: this.normalizeErrorPolicy(policy) });
    }
    /**
     * Coerces arbitrary report settings into valid ones: counts are whole numbers from 0 to
     * {@link MAX_REPORTS_KEPT}, anything missing or invalid falls back to
     * {@link DEFAULT_REPORT_SETTINGS}.
     */
    normalizeReportSettings(settings) {
        const raw = settings && typeof settings === 'object' ? settings : {};
        const count = (value, fallback) => {
            const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
            return Number.isFinite(n) ? Math.min(analysisNode_1.MAX_REPORTS_KEPT, Math.max(0, Math.floor(n))) : fallback;
        };
        const flag = (value, fallback) => {
            if (typeof value === 'boolean')
                return value;
            if (value === 'true')
                return true;
            if (value === 'false')
                return false;
            return fallback;
        };
        return {
            keep: count(raw.keep, analysisNode_1.DEFAULT_REPORT_SETTINGS.keep),
            keepFailed: count(raw.keepFailed, analysisNode_1.DEFAULT_REPORT_SETTINGS.keepFailed),
            detailed: flag(raw.detailed, analysisNode_1.DEFAULT_REPORT_SETTINGS.detailed),
        };
    }
    /**
     * Reads which execution reports the analysis keeps, from its documentation attributes
     * (category {@link REPORTS_CATEGORY}). Defaults for analyses that have none.
     */
    async getReportSettings(analysisNode) {
        const attrs = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(analysisNode, analysisNode_1.REPORTS_CATEGORY);
        const value = (label) => { var _a, _b; return (_b = (_a = attrs === null || attrs === void 0 ? void 0 : attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === label; })) === null || _a === void 0 ? void 0 : _a.value) === null || _b === void 0 ? void 0 : _b.get(); };
        return this.normalizeReportSettings({
            keep: value(analysisNode_1.REPORTS_ATTR_KEEP),
            keepFailed: value(analysisNode_1.REPORTS_ATTR_KEEP_FAILED),
            detailed: value(analysisNode_1.REPORTS_ATTR_DETAILED),
        });
    }
    /** Writes which execution reports the analysis keeps, normalized first. */
    async setReportSettings(analysisNode, settings) {
        const normalized = this.normalizeReportSettings(settings);
        await spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(analysisNode, analysisNode_1.REPORTS_CATEGORY, {
            [analysisNode_1.REPORTS_ATTR_KEEP]: String(normalized.keep),
            [analysisNode_1.REPORTS_ATTR_KEEP_FAILED]: String(normalized.keepFailed),
            [analysisNode_1.REPORTS_ATTR_DETAILED]: String(normalized.detailed),
        });
    }
    /**
     * Reads the last-update revision (ms timestamp) from the analysis node's info.
     * Returns 0 when never stamped (e.g. analyses created before this feature). The
     * organ uses this to detect when an analysis was updated and must be re-assessed.
     */
    getLastUpdate(analysisNode) {
        var _a, _b;
        const v = (_b = (_a = analysisNode.info) === null || _a === void 0 ? void 0 : _a.lastUpdate) === null || _b === void 0 ? void 0 : _b.get();
        return typeof v === 'number' ? v : 0;
    }
    /**
     * Stamps the analysis node with a new last-update revision (defaults to now).
     * Stored in node.info (internal bookkeeping, not a panel attribute). Bumped on
     * every successful update so the organ can tell the structure changed.
     */
    setLastUpdate(analysisNode, ts = Date.now()) {
        if (!analysisNode.info.lastUpdate) {
            analysisNode.info.add_attr('lastUpdate', ts);
        }
        else {
            analysisNode.info.lastUpdate.set(ts);
        }
    }
    async getAnalysisNodesByContextName(contextName, graph) {
        const context = await this.getContext(contextName, graph);
        if (!context)
            throw new Error(`Context with name ${contextName} not found`);
        const analysisNodes = await context.getChildren(analysisNode_1.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
        return analysisNodes;
    }
    async getAnalysisNodesByContextNode(contextNode) {
        const analysisNodes = await contextNode.getChildren(analysisNode_1.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
        return analysisNodes;
    }
    async getAnalysisNodeByContextNode(contextNode, analysisNodeName) {
        const analysisNodes = await this.getAnalysisNodesByContextNode(contextNode);
        const analysisNode = analysisNodes.find((node) => node.getName().get() === analysisNodeName);
        if (!analysisNode)
            return undefined;
        return analysisNode;
    }
    async getAnalysisNode(contextName, analyticName, graph) {
        const analysisNodes = await this.getAnalysisNodesByContextName(contextName, graph);
        const analysisNode = analysisNodes.find((node) => node.getName().get() === analyticName);
        if (!analysisNode)
            return undefined;
        return analysisNode;
    }
    // #endregion ANALYSIS
    // #region ANALYSIS DETAILS
    /**
     * Extracts a complete JSON descriptor from an existing analysis node.
     * The returned object conforms to IAnalysisConfigJSON and can be fed
     * back into AnalysisFactoryService.createFromJSON() to recreate the analysis.
     *
     * @param analysisNode - The SpinalNode of type analysisNode
     * @returns A round-trippable IAnalysisConfigJSON
     */
    async getAnalyticDetails(analysisNode) {
        var _a, _b;
        const blockManager = new WorkflowBlockManagerService_1.default();
        const context = await this.getContextOfAnalytic(analysisNode);
        // ── Anchor ──
        const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
        const anchorTargets = await anchorNode.getChildren(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION);
        const anchorNodeId = anchorTargets.length > 0
            ? anchorTargets[0]._server_id
            : undefined;
        // ── Workflows ──
        const resolverNode = await this.getAnalysisWorknodeResolverNode(analysisNode);
        const inputNode = await this.getAnalysisInputNode(analysisNode);
        const executionNode = await this.getAnalysisExecutionWorkflowNode(analysisNode);
        const resolverDAG = await blockManager.loadWorkflowDAG(resolverNode);
        const inputDAG = await blockManager.loadWorkflowDAG(inputNode);
        const executionDAG = await blockManager.loadWorkflowDAG(executionNode);
        // ── Build result ──
        const result = {
            contextName: context.getName().get(),
            analysisName: analysisNode.getName().get(),
            // server_id is stable per-node across processes in modern BOS, so it's both the key
            // organ-analysis assignment matches on and what the rest of the api-server loads by.
            analysisId: analysisNode._server_id,
            description: (_b = (_a = analysisNode.info.description) === null || _a === void 0 ? void 0 : _a.get()) !== null && _b !== void 0 ? _b : '',
        };
        if (anchorNodeId)
            result.anchorNodeId = String(anchorNodeId);
        if (resolverDAG.blocks.length > 0)
            result.worknodeResolver = this.dagToWorkflowConfig(resolverDAG.blocks);
        if (inputDAG.blocks.length > 0)
            result.inputWorkflow = this.dagToWorkflowConfig(inputDAG.blocks);
        if (executionDAG.blocks.length > 0)
            result.executionWorkflow = this.dagToWorkflowConfig(executionDAG.blocks);
        // ── Triggers ──
        const triggers = await this.getTriggerConfigs(analysisNode);
        if (triggers.length > 0)
            result.triggers = triggers;
        // ── Concurrency ── (always emitted so the active strategy is explicit)
        result.concurrency = await this.getConcurrencyConfig(analysisNode);
        // ── Status ── (always emitted so the lifecycle state is explicit)
        result.status = await this.getStatus(analysisNode);
        // ── Error policy ── (always emitted so the failure behavior is explicit)
        result.errorPolicy = await this.getErrorPolicy(analysisNode);
        // ── Execution reports kept ── (always emitted, like the other settings)
        result.reports = await this.getReportSettings(analysisNode);
        return result;
    }
    /**
     * Reads the trigger configurations stored on the analysis trigger node.
     * Returns a clean, round-trippable array of ITriggerConfigJSON (undefined
     * fields stripped). Returns [] when no triggers are configured.
     */
    async getTriggerConfigs(analysisNode) {
        var _a;
        const triggerNode = await this.getAnalysisTriggerNode(analysisNode);
        const attrs = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(triggerNode, analysisTrigger_1.TRIGGER_CATEGORY);
        const configAttr = attrs.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === analysisTrigger_1.TRIGGER_ATTR_CONFIGS; });
        if (!configAttr)
            return [];
        const raw = (_a = configAttr.value) === null || _a === void 0 ? void 0 : _a.get();
        if (typeof raw !== 'string')
            return [];
        let parsed;
        try {
            parsed = JSON.parse(raw);
        }
        catch {
            return [];
        }
        if (!Array.isArray(parsed))
            return [];
        // Strip undefined/null fields so the emitted JSON stays clean.
        return parsed.map((t) => {
            const clean = { type: t.type };
            if (t.id != null)
                clean.id = t.id;
            if (t.intervalTimeMs != null)
                clean.intervalTimeMs = t.intervalTimeMs;
            if (t.cronExpression != null)
                clean.cronExpression = t.cronExpression;
            if (t.inputRegister != null)
                clean.inputRegister = t.inputRegister;
            if (t.threshold != null)
                clean.threshold = t.threshold;
            return clean;
        });
    }
    // #endregion ANALYSIS DETAILS
    // #region DAG → JSON CONVERSION
    /**
     * Converts an array of in-memory workflow blocks back to a JSON workflow config.
     * Blocks are topologically sorted so dependencies appear before dependents.
     */
    dagToWorkflowConfig(blocks) {
        const sorted = this.topologicalSort(blocks);
        const idToRef = this.buildIdToRefMap(sorted);
        return {
            blocks: sorted.map((b) => this.blockToConfig(b, idToRef)),
        };
    }
    /**
     * Converts a sub-workflow (FOREACH / IF branch) back to its JSON config shape.
     * @param parentIdToRef - id→ref map of the parent workflow, used to resolve parent refs in IF branches
     */
    subWorkflowToConfig(sub, parentIdToRef) {
        var _a;
        const subIdToRef = this.buildIdToRefMap(sub.blocks);
        // Merge parent refs so IF sub-block inputs referencing parent blocks resolve correctly
        const mergedIdToRef = new Map([...parentIdToRef, ...subIdToRef]);
        return {
            blocks: sub.blocks.map((b) => this.blockToConfig(b, mergedIdToRef, parentIdToRef)),
            outputRef: (_a = subIdToRef.get(sub.outputBlockId)) !== null && _a !== void 0 ? _a : sub.outputBlockId,
        };
    }
    /**
     * Converts a single IWorkflowBlock to an IBlockConfigJSON.
     * For IF blocks, strips synthetic inputBlockIds that were only added for topological ordering.
     */
    blockToConfig(block, idToRef, parentIdToRef) {
        var _a;
        const config = {
            ref: (_a = idToRef.get(block.id)) !== null && _a !== void 0 ? _a : block.name,
            algorithmName: block.algorithmName,
        };
        if (Object.keys(block.parameters).length > 0) {
            config.parameters = block.parameters;
        }
        // For a container (IF / FOREACH / FILTER), only include the "real" input (predicate /
        // iteration collection at slot 0). Extra inputBlockIds are synthetic ordering deps the
        // factory appends (applyContainerDeps) — emitting them as declared inputs would re-wire
        // (and double-wire → "Cannot add a child twice") those edges on re-import.
        if (block.algorithmName === 'IF' || (0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName)) {
            const realCount = this.getRealInputCount(block);
            const realIds = block.inputBlockIds.slice(0, realCount);
            if (realIds.length > 0) {
                config.inputs = realIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef));
            }
        }
        else if (block.inputBlockIds.length > 0) {
            config.inputs = block.inputBlockIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef));
        }
        // Order-only dependencies (`after`) — emit refs, same id→ref mapping as inputs.
        if (block.orderBlockIds && block.orderBlockIds.length > 0) {
            config.after = block.orderBlockIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef));
        }
        if (block.registerAs) {
            config.registerAs = block.registerAs;
        }
        // FOREACH: add itemRef + (optional) iteration concurrency
        if (block.foreachItemRef) {
            config.itemRef = block.foreachItemRef;
        }
        if (block.foreachConcurrency) {
            config.concurrency = block.foreachConcurrency;
        }
        if (block.subWorkflow) {
            config.subWorkflow = this.subWorkflowToConfig(block.subWorkflow, idToRef);
        }
        if (block.thenWorkflow) {
            config.thenWorkflow = this.subWorkflowToConfig(block.thenWorkflow, idToRef);
        }
        if (block.elseWorkflow) {
            config.elseWorkflow = this.subWorkflowToConfig(block.elseWorkflow, idToRef);
        }
        return config;
    }
    /**
     * Converts an inputBlockId back to its ref string for JSON output.
     */
    idToInputRef(id, idToRef, parentIdToRef) {
        var _a, _b;
        if (id === WorkflowExecutionService_1.WORK_NODE_RESERVED_ID)
            return '$node';
        // Check for FOREACH item virtual IDs (__ITEM_<name>__)
        if (id.startsWith(WorkflowExecutionService_1.FOREACH_ITEM_PREFIX) && id.endsWith(WorkflowExecutionService_1.FOREACH_ITEM_SUFFIX)) {
            return id.slice(WorkflowExecutionService_1.FOREACH_ITEM_PREFIX.length, -WorkflowExecutionService_1.FOREACH_ITEM_SUFFIX.length);
        }
        return (_b = (_a = idToRef.get(id)) !== null && _a !== void 0 ? _a : parentIdToRef === null || parentIdToRef === void 0 ? void 0 : parentIdToRef.get(id)) !== null && _b !== void 0 ? _b : id;
    }
    /**
     * Builds a map of block ID → ref name from an array of blocks.
     * Uses block.name as the ref (which was set from the original ref during creation).
     * Disambiguates duplicate names by appending a suffix.
     */
    buildIdToRefMap(blocks) {
        const idToRef = new Map();
        const usedRefs = new Set();
        for (const block of blocks) {
            let ref = block.name;
            if (usedRefs.has(ref)) {
                let suffix = 2;
                while (usedRefs.has(`${block.name}_${suffix}`))
                    suffix++;
                ref = `${block.name}_${suffix}`;
            }
            usedRefs.add(ref);
            idToRef.set(block.id, ref);
        }
        return idToRef;
    }
    /**
     * Topologically sorts blocks so that dependencies come before dependents.
     * Uses DFS post-order (Kahn-like via recursion).
     */
    topologicalSort(blocks) {
        const blockMap = new Map(blocks.map((b) => [b.id, b]));
        const visited = new Set();
        const result = [];
        const visit = (block) => {
            var _a;
            if (visited.has(block.id))
                return;
            visited.add(block.id);
            // Predecessors = data inputs + order-only deps, so dependents serialize after both.
            for (const depId of [...block.inputBlockIds, ...((_a = block.orderBlockIds) !== null && _a !== void 0 ? _a : [])]) {
                const dep = blockMap.get(depId);
                if (dep)
                    visit(dep);
            }
            result.push(block);
        };
        for (const block of blocks) {
            visit(block);
        }
        return result;
    }
    /**
     * Determines how many "real" (declared) inputs a container block (IF / FOREACH / FILTER) has,
     * excluding the synthetic outer-ref dependencies the factory appends to force topological
     * ordering (see applyContainerDeps).
     *
     * All carry exactly one real input at slot 0 — the IF's boolean predicate, or the iteration
     * collection. Everything after it is synthetic ordering, and must NOT be emitted as a
     * declared input: doing so re-wires (and double-wires) those edges on re-import.
     */
    getRealInputCount(block) {
        return Math.min(1, block.inputBlockIds.length);
    }
    // #endregion DAG → JSON CONVERSION
    // #region ANCHOR
    async linkNodeToAnchorNode(anchorNode, nodeToLink, contextNode) {
        await anchorNode.addChildInContext(nodeToLink, analysisAnchor_1.ANALYSIS_NODE_TO_ANCHOR_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    }
    async removeLinkToAnchorNode(anchorNode, anchoredNode) {
        anchorNode.removeChild(anchoredNode, analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
    }
    // #endregion ANCHOR
    // #region NODE GLOBAL
    async removeChild(parentNode, childNode, relation) {
        try {
            await parentNode.removeChild(childNode, relation, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        }
        catch (e) {
            try {
                await parentNode.removeChild(childNode, relation, spinal_env_viewer_graph_service_1.SPINAL_RELATION_LST_PTR_TYPE);
            }
            catch (e) {
                console.log(e);
            }
        }
    }
    async safeDeleteNode(node, shouldDeleteChildren = false) {
        const relations = node.getRelationNames();
        for (const relation of relations) {
            const children = await node.getChildren(relation);
            for (const child of children) {
                await this.removeChild(node, child, relation);
                if (shouldDeleteChildren)
                    await child.removeFromGraph();
            }
        }
        await node.removeFromGraph();
    }
    async deleteAnalysisContext(contextNode) {
        const analysisNodes = await contextNode.getChildren(analysisNode_1.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
        for (const analysisNode of analysisNodes) {
            await this.deleteAnalysisNode(analysisNode);
        }
        await contextNode.removeFromGraph();
    }
    async deleteAnalysisNode(analysisNode) {
        const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
        const relations = anchorNode.getRelationNames();
        if (relations.includes(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION)) {
            await anchorNode.removeRelation(analysisAnchor_1.ANCHOR_NODE_TO_LINKED_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        }
        await analysisNode.removeFromGraph();
    }
    // #endregion NODE GLOBAL
    // #region ADD ANALYSIS SUBNODES
    async addWorkflowNodeToAnalysisNode(analysisNode, contextNode) {
        const workflowNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisExecutionWorkflow_1.EXECUTION_WORKFLOW_NODE_NAME,
            type: analysisExecutionWorkflow_1.EXECUTION_WORKFLOW_NODE_TYPE
        });
        const workflowNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(workflowNodeId);
        if (!workflowNode)
            throw new Error('Failed to create workflow node');
        await analysisNode.addChildInContext(workflowNode, analysisExecutionWorkflow_1.ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return workflowNode;
    }
    async addInputNodeToAnalysisNode(analysisNode, contextNode) {
        const inputNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisInput_1.INPUT_NODE_NAME,
            type: analysisInput_1.INPUT_NODE_TYPE
        });
        const inputNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(inputNodeId);
        if (!inputNode)
            throw new Error('Failed to create inputs node');
        await analysisNode.addChildInContext(inputNode, analysisInput_1.ANALYSIS_NODE_TO_INPUT_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return inputNode;
    }
    async addOutputNodeToAnalysisNode(analysisNode, contextNode) {
        const outputNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisOutput_1.OUTPUT_NODE_NAME,
            type: analysisOutput_1.OUTPUT_NODE_TYPE
        });
        const outputNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(outputNodeId);
        if (!outputNode)
            throw new Error('Failed to create output node');
        await analysisNode.addChildInContext(outputNode, analysisOutput_1.ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return outputNode;
    }
    async addTriggerNodeToAnalysisNode(analysisNode, contextNode) {
        const triggerNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisTrigger_1.TRIGGER_NODE_NAME,
            type: analysisTrigger_1.TRIGGER_NODE_TYPE
        });
        const triggerNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(triggerNodeId);
        if (!triggerNode)
            throw new Error('Failed to create trigger node');
        await analysisNode.addChildInContext(triggerNode, analysisTrigger_1.ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return triggerNode;
    }
    async addWorknodeResolverNodeToAnalysisNode(analysisNode, contextNode) {
        const worknodeResolverNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisWorknodeResolver_1.WORKNODE_RESOLVER_NODE_NAME,
            type: analysisWorknodeResolver_1.WORKNODE_RESOLVER_NODE_TYPE
        });
        const worknodeResolverNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(worknodeResolverNodeId);
        if (!worknodeResolverNode)
            throw new Error('Failed to create worknode resolver node');
        await analysisNode.addChildInContext(worknodeResolverNode, analysisWorknodeResolver_1.ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return worknodeResolverNode;
    }
    async addAnchorNodeToAnalysisNode(analysisNode, contextNode) {
        const anchorNodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({
            name: analysisAnchor_1.ANCHOR_NODE_NAME,
            type: analysisAnchor_1.ANCHOR_NODE_TYPE
        });
        const anchorNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(anchorNodeId);
        if (!anchorNode)
            throw new Error('Failed to create anchor node');
        await analysisNode.addChildInContext(anchorNode, analysisAnchor_1.ANALYSIS_NODE_TO_ANCHOR_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE, contextNode);
        return anchorNode;
    }
    // #endregion ADD ANALYSIS SUBNODES
    // #region GET ANALYSIS SUBNODES
    async getAnalysisExecutionWorkflowNode(analysisNode) {
        const workflowNode = await analysisNode.getChild(((child) => child.getName().get() === analysisExecutionWorkflow_1.EXECUTION_WORKFLOW_NODE_NAME), analysisExecutionWorkflow_1.ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!workflowNode)
            throw new Error('Workflow node not found for analysis node ' + analysisNode.getName().get());
        return workflowNode;
    }
    async getAnalysisInputNode(analysisNode) {
        const inputNode = await analysisNode.getChild(((child) => child.getName().get() === analysisInput_1.INPUT_NODE_NAME), analysisInput_1.ANALYSIS_NODE_TO_INPUT_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!inputNode)
            throw new Error('Input node not found for analysis node ' + analysisNode.getName().get());
        return inputNode;
    }
    async getAnalysisOutputNode(analysisNode) {
        const outputNode = await analysisNode.getChild(((child) => child.getName().get() === analysisOutput_1.OUTPUT_NODE_NAME), analysisOutput_1.ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!outputNode)
            throw new Error('Output node not found for analysis node ' + analysisNode.getName().get());
        return outputNode;
    }
    async getAnalysisTriggerNode(analysisNode) {
        const triggerNode = await analysisNode.getChild(((child) => child.getName().get() === analysisTrigger_1.TRIGGER_NODE_NAME), analysisTrigger_1.ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!triggerNode)
            throw new Error('Trigger node not found for analysis node ' + analysisNode.getName().get());
        return triggerNode;
    }
    async getAnalysisWorknodeResolverNode(analysisNode) {
        const worknodeResolverNode = await analysisNode.getChild(((child) => child.getName().get() === analysisWorknodeResolver_1.WORKNODE_RESOLVER_NODE_NAME), analysisWorknodeResolver_1.ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!worknodeResolverNode)
            throw new Error('Worknode resolver node not found for analysis node ' + analysisNode.getName().get());
        return worknodeResolverNode;
    }
    async getAnalysisAnchorNodeNode(analysisNode) {
        const anchorNode = await analysisNode.getChild(((child) => child.getName().get() === analysisAnchor_1.ANCHOR_NODE_NAME), analysisAnchor_1.ANALYSIS_NODE_TO_ANCHOR_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        if (!anchorNode)
            throw new Error('Anchor node not found for analysis node ' + analysisNode.getName().get());
        return anchorNode;
    }
    // #endregion GET ANALYSIS SUBNODES
    // #region PRIVATE
    // #endregion PRIVATE
    async reverseChildrenOrder(node, relationName) {
        const myRelation = node.children.PtrLst[relationName].children;
        const ids = myRelation.info.ids;
        [ids[0], ids[1]] = [ids[1], ids[0]];
        const myPtr = await myRelation.ptr.load();
        [myPtr[0], myPtr[1]] = [myPtr[1], myPtr[0]];
        ids._signal_change();
        myPtr._signal_change();
    }
}
exports.default = AnalyticNodeManagerService;
//# sourceMappingURL=AnalyticNodeManagerService.js.map