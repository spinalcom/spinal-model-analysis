/* eslint-disable @typescript-eslint/no-explicit-any */
import { isIterationBlock } from '../constants/analysisWorkflowBlock';
import {
  SpinalGraphService,
  SpinalNode,
  SpinalGraph,
  SpinalContext,
  SPINAL_RELATION_PTR_LST_TYPE,
  SPINAL_RELATION_LST_PTR_TYPE,
} from 'spinal-env-viewer-graph-service';

import {
  ANALYSIS_NODE_TYPE,
  ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION,
  CONCURRENCY_CATEGORY,
  CONCURRENCY_ATTR_MODE,
  CONCURRENCY_ATTR_LIMIT,
  DEFAULT_CONCURRENCY,
  DEFAULT_CONCURRENCY_LIMIT,
  STATUS_CATEGORY,
  STATUS_ATTR,
  DEFAULT_ANALYSIS_STATUS,
  ERROR_POLICY_CATEGORY,
  ERROR_POLICY_ATTR,
  DEFAULT_ERROR_POLICY,
  REPORTS_CATEGORY,
  REPORTS_ATTR_KEEP,
  REPORTS_ATTR_KEEP_FAILED,
  REPORTS_ATTR_DETAILED,
  DEFAULT_REPORT_SETTINGS,
  MAX_REPORTS_KEPT,
} from '../constants/analysisNode';

import {
  ANALYSIS_CONTEXT_NODE_TYPE
} from '../constants/analysisContext';

import { ANALYSIS_NODE_TO_ANCHOR_RELATION, ANCHOR_NODE_NAME, ANCHOR_NODE_TO_LINKED_NODE_RELATION, ANCHOR_NODE_TYPE } from '../constants/analysisAnchor'
import { EXECUTION_WORKFLOW_NODE_NAME, EXECUTION_WORKFLOW_NODE_TYPE, ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION } from '../constants/analysisExecutionWorkflow'
import { ANALYSIS_NODE_TO_INPUT_NODE_RELATION, INPUT_NODE_NAME, INPUT_NODE_TYPE } from '../constants/analysisInput'
import { ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION, OUTPUT_NODE_NAME, OUTPUT_NODE_TYPE } from '../constants/analysisOutput'
import { ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION, TRIGGER_NODE_NAME, TRIGGER_NODE_TYPE, TRIGGER_CATEGORY, TRIGGER_ATTR_CONFIGS } from '../constants/analysisTrigger'
import { ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION, WORKNODE_RESOLVER_NODE_NAME, WORKNODE_RESOLVER_NODE_TYPE } from '../constants/analysisWorknodeResolver'

import { attributeService } from 'spinal-env-viewer-plugin-documentation-service';

import { VERSION } from '../version';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import { WORK_NODE_RESERVED_ID, FOREACH_ITEM_PREFIX, FOREACH_ITEM_SUFFIX } from './WorkflowExecutionService';
import { IAnalysisConfigJSON, IWorkflowConfigJSON, IBlockConfigJSON, ITriggerConfigJSON, IConcurrencyConfig, ConcurrencyMode, AnalysisStatus, ErrorPolicy, IReportSettings } from '../interfaces/IAnalysisConfigJSON';
import { IWorkflowBlock, IWorkflowDAG, ISubWorkflow, blockDependencyIds } from '../interfaces/IWorkflowBlock';

export default class AnalyticNodeManagerService {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  constructor() { }

  // #region CONTEXT

  /**
   * Retrieves and returns all contexts
   * handled by this service (type analysisContext)
   * @return {*}  {SpinalNode<any>[]}
   * @memberof AnalyticService
   */
  public async getContexts(graph: SpinalGraph<any>): Promise<SpinalNode<any>[]> {
    const contexts = await graph.getChildren();
    const analysisContexts = contexts.filter(
      (context) => context.getType().get() === ANALYSIS_CONTEXT_NODE_TYPE
    );
    return analysisContexts;
  }

  /**
   * This method use the context name to find and return the info of that context. If the context does not exist, it returns undefined.
   * If multiple contexts have the same name, it returns the first one.
   * @param {string} contextName
   * @return {*}  {(SpinalNode<any> | undefined)}
   * @memberof AnalyticService
   */
  public async getContext(contextName: string, graph: SpinalGraph<any>): Promise<SpinalNode<any> | undefined> {
    const contexts = await this.getContexts(graph);
    if (!contexts) return undefined;
    return contexts.find((context) => context.getName().get() === contextName);
  }

  /**
   * This method creates a new context and returns the info of the newly created context.
   * If the context already exists (same name), it just returns the info of that context instead of creating a new one.
   * @param {string} contextName
   * @return {*}  {Promise<SpinalNode<any>>}
   * @memberof AnalyticService
   */
  public async createContext(contextName: string, graph: SpinalGraph<any>): Promise<SpinalNode<any>> {
    const alreadyExists = await this.getContext(contextName, graph);
    if (alreadyExists) {
      console.error(`Context ${contextName} already exists`);
      return alreadyExists;
    }

    const contextNode = new SpinalContext(contextName, ANALYSIS_CONTEXT_NODE_TYPE);
    return graph.addContext(contextNode).then((context) => {
      attributeService.createOrUpdateAttrsAndCategories(context, "metadata",
        {
          version: VERSION
        }
      )
      return context;
    });
  }

  public async getContextOfAnalytic(analyticNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    if (analyticNode.getType().get() !== ANALYSIS_NODE_TYPE) {
      throw new Error('Node is not an analysis node');
    }
    const parents = await analyticNode.getParents(ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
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
  public async addAnalysisNode(
    analysisNodeName: string,
    analysisNodeDescription: string,
    contextNode: SpinalNode<any>,
    concurrency?: IConcurrencyConfig,
    status?: AnalysisStatus,
    errorPolicy?: ErrorPolicy,
    reports?: IReportSettings,
  ): Promise<SpinalNode<any>> {

    const analysisNodeInfo = {
      name: analysisNodeName,
      description: analysisNodeDescription,
      type: ANALYSIS_NODE_TYPE,
    };

    const analysisNodeId = SpinalGraphService.createNode(
      analysisNodeInfo
    );
    const analysisNode = SpinalGraphService.getRealNode(analysisNodeId);
    if (!analysisNode) throw new Error('Failed to create analytic node');

    await contextNode.addChildInContext(analysisNode, ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);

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
  public async addMandatorySubNodes(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<void> {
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
  public async resetAnalysisSubNodes(analysisNode: SpinalNode<any>): Promise<void> {
    // Detach the externally-anchored target node(s) first so they aren't removed.
    const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
    if (anchorNode && anchorNode.getRelationNames().includes(ANCHOR_NODE_TO_LINKED_NODE_RELATION)) {
      await anchorNode.removeRelation(ANCHOR_NODE_TO_LINKED_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE);
    }

    // Remove only the mandatory sub-node relations (containers carry their blocks
    // with them). We target these explicitly — NOT every relation — so the node's
    // own documentation attributes (concurrency, status) are left untouched.
    const mandatoryRelations = [
      ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION,
      ANALYSIS_NODE_TO_INPUT_NODE_RELATION,
      ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION,
      ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION,
      ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION,
      ANALYSIS_NODE_TO_ANCHOR_RELATION,
    ];
    const existing = analysisNode.getRelationNames();
    for (const relation of mandatoryRelations) {
      if (!existing.includes(relation)) continue;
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
  public normalizeConcurrency(concurrency?: IConcurrencyConfig): Required<IConcurrencyConfig> {
    const mode: ConcurrencyMode =
      concurrency?.mode === 'FULL' || concurrency?.mode === 'SEQUENTIAL' || concurrency?.mode === 'BOUNDED'
        ? concurrency.mode
        : DEFAULT_CONCURRENCY.mode;

    let limit = DEFAULT_CONCURRENCY_LIMIT;
    if (mode === 'BOUNDED' && typeof concurrency?.limit === 'number' && Number.isFinite(concurrency.limit)) {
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
  public async getConcurrencyConfig(analysisNode: SpinalNode<any>): Promise<Required<IConcurrencyConfig>> {
    const attrs = await attributeService.getAttributesByCategory(analysisNode, CONCURRENCY_CATEGORY);
    if (!attrs || attrs.length === 0) return { ...DEFAULT_CONCURRENCY };

    const modeAttr = attrs.find((a: any) => a.label?.get() === CONCURRENCY_ATTR_MODE);
    const limitAttr = attrs.find((a: any) => a.label?.get() === CONCURRENCY_ATTR_LIMIT);

    const rawMode = modeAttr?.value?.get();
    const rawLimit = limitAttr?.value?.get();

    return this.normalizeConcurrency({
      mode: rawMode as ConcurrencyMode,
      limit: typeof rawLimit === 'number' ? rawLimit : Number(rawLimit),
    });
  }

  /**
   * Writes the work-node concurrency config as documentation attributes on the
   * analysis node (creating the category/attributes on first write). Normalizes the
   * input first so stored values are always valid.
   */
  public async setConcurrencyConfig(analysisNode: SpinalNode<any>, concurrency?: IConcurrencyConfig): Promise<void> {
    const normalized = this.normalizeConcurrency(concurrency);
    await attributeService.createOrUpdateAttrsAndCategories(
      analysisNode,
      CONCURRENCY_CATEGORY,
      {
        [CONCURRENCY_ATTR_MODE]: normalized.mode,
        [CONCURRENCY_ATTR_LIMIT]: String(normalized.limit),
      }
    );
  }

  /**
   * Coerces an arbitrary value into a valid {@link AnalysisStatus}. Anything that
   * isn't exactly "Active" falls back to {@link DEFAULT_ANALYSIS_STATUS} (Inactive),
   * so a missing/typo'd/hand-edited value never accidentally activates an analysis.
   */
  public normalizeStatus(status?: unknown): AnalysisStatus {
    return typeof status === 'string' && status.trim().toLowerCase() === 'active'
      ? 'Active'
      : DEFAULT_ANALYSIS_STATUS;
  }

  /**
   * Reads the lifecycle status from the analysis node's documentation attributes.
   * Falls back to {@link DEFAULT_ANALYSIS_STATUS} (Inactive) when missing or invalid
   * — including analyses created before this feature existed, which are therefore
   * treated as parked until explicitly activated.
   */
  public async getStatus(analysisNode: SpinalNode<any>): Promise<AnalysisStatus> {
    const attrs = await attributeService.getAttributesByCategory(analysisNode, STATUS_CATEGORY);
    const statusAttr = attrs?.find((a: any) => a.label?.get() === STATUS_ATTR);
    return this.normalizeStatus(statusAttr?.value?.get());
  }

  /**
   * Convenience predicate: true when the analysis is Active (the organ should run it).
   */
  public async isAnalysisActive(analysisNode: SpinalNode<any>): Promise<boolean> {
    return (await this.getStatus(analysisNode)) === 'Active';
  }

  /**
   * Writes the lifecycle status as a documentation attribute on the analysis node
   * (creating the category/attribute on first write). Normalizes first so the stored
   * value is always a valid status.
   */
  public async setStatus(analysisNode: SpinalNode<any>, status?: AnalysisStatus): Promise<void> {
    await attributeService.createOrUpdateAttrsAndCategories(
      analysisNode,
      STATUS_CATEGORY,
      { [STATUS_ATTR]: this.normalizeStatus(status) }
    );
  }

  /**
   * Coerces an arbitrary value into a valid {@link ErrorPolicy}. Only an explicit "stop"
   * selects fail-fast; anything else (missing, typo'd, or "continue") falls back to
   * {@link DEFAULT_ERROR_POLICY} (continue) — so analyses default to fault-isolated.
   */
  public normalizeErrorPolicy(policy?: unknown): ErrorPolicy {
    return typeof policy === 'string' && policy.trim().toLowerCase() === 'stop'
      ? 'stop'
      : DEFAULT_ERROR_POLICY;
  }

  /**
   * Reads the error policy from the analysis node's documentation attributes. Falls back
   * to {@link DEFAULT_ERROR_POLICY} (continue) when missing or invalid — including analyses
   * created before this feature existed, which therefore become fault-isolated by default.
   */
  public async getErrorPolicy(analysisNode: SpinalNode<any>): Promise<ErrorPolicy> {
    const attrs = await attributeService.getAttributesByCategory(analysisNode, ERROR_POLICY_CATEGORY);
    const policyAttr = attrs?.find((a: any) => a.label?.get() === ERROR_POLICY_ATTR);
    return this.normalizeErrorPolicy(policyAttr?.value?.get());
  }

  /**
   * Writes the error policy as a documentation attribute on the analysis node (creating the
   * category/attribute on first write). Normalizes first so the stored value is always valid.
   */
  public async setErrorPolicy(analysisNode: SpinalNode<any>, policy?: ErrorPolicy): Promise<void> {
    await attributeService.createOrUpdateAttrsAndCategories(
      analysisNode,
      ERROR_POLICY_CATEGORY,
      { [ERROR_POLICY_ATTR]: this.normalizeErrorPolicy(policy) }
    );
  }

  /**
   * Coerces arbitrary report settings into valid ones: counts are whole numbers from 0 to
   * {@link MAX_REPORTS_KEPT}, anything missing or invalid falls back to
   * {@link DEFAULT_REPORT_SETTINGS}.
   */
  public normalizeReportSettings(settings?: unknown): Required<IReportSettings> {
    const raw = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
    const count = (value: unknown, fallback: number) => {
      const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
      return Number.isFinite(n) ? Math.min(MAX_REPORTS_KEPT, Math.max(0, Math.floor(n))) : fallback;
    };
    const flag = (value: unknown, fallback: boolean) => {
      if (typeof value === 'boolean') return value;
      if (value === 'true') return true;
      if (value === 'false') return false;
      return fallback;
    };
    return {
      keep: count(raw.keep, DEFAULT_REPORT_SETTINGS.keep),
      keepFailed: count(raw.keepFailed, DEFAULT_REPORT_SETTINGS.keepFailed),
      detailed: flag(raw.detailed, DEFAULT_REPORT_SETTINGS.detailed),
    };
  }

  /**
   * Reads which execution reports the analysis keeps, from its documentation attributes
   * (category {@link REPORTS_CATEGORY}). Defaults for analyses that have none.
   */
  public async getReportSettings(analysisNode: SpinalNode<any>): Promise<Required<IReportSettings>> {
    const attrs = await attributeService.getAttributesByCategory(analysisNode, REPORTS_CATEGORY);
    const value = (label: string) => attrs?.find((a: any) => a.label?.get() === label)?.value?.get();
    return this.normalizeReportSettings({
      keep: value(REPORTS_ATTR_KEEP),
      keepFailed: value(REPORTS_ATTR_KEEP_FAILED),
      detailed: value(REPORTS_ATTR_DETAILED),
    });
  }

  /** Writes which execution reports the analysis keeps, normalized first. */
  public async setReportSettings(analysisNode: SpinalNode<any>, settings?: IReportSettings): Promise<void> {
    const normalized = this.normalizeReportSettings(settings);
    await attributeService.createOrUpdateAttrsAndCategories(
      analysisNode,
      REPORTS_CATEGORY,
      {
        [REPORTS_ATTR_KEEP]: String(normalized.keep),
        [REPORTS_ATTR_KEEP_FAILED]: String(normalized.keepFailed),
        [REPORTS_ATTR_DETAILED]: String(normalized.detailed),
      }
    );
  }

  /**
   * Reads the last-update revision (ms timestamp) from the analysis node's info.
   * Returns 0 when never stamped (e.g. analyses created before this feature). The
   * organ uses this to detect when an analysis was updated and must be re-assessed.
   */
  public getLastUpdate(analysisNode: SpinalNode<any>): number {
    const v = analysisNode.info?.lastUpdate?.get();
    return typeof v === 'number' ? v : 0;
  }

  /**
   * Stamps the analysis node with a new last-update revision (defaults to now).
   * Stored in node.info (internal bookkeeping, not a panel attribute). Bumped on
   * every successful update so the organ can tell the structure changed.
   */
  public setLastUpdate(analysisNode: SpinalNode<any>, ts: number = Date.now()): void {
    if (!analysisNode.info.lastUpdate) {
      analysisNode.info.add_attr('lastUpdate', ts);
    } else {
      analysisNode.info.lastUpdate.set(ts);
    }
  }

  public async getAnalysisNodesByContextName(contextName: string, graph: SpinalGraph<any>): Promise<SpinalNode<any>[]> {
    const context = await this.getContext(contextName, graph);
    if (!context) throw new Error(`Context with name ${contextName} not found`);
    const analysisNodes = await context.getChildren(ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
    return analysisNodes;
  }

  public async getAnalysisNodesByContextNode(contextNode: SpinalContext<any>): Promise<SpinalNode<any>[]> {
    const analysisNodes = await contextNode.getChildren(ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
    return analysisNodes;
  }

  public async getAnalysisNodeByContextNode(contextNode: SpinalContext<any>, analysisNodeName: string): Promise<SpinalNode<any> | undefined> {
    const analysisNodes = await this.getAnalysisNodesByContextNode(contextNode);
    const analysisNode = analysisNodes.find(
      (node) => node.getName().get() === analysisNodeName
    );
    if (!analysisNode) return undefined;
    return analysisNode;
  }

  public async getAnalysisNode(
    contextName: string,
    analyticName: string,
    graph: SpinalGraph<any>
  ): Promise<SpinalNode<any> | undefined> {

    const analysisNodes = await this.getAnalysisNodesByContextName(contextName, graph);
    const analysisNode = analysisNodes.find(
      (node) => node.getName().get() === analyticName
    );
    if (!analysisNode) return undefined;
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
  public async getAnalyticDetails(
    analysisNode: SpinalNode<any>
  ): Promise<IAnalysisConfigJSON> {
    const blockManager = new WorkflowBlockManagerService();
    const context = await this.getContextOfAnalytic(analysisNode);

    // ── Anchor ──
    const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
    const anchorTargets = await anchorNode.getChildren(ANCHOR_NODE_TO_LINKED_NODE_RELATION);
    const anchorNodeId = anchorTargets.length > 0
      ? anchorTargets[0]._server_id!
      : undefined;

    // ── Workflows ──
    const resolverNode = await this.getAnalysisWorknodeResolverNode(analysisNode);
    const inputNode = await this.getAnalysisInputNode(analysisNode);
    const executionNode = await this.getAnalysisExecutionWorkflowNode(analysisNode);

    const resolverDAG = await blockManager.loadWorkflowDAG(resolverNode);
    const inputDAG = await blockManager.loadWorkflowDAG(inputNode);
    const executionDAG = await blockManager.loadWorkflowDAG(executionNode);

    // ── Build result ──
    const result: IAnalysisConfigJSON = {
      contextName: context.getName().get(),
      analysisName: analysisNode.getName().get(),
      // server_id is stable per-node across processes in modern BOS, so it's both the key
      // organ-analysis assignment matches on and what the rest of the api-server loads by.
      analysisId: analysisNode._server_id!,
      description: analysisNode.info.description?.get() ?? '',
    };

    if (anchorNodeId) result.anchorNodeId = String(anchorNodeId);

    if (resolverDAG.blocks.length > 0)
      result.worknodeResolver = this.dagToWorkflowConfig(resolverDAG.blocks, resolverDAG.outputBlockId);
    if (inputDAG.blocks.length > 0)
      result.inputWorkflow = this.dagToWorkflowConfig(inputDAG.blocks);
    if (executionDAG.blocks.length > 0)
      result.executionWorkflow = this.dagToWorkflowConfig(executionDAG.blocks);

    // ── Triggers ──
    const triggers = await this.getTriggerConfigs(analysisNode);
    if (triggers.length > 0) result.triggers = triggers;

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
  public async getTriggerConfigs(
    analysisNode: SpinalNode<any>
  ): Promise<ITriggerConfigJSON[]> {
    const triggerNode = await this.getAnalysisTriggerNode(analysisNode);
    const attrs = await attributeService.getAttributesByCategory(triggerNode, TRIGGER_CATEGORY);
    const configAttr = attrs.find((a: any) => a.label?.get() === TRIGGER_ATTR_CONFIGS);
    if (!configAttr) return [];

    const raw = configAttr.value?.get();
    if (typeof raw !== 'string') return [];

    let parsed: ITriggerConfigJSON[];
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];

    // Strip undefined/null fields so the emitted JSON stays clean.
    return parsed.map((t) => {
      const clean: ITriggerConfigJSON = { type: t.type };
      if (t.id != null) clean.id = t.id;
      if (t.intervalTimeMs != null) clean.intervalTimeMs = t.intervalTimeMs;
      if (t.cronExpression != null) clean.cronExpression = t.cronExpression;
      if (t.blockRef != null) clean.blockRef = t.blockRef;
      if (t.inputRegister != null) clean.inputRegister = t.inputRegister;
      if (t.threshold != null) clean.threshold = t.threshold;
      return clean;
    });
  }

  // #endregion ANALYSIS DETAILS

  // #region DAG → JSON CONVERSION

  /**
   * Converts an array of in-memory workflow blocks back to a JSON workflow config.
   * Blocks are topologically sorted so dependencies appear before dependents.
   * `outputBlockId`: the worknode resolver's explicit output, emitted as `outputRef`.
   */
  /** A loaded workflow as its JSON config: the blocks of a macro's body, with its output as `outputRef`. */
  public workflowToConfig(dag: IWorkflowDAG): IWorkflowConfigJSON {
    return this.dagToWorkflowConfig(dag.blocks, dag.outputBlockId);
  }

  private dagToWorkflowConfig(blocks: IWorkflowBlock[], outputBlockId?: string): IWorkflowConfigJSON {
    const sorted = this.topologicalSort(blocks);
    const idToRef = this.buildIdToRefMap(sorted);
    const config: IWorkflowConfigJSON = {
      blocks: sorted.map((b) => this.blockToConfig(b, idToRef)),
    };
    const outputRef = outputBlockId ? idToRef.get(outputBlockId) : undefined;
    if (outputRef) config.outputRef = outputRef;
    return config;
  }

  /**
   * Converts a sub-workflow (FOREACH / IF branch) back to its JSON config shape.
   * @param parentIdToRef - id→ref map of the parent workflow, used to resolve parent refs in IF branches
   */
  private subWorkflowToConfig(
    sub: ISubWorkflow,
    parentIdToRef: Map<string, string>
  ): { blocks: IBlockConfigJSON[]; outputRef: string } {
    const subIdToRef = this.buildIdToRefMap(sub.blocks);

    // Merge parent refs so IF sub-block inputs referencing parent blocks resolve correctly
    const mergedIdToRef = new Map<string, string>([...parentIdToRef, ...subIdToRef]);

    return {
      blocks: sub.blocks.map((b) => this.blockToConfig(b, mergedIdToRef, parentIdToRef)),
      outputRef: subIdToRef.get(sub.outputBlockId) ?? sub.outputBlockId,
    };
  }

  /**
   * Converts a single IWorkflowBlock to an IBlockConfigJSON.
   * For IF blocks, strips synthetic inputBlockIds that were only added for topological ordering.
   */
  private blockToConfig(
    block: IWorkflowBlock,
    idToRef: Map<string, string>,
    parentIdToRef?: Map<string, string>
  ): IBlockConfigJSON {
    const config: IBlockConfigJSON = {
      ref: idToRef.get(block.id) ?? block.name,
      algorithmName: block.algorithmName,
    };

    if (Object.keys(block.parameters).length > 0) {
      config.parameters = block.parameters;
    }

    // For a container (IF / FOREACH / FILTER), only include the "real" input (predicate /
    // iteration collection at slot 0). Extra inputBlockIds are synthetic ordering deps the
    // factory appends (applyContainerDeps) — emitting them as declared inputs would re-wire
    // (and double-wire → "Cannot add a child twice") those edges on re-import.
    if (block.macro) {
      this.macroCallToConfig(block, config, idToRef, parentIdToRef);
    } else if (block.algorithmName === 'IF' || isIterationBlock(block.algorithmName)) {
      const realCount = this.getRealInputCount(block);
      const realIds = block.inputBlockIds.slice(0, realCount);
      if (realIds.length > 0) {
        config.inputs = realIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef));
      }
    } else if (block.inputBlockIds.length > 0) {
      config.inputs = block.inputBlockIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef));
    }

    // Order-only dependencies (`after`) — emit refs, same id→ref mapping as inputs.
    if (block.orderBlockIds && block.orderBlockIds.length > 0) {
      config.after = [
        ...block.orderBlockIds.map((id) => this.idToInputRef(id, idToRef, parentIdToRef)),
        ...(config.after ?? []),
      ].filter((ref, index, all) => all.indexOf(ref) === index);
    }

    // Parameters given by other blocks — emit refs, same id→ref mapping as inputs. Those a MACRO
    // block gives to a parameter its macro no longer has were emitted by macroCallToConfig.
    const parameterBlockIds = Object.entries(block.parameterBlockIds ?? {})
      .filter(([name]) => !block.macro?.definition || block.macro.definition.parameters.some((parameter) => parameter.name === name));
    if (parameterBlockIds.length > 0) {
      config.parameterInputs = Object.fromEntries(
        parameterBlockIds.map(([name, id]) => [name, this.idToInputRef(id, idToRef, parentIdToRef)])
      );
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
   * A MACRO block's call, for its config: the macro by the name it has now, and its inputs by
   * name, in the macro's order. What the block gave to an input or a parameter the macro no longer
   * has is left out — nothing reads it — but the block still waits for the block that gave it
   * (`after`), so the order of the run does not change. A macro that could not be loaded: the call
   * as it was saved.
   */
  private macroCallToConfig(
    block: IWorkflowBlock,
    config: IBlockConfigJSON,
    idToRef: Map<string, string>,
    parentIdToRef?: Map<string, string>
  ): void {
    const call = block.macro!;
    const macro = call.definition;
    config.macro = call.name;
    const order = macro ? macro.inputs.map((input) => input.name) : undefined;
    const wired: [string, string][] = [];
    const waited: string[] = [];
    call.inputNames.forEach((name, slot) => {
      if (slot >= block.inputBlockIds.length) return;
      const ref = this.idToInputRef(block.inputBlockIds[slot], idToRef, parentIdToRef);
      if (order && !order.includes(name)) waited.push(ref);
      else wired.push([name, ref]);
    });
    if (order) wired.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    if (wired.length > 0) config.macroInputs = Object.fromEntries(wired);

    if (macro) {
      const declared = new Set(macro.parameters.map((parameter) => parameter.name));
      if (config.parameters) {
        const kept = Object.entries(config.parameters).filter(([name]) => declared.has(name));
        if (kept.length > 0) config.parameters = Object.fromEntries(kept);
        else delete config.parameters;
      }
      for (const [name, id] of Object.entries(block.parameterBlockIds ?? {})) {
        if (!declared.has(name)) waited.push(this.idToInputRef(id, idToRef, parentIdToRef));
      }
    }
    const after = waited.filter((ref, index) => ref !== '$node' && waited.indexOf(ref) === index && !wired.some(([, used]) => used === ref));
    if (after.length > 0) config.after = after;
  }

  /**
   * Converts an inputBlockId back to its ref string for JSON output.
   */
  private idToInputRef(
    id: string,
    idToRef: Map<string, string>,
    parentIdToRef?: Map<string, string>
  ): string {
    if (id === WORK_NODE_RESERVED_ID) return '$node';
    // Check for FOREACH item virtual IDs (__ITEM_<name>__)
    if (id.startsWith(FOREACH_ITEM_PREFIX) && id.endsWith(FOREACH_ITEM_SUFFIX)) {
      return id.slice(FOREACH_ITEM_PREFIX.length, -FOREACH_ITEM_SUFFIX.length);
    }
    return idToRef.get(id) ?? parentIdToRef?.get(id) ?? id;
  }

  /**
   * Builds a map of block ID → ref name from an array of blocks.
   * Uses block.name as the ref (which was set from the original ref during creation).
   * Disambiguates duplicate names by appending a suffix.
   */
  private buildIdToRefMap(blocks: IWorkflowBlock[]): Map<string, string> {
    const idToRef = new Map<string, string>();
    const usedRefs = new Set<string>();

    for (const block of blocks) {
      let ref = block.name;
      if (usedRefs.has(ref)) {
        let suffix = 2;
        while (usedRefs.has(`${block.name}_${suffix}`)) suffix++;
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
  private topologicalSort(blocks: IWorkflowBlock[]): IWorkflowBlock[] {
    const blockMap = new Map(blocks.map((b) => [b.id, b]));
    const visited = new Set<string>();
    const result: IWorkflowBlock[] = [];

    const visit = (block: IWorkflowBlock) => {
      if (visited.has(block.id)) return;
      visited.add(block.id);
      // Predecessors = data inputs + order-only deps, so dependents serialize after both.
      for (const depId of blockDependencyIds(block)) {
        const dep = blockMap.get(depId);
        if (dep) visit(dep);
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
  private getRealInputCount(block: IWorkflowBlock): number {
    return Math.min(1, block.inputBlockIds.length);
  }

  // #endregion DAG → JSON CONVERSION



  // #region ANCHOR


  public async linkNodeToAnchorNode(
    anchorNode: SpinalNode<any>,
    nodeToLink: SpinalNode<any>,
    contextNode: SpinalNode<any>
  ): Promise<void> {
    await anchorNode.addChildInContext(
      nodeToLink,
      ANALYSIS_NODE_TO_ANCHOR_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE,
      contextNode
    );
  }

  public async removeLinkToAnchorNode(
    anchorNode: SpinalNode<any>,
    anchoredNode: SpinalNode<any>
  ): Promise<void> {
    anchorNode.removeChild(
      anchoredNode,
      ANCHOR_NODE_TO_LINKED_NODE_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    );
  }


  // #endregion ANCHOR


  // #region NODE GLOBAL
  private async removeChild(
    parentNode: SpinalNode<any>,
    childNode: SpinalNode<any>,
    relation: string
  ): Promise<void> {
    try {
      await parentNode.removeChild(
        childNode,
        relation,
        SPINAL_RELATION_PTR_LST_TYPE
      );
    } catch (e) {
      try {
        await parentNode.removeChild(
          childNode,
          relation,
          SPINAL_RELATION_LST_PTR_TYPE
        );
      } catch (e) {
        console.log(e);
      }
    }
  }

  public async safeDeleteNode(
    node: SpinalNode<any>,
    shouldDeleteChildren = false
  ): Promise<void> {
    const relations = node.getRelationNames();
    for (const relation of relations) {
      const children = await node.getChildren(relation);
      for (const child of children) {
        await this.removeChild(node, child, relation);
        if (shouldDeleteChildren) await child.removeFromGraph();
      }
    }
    await node.removeFromGraph();
  }

  public async deleteAnalysisContext(contextNode: SpinalNode<any>): Promise<void> {
    const analysisNodes = await contextNode.getChildren(ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION);
    for (const analysisNode of analysisNodes) {
      await this.deleteAnalysisNode(analysisNode);
    }
    await contextNode.removeFromGraph();
  }

  public async deleteAnalysisNode(analysisNode: SpinalNode<any>): Promise<void> {
    const anchorNode = await this.getAnalysisAnchorNodeNode(analysisNode);
    const relations = anchorNode.getRelationNames();
    if (relations.includes(ANCHOR_NODE_TO_LINKED_NODE_RELATION)) {
      await anchorNode.removeRelation(ANCHOR_NODE_TO_LINKED_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE);
    }
    await analysisNode.removeFromGraph();
  }

  // #endregion NODE GLOBAL



  // #region ADD ANALYSIS SUBNODES
  public async addWorkflowNodeToAnalysisNode(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const workflowNodeId = SpinalGraphService.createNode({
      name: EXECUTION_WORKFLOW_NODE_NAME,
      type: EXECUTION_WORKFLOW_NODE_TYPE
    });
    const workflowNode = SpinalGraphService.getRealNode(workflowNodeId);
    if (!workflowNode) throw new Error('Failed to create workflow node');

    await analysisNode.addChildInContext(workflowNode, ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return workflowNode;
  }

  private async addInputNodeToAnalysisNode(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const inputNodeId = SpinalGraphService.createNode({
      name: INPUT_NODE_NAME,
      type: INPUT_NODE_TYPE
    });
    const inputNode = SpinalGraphService.getRealNode(inputNodeId);
    if (!inputNode) throw new Error('Failed to create inputs node');

    await analysisNode.addChildInContext(inputNode, ANALYSIS_NODE_TO_INPUT_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return inputNode;
  }


  private async addOutputNodeToAnalysisNode(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const outputNodeId = SpinalGraphService.createNode({
      name: OUTPUT_NODE_NAME,
      type: OUTPUT_NODE_TYPE
    });
    const outputNode = SpinalGraphService.getRealNode(outputNodeId);
    if (!outputNode) throw new Error('Failed to create output node');

    await analysisNode.addChildInContext(outputNode, ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return outputNode;
  }

  private async addTriggerNodeToAnalysisNode(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const triggerNodeId = SpinalGraphService.createNode({
      name: TRIGGER_NODE_NAME,
      type: TRIGGER_NODE_TYPE
    });
    const triggerNode = SpinalGraphService.getRealNode(triggerNodeId);
    if (!triggerNode) throw new Error('Failed to create trigger node');

    await analysisNode.addChildInContext(triggerNode, ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return triggerNode;
  }

  private async addWorknodeResolverNodeToAnalysisNode(analysisNode: SpinalNode<any>, contextNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const worknodeResolverNodeId = SpinalGraphService.createNode({
      name: WORKNODE_RESOLVER_NODE_NAME,
      type: WORKNODE_RESOLVER_NODE_TYPE
    });
    const worknodeResolverNode = SpinalGraphService.getRealNode(worknodeResolverNodeId);
    if (!worknodeResolverNode) throw new Error('Failed to create worknode resolver node');

    await analysisNode.addChildInContext(worknodeResolverNode, ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return worknodeResolverNode;
  }

  public async addAnchorNodeToAnalysisNode(
    analysisNode: SpinalNode<any>,
    contextNode: SpinalNode<any>
  ): Promise<SpinalNode<any>> {
    const anchorNodeId = SpinalGraphService.createNode({
      name: ANCHOR_NODE_NAME,
      type: ANCHOR_NODE_TYPE
    });
    const anchorNode = SpinalGraphService.getRealNode(anchorNodeId);
    if (!anchorNode) throw new Error('Failed to create anchor node');
    await analysisNode.addChildInContext(anchorNode, ANALYSIS_NODE_TO_ANCHOR_RELATION, SPINAL_RELATION_PTR_LST_TYPE, contextNode);
    return anchorNode;
  }
  // #endregion ADD ANALYSIS SUBNODES


  // #region GET ANALYSIS SUBNODES

  public async getAnalysisExecutionWorkflowNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const workflowNode = await analysisNode.getChild(
      ((child) => child.getName().get() === EXECUTION_WORKFLOW_NODE_NAME),
      ANALYSIS_NODE_TO_EXECUTION_WORKFLOW_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!workflowNode) throw new Error('Workflow node not found for analysis node ' + analysisNode.getName().get());
    return workflowNode;
  }

  public async getAnalysisInputNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const inputNode = await analysisNode.getChild(
      ((child) => child.getName().get() === INPUT_NODE_NAME),
      ANALYSIS_NODE_TO_INPUT_NODE_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!inputNode) throw new Error('Input node not found for analysis node ' + analysisNode.getName().get());
    return inputNode;
  }

  public async getAnalysisOutputNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const outputNode = await analysisNode.getChild(
      ((child) => child.getName().get() === OUTPUT_NODE_NAME),
      ANALYSIS_NODE_TO_OUTPUT_NODE_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!outputNode) throw new Error('Output node not found for analysis node ' + analysisNode.getName().get());
    return outputNode;
  }

  public async getAnalysisTriggerNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const triggerNode = await analysisNode.getChild(
      ((child) => child.getName().get() === TRIGGER_NODE_NAME),
      ANALYSIS_NODE_TO_TRIGGER_NODE_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!triggerNode) throw new Error('Trigger node not found for analysis node ' + analysisNode.getName().get());
    return triggerNode;
  }

  public async getAnalysisWorknodeResolverNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const worknodeResolverNode = await analysisNode.getChild(
      ((child) => child.getName().get() === WORKNODE_RESOLVER_NODE_NAME),
      ANALYSIS_NODE_TO_WORKNODE_RESOLVER_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!worknodeResolverNode) throw new Error('Worknode resolver node not found for analysis node ' + analysisNode.getName().get());
    return worknodeResolverNode;
  }

  public async getAnalysisAnchorNodeNode(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>> {
    const anchorNode = await analysisNode.getChild(
      ((child) => child.getName().get() === ANCHOR_NODE_NAME),
      ANALYSIS_NODE_TO_ANCHOR_RELATION,
      SPINAL_RELATION_PTR_LST_TYPE
    )
    if (!anchorNode) throw new Error('Anchor node not found for analysis node ' + analysisNode.getName().get());
    return anchorNode;
  }

  // #endregion GET ANALYSIS SUBNODES



  // #region PRIVATE


  // #endregion PRIVATE


  public async reverseChildrenOrder(node: SpinalNode<any>, relationName: string): Promise<void> {
    const myRelation = node.children.PtrLst[relationName].children;
    const ids = myRelation.info.ids;
    [ids[0], ids[1]] = [ids[1], ids[0]];
    const myPtr = await myRelation.ptr.load();
    [myPtr[0], myPtr[1]] = [myPtr[1], myPtr[0]];

    ids._signal_change();
    myPtr._signal_change();
  }

}
