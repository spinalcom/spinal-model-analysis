/* eslint-disable @typescript-eslint/no-explicit-any */
import {
    SpinalGraphService,
    SpinalNode,
    SPINAL_RELATION_PTR_LST_TYPE,
    SpinalGraph,
} from 'spinal-env-viewer-graph-service';

import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import {
    IAnalysisConfigJSON,
    IWorkflowConfigJSON,
    IBlockConfigJSON,
    ITriggerConfigJSON,
    IConcurrencyConfig,
    ConcurrencyMode,
} from '../interfaces/IAnalysisConfigJSON';
import { ANCHOR_NODE_TO_LINKED_NODE_RELATION } from '../constants/analysisAnchor';
import { MAX_REPORTS_KEPT } from '../constants/analysisNode';
import {
    ISubWorkflowSlot,
    ITERATION_SUB_WORKFLOW_SLOT,
    IF_THEN_SUB_WORKFLOW_SLOT,
    IF_ELSE_SUB_WORKFLOW_SLOT,
    isIterationBlock,
} from '../constants/analysisWorkflowBlock';
import { WORK_NODE_RESERVED_ID, foreachItemVirtualId } from './WorkflowExecutionService';
import { logMessage } from './utils';
import { ALGORITHM_REGISTRY } from '../algorithms/algorithms';
import { AlgorithmDefinition, AlgorithmRegistry, dryRunBehaviourOf } from '../algorithms/definitions/core';
import { COV_WORK_NODE_REF, allBlocks, upstreamRefs } from './covTarget';
import { compileRegex, checkRegexFlags } from '../algorithms/definitions/regex';
import { parseNodePath } from '../algorithms/definitions/nodePath';
import { areFlowTypesCompatible, flowTypeKey, isNodeFlowType } from './flowTypes';
import { IMacroConfigJSON, IMacroSignature } from '../interfaces/IMacroConfigJSON';
import {
    MACRO_INPUT_BLOCK_NAME,
    MACRO_PARAMETER_BLOCK_NAME,
    isMacroBlock,
    isMacroInterfaceBlock,
} from '../constants/analysisMacro';
import { MacroCatalog, loadMacroCatalog, writeUsedMacroIds } from './macroLibrary';
import { inDeclaredOrder, macroInputOf, macroParameterOf } from './macroInterface';
import {
    attributeService,
} from 'spinal-env-viewer-plugin-documentation-service';

/** A parameter left empty: absent, null, or blank text. */
const isBlankParameter = (value: unknown): boolean =>
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The types the module's blocks use (normalized), read once from its catalog: the types an input
 * check knows. Any other type — one a block added to a custom registry brings, a typo — is
 * unknown, and accepted.
 */
let KNOWN_FLOW_TYPES: Set<string> | undefined;
function knownFlowTypes(): Set<string> {
    if (!KNOWN_FLOW_TYPES) {
        KNOWN_FLOW_TYPES = new Set();
        for (const definition of ALGORITHM_REGISTRY.list()) {
            KNOWN_FLOW_TYPES.add(flowTypeKey(definition.outputType));
            for (const input of definition.inputs) for (const type of input.types) KNOWN_FLOW_TYPES.add(flowTypeKey(type));
        }
        KNOWN_FLOW_TYPES.delete('any');
    }
    return KNOWN_FLOW_TYPES;
}

/** The refs wired to a MACRO block's inputs (`macroInputs`), in the order they are written. */
function macroInputRefs(block: IBlockConfigJSON): unknown[] {
    const wired: unknown = block.macroInputs;
    return wired && typeof wired === 'object' && !Array.isArray(wired) ? Object.values(wired as Record<string, unknown>) : [];
}

/** Whether any block of these workflows — those inside FOREACH / FILTER / IF included — is a MACRO block. */
export function callsMacros(...workflows: (IWorkflowConfigJSON | { blocks?: IBlockConfigJSON[] } | undefined)[]): boolean {
    return workflows.some((workflow) => Array.isArray(workflow?.blocks) && allBlocks(workflow!.blocks!).some((block) => isMacroBlock(block?.algorithmName)));
}

/** The names of the macros the blocks call, those inside FOREACH / FILTER / IF included, each once. */
export function calledMacroNames(blocks: IBlockConfigJSON[] | undefined): string[] {
    if (!Array.isArray(blocks)) return [];
    const names = allBlocks(blocks)
        .filter((block) => isMacroBlock(block?.algorithmName) && typeof block.macro === 'string' && block.macro.trim() !== '')
        .map((block) => block.macro!.trim());
    return [...new Set(names)];
}

/**
 * The blocks as the build wires them: a MACRO block's `macroInputs` (by name) laid out as ordered
 * `inputs`, the names kept beside (setMacroCall) — so a MACRO block is wired like any other.
 */
function withOrderedMacroInputs(blocks: IBlockConfigJSON[]): IBlockConfigJSON[] {
    return blocks.map((block) => {
        const copy: IBlockConfigJSON = { ...block };
        if (isMacroBlock(block.algorithmName)) {
            const refs = macroInputRefs(block).filter((ref): ref is string => typeof ref === 'string');
            if (refs.length > 0) copy.inputs = refs;
            else delete copy.inputs;
        }
        for (const slot of ['subWorkflow', 'thenWorkflow', 'elseWorkflow'] as const) {
            const sub = block[slot];
            if (sub && Array.isArray(sub.blocks)) copy[slot] = { ...sub, blocks: withOrderedMacroInputs(sub.blocks) };
        }
        return copy;
    });
}

/**
 * What a config is checked in: the macros its MACRO blocks may call (absent: they are not checked
 * against a library — the save does), and, for the blocks of a macro, that macro.
 */
interface ValidationScope {
    macros?: MacroCatalog;
    /** Set when the blocks are a macro's: MACRO_INPUT and MACRO_PARAMETER are accepted at its top level. */
    macro?: { name: string };
    /** Inside a FOREACH / FILTER / IF. */
    nested?: boolean;
}

/** What validateConfig takes besides the config. */
export interface ValidateOptions {
    /** The macros of the BOS, by name: MACRO blocks are checked against them. */
    macros?: MacroCatalog;
}

/** What a block waits for, in a config: its inputs, its `after` and the blocks giving its parameters. */
function configDependencies(block: IBlockConfigJSON): string[] {
    const refs: unknown[] = [
        ...(Array.isArray(block.inputs) ? block.inputs : []),
        ...macroInputRefs(block),
        ...(Array.isArray(block.after) ? block.after : []),
        ...(block.parameterInputs && typeof block.parameterInputs === 'object' ? Object.values(block.parameterInputs) : []),
    ];
    return refs.filter((ref): ref is string => typeof ref === 'string');
}

/**
 * The refs the sub-workflows of a container read from outside them (blocks of an enclosing
 * scope): the build makes the container wait for them, like for an input.
 */
function containerOuterRefs(block: IBlockConfigJSON, itemRefs: Set<string>): string[] {
    const inner = isIterationBlock(block.algorithmName) && block.itemRef ? new Set([...itemRefs, block.itemRef]) : itemRefs;
    return [block.subWorkflow, block.thenWorkflow, block.elseWorkflow]
        .filter((sub) => sub && Array.isArray(sub.blocks))
        .flatMap((sub) => [...outerRefsOf(sub!.blocks, inner)]);
}

/** The refs a list of blocks (and the containers among them) reads that none of them is — '$node' and the item refs aside. */
function outerRefsOf(blocks: IBlockConfigJSON[], itemRefs: Set<string>): Set<string> {
    const local = new Set(blocks.map((block) => block.ref));
    const outer = new Set<string>();
    for (const block of blocks) {
        for (const ref of [...configDependencies(block), ...containerOuterRefs(block, itemRefs)]) {
            if (ref !== '$node' && !itemRefs.has(ref) && !local.has(ref)) outer.add(ref);
        }
    }
    return outer;
}

/** The refs of a workflow's blocks that no other block waits for — its last blocks. */
export function resolverLeaves(blocks: IBlockConfigJSON[]): string[] {
    const used = new Set<string>();
    for (const block of blocks) {
        for (const ref of [...configDependencies(block), ...containerOuterRefs(block, new Set())]) used.add(ref);
    }
    return blocks.map((block) => block.ref).filter((ref) => typeof ref === 'string' && !used.has(ref));
}

/** Edit distance between two names (case-insensitive), to suggest the one a typo meant. */
function editDistance(a: string, b: string): number {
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
function didYouMean(name: string, candidates: string[]): string {
    let best: string | undefined;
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

/**
 * Factory service for creating complete analysis configurations from a JSON descriptor.
 *
 * Takes an IAnalysisConfigJSON object and creates:
 * - The analysis context (if it doesn't exist)
 * - The analysis node with all mandatory sub-nodes
 * - Links the anchor to a target node
 * - Creates all workflow blocks (worknode resolver, input, execution) with proper DAG wiring
 *
 * Usage:
 * ```typescript
 * const factory = new AnalysisFactoryService(nodeManager, blockManager);
 * const analysisNode = await factory.createFromJSON(config);
 * ```
 */
export default class AnalysisFactoryService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly blockManager: WorkflowBlockManagerService;

    /** The blocks a config is validated against: their names, parameters and choices. */
    private readonly registry: AlgorithmRegistry;

    constructor(
        nodeManager: AnalyticNodeManagerService,
        blockManager: WorkflowBlockManagerService,
        registry: AlgorithmRegistry = ALGORITHM_REGISTRY
    ) {
        this.nodeManager = nodeManager;
        this.blockManager = blockManager;
        this.registry = registry;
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
    public validateConfig(config: IAnalysisConfigJSON, options: ValidateOptions = {}): string[] {
        const errors: string[] = [];
        const scope: ValidationScope = { macros: options.macros };

        if (!config.contextName || typeof config.contextName !== 'string') {
            errors.push('Missing or invalid "contextName"');
        }
        if (!config.analysisName || typeof config.analysisName !== 'string') {
            errors.push('Missing or invalid "analysisName"');
        }

        if (config.worknodeResolver) {
            errors.push(...this.validateWorkflow(config.worknodeResolver, 'worknodeResolver', new Set(), scope));
            errors.push(...this.validateResolverOutput(config.worknodeResolver));
        }
        // Since 3.11.0 an analysis has one workflow after the resolver: the input workflow's blocks
        // belong in the execution workflow. One saved before still runs (the migration check moves them).
        if (Array.isArray(config.inputWorkflow?.blocks) && config.inputWorkflow!.blocks.length > 0) {
            errors.push(
                'inputWorkflow: no longer accepted (3.11.0): its blocks belong at the start of the executionWorkflow, ' +
                'linked straight to the blocks that read their registers — the migration check moves them'
            );
        }
        for (const name of ['executionWorkflow'] as const) {
            const workflow = config[name];
            if (!workflow) continue;
            errors.push(...this.validateWorkflow(workflow, name, new Set(), scope));
            if (workflow.outputRef !== undefined) {
                errors.push(`${name}: "outputRef" only applies to the worknodeResolver, whose output is the list of work nodes`);
            }
        }
        if (config.triggers) {
            errors.push(...this.validateTriggers(config.triggers, config, scope));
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
    private validateConcurrency(concurrency: IConcurrencyConfig): string[] {
        const errors: string[] = [];
        const validModes: ConcurrencyMode[] = ['BOUNDED', 'FULL', 'SEQUENTIAL'];

        if (!concurrency || typeof concurrency !== 'object') {
            errors.push('concurrency: must be an object with a "mode" field');
            return errors;
        }
        if (!validModes.includes(concurrency.mode)) {
            errors.push(`concurrency.mode: must be one of ${validModes.join(', ')}`);
        }
        if (concurrency.limit !== undefined) {
            if (
                typeof concurrency.limit !== 'number' ||
                !Number.isFinite(concurrency.limit) ||
                concurrency.limit < 1 ||
                !Number.isInteger(concurrency.limit)
            ) {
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
    public async createFromJSON(
        config: IAnalysisConfigJSON,
        graph: SpinalGraph<any>,
        options: { macros?: MacroCatalog } = {}
    ): Promise<SpinalNode<any>> {
        // The macros its MACRO blocks call: those of the graph it is created in, unless others are
        // given (a simulation builds in a private graph and calls the building's macros).
        const macros = options.macros ?? (await this.macrosFor(config, graph));
        // Validate before touching the database
        const errors = this.validateConfig(config, { macros });
        if (errors.length > 0) {
            throw new Error(
                `[AnalysisFactory] Invalid config for "${config.analysisName ?? '(unnamed)'}": \n` +
                errors.map((e) => `  - ${e}`).join('\n')
            );
        }

        logMessage(`[AnalysisFactory] Creating analysis: ${config.analysisName}`);

        // ── 1. Create or get context ──
        const contextExisted =
            (await this.nodeManager.getContext(config.contextName, graph)) !== undefined;
        const contextNode = await this.nodeManager.createContext(
            config.contextName,
            graph
        );
        logMessage(`[AnalysisFactory] Context: ${config.contextName}`);

        // ── 2. Create analysis node (creates all mandatory sub-nodes) ──
        const analysisNode = await this.nodeManager.addAnalysisNode(
            config.analysisName,
            config.description ?? '',
            contextNode,
            config.concurrency,
            config.status,
            config.errorPolicy,
            config.reports
        );
        logMessage(`[AnalysisFactory] Analysis node created: ${config.analysisName}`);

        // ── 3. Link anchor, build workflows, store triggers ──
        // validateConfig can't catch everything the build rejects (e.g. an anchor node that
        // isn't loaded), so undo the partial analysis instead of leaving it in the graph.
        try {
            await this.populateAnalysis(analysisNode, contextNode, config, macros);
        } catch (error) {
            await this.rollbackCreate(analysisNode, contextExisted ? undefined : contextNode);
            throw error;
        }

        logMessage(`[AnalysisFactory] Analysis "${config.analysisName}" fully created`);
        return analysisNode;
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
    public async updateFromJSON(
        analysisNode: SpinalNode<any>,
        config: IAnalysisConfigJSON
    ): Promise<SpinalNode<any>> {
        const contextNode = await this.nodeManager.getContextOfAnalytic(analysisNode);
        const macros = await this.macrosFor(config, contextNode);
        const errors = this.validateConfig(config, { macros });
        if (errors.length > 0) {
            throw new Error(
                `[AnalysisFactory] Invalid config for "${config.analysisName ?? '(unnamed)'}": \n` +
                errors.map((e) => `  - ${e}`).join('\n')
            );
        }

        logMessage(`[AnalysisFactory] Updating analysis: ${analysisNode.getName().get()}`);

        // The rebuild wipes the sub-structure before recreating it, so a failing build would
        // leave a working analysis half-deleted. Snapshot it first so it can be put back.
        let previous: IAnalysisConfigJSON | undefined;
        try {
            previous = await this.snapshotAnalysis(analysisNode);
        } catch (snapshotError) {
            // A broken stored definition must still be fixable by a PUT — go ahead, just
            // without the ability to restore it.
            console.error(
                `[AnalysisFactory] Could not snapshot "${analysisNode.getName().get()}" before updating; ` +
                'a failed update will not be rolled back.',
                snapshotError
            );
        }

        try {
            // ── 1. Update scalar properties on the analysis node itself ──
            await this.applyScalarConfig(analysisNode, config);

            // ── 2. Wipe the whole sub-structure (keeping the analysis node) ──
            await this.nodeManager.resetAnalysisSubNodes(analysisNode);

            // ── 3. Recreate mandatory sub-nodes, then anchor / workflows / triggers ──
            await this.nodeManager.addMandatorySubNodes(analysisNode, contextNode);
            await this.populateAnalysis(analysisNode, contextNode, config, macros);
        } catch (error) {
            if (previous) await this.restoreSnapshot(analysisNode, contextNode, previous);
            throw error;
        }

        // ── 4. Bump the revision so the organ re-assesses this analysis ──
        this.nodeManager.setLastUpdate(analysisNode);

        logMessage(`[AnalysisFactory] Analysis "${config.analysisName}" fully updated`);
        return analysisNode;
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
    public async patchAnalysis(
        analysisNode: SpinalNode<any>,
        patch: Partial<Pick<IAnalysisConfigJSON, 'analysisName' | 'description' | 'concurrency' | 'status' | 'errorPolicy' | 'reports'>>
    ): Promise<SpinalNode<any>> {
        // ── Validate only the provided fields ──
        const errors: string[] = [];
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
            throw new Error(
                `[AnalysisFactory] Invalid patch for "${analysisNode.getName().get()}": \n` +
                errors.map((e) => `  - ${e}`).join('\n')
            );
        }

        // ── Apply only the provided fields ──
        if (patch.analysisName !== undefined) {
            analysisNode.info.name.set(patch.analysisName);
        }
        if (patch.description !== undefined) {
            if (analysisNode.info.description) {
                analysisNode.info.description.set(patch.description);
            } else {
                analysisNode.info.add_attr('description', patch.description);
            }
        }
        if (patch.concurrency !== undefined) {
            await this.nodeManager.setConcurrencyConfig(analysisNode, patch.concurrency);
        }
        if (patch.status !== undefined) {
            await this.nodeManager.setStatus(analysisNode, patch.status);
        }
        if (patch.errorPolicy !== undefined) {
            await this.nodeManager.setErrorPolicy(analysisNode, patch.errorPolicy);
        }
        if (patch.reports !== undefined) {
            // The fields not given keep their value.
            const current = await this.nodeManager.getReportSettings(analysisNode);
            await this.nodeManager.setReportSettings(analysisNode, { ...current, ...patch.reports });
        }

        logMessage(`[AnalysisFactory] Analysis "${analysisNode.getName().get()}" patched`);
        return analysisNode;
    }

    /** Sets name / description / concurrency / status / errorPolicy / reports on the analysis node. */
    private async applyScalarConfig(
        analysisNode: SpinalNode<any>,
        config: IAnalysisConfigJSON
    ): Promise<void> {
        analysisNode.info.name.set(config.analysisName);
        if (analysisNode.info.description) {
            analysisNode.info.description.set(config.description ?? '');
        } else {
            analysisNode.info.add_attr('description', config.description ?? '');
        }
        await this.nodeManager.setConcurrencyConfig(analysisNode, config.concurrency);
        await this.nodeManager.setStatus(analysisNode, config.status);
        await this.nodeManager.setErrorPolicy(analysisNode, config.errorPolicy);
        await this.nodeManager.setReportSettings(analysisNode, config.reports);
    }

    /** Errors of a `reports` setting (IAnalysisConfigJSON.reports); [] when valid. */
    private validateReportSettings(reports: unknown): string[] {
        if (!reports || typeof reports !== 'object' || Array.isArray(reports)) {
            return ['reports: must be an object { keep?, keepFailed?, detailed? }'];
        }
        const errors: string[] = [];
        const settings = reports as Record<string, unknown>;
        for (const key of ['keep', 'keepFailed'] as const) {
            const value = settings[key];
            if (value === undefined) continue;
            if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_REPORTS_KEPT) {
                errors.push(`reports.${key}: must be a whole number from 0 to ${MAX_REPORTS_KEPT}`);
            }
        }
        if (settings.detailed !== undefined && typeof settings.detailed !== 'boolean') {
            errors.push('reports.detailed: must be true or false');
        }
        const unknown = Object.keys(settings).filter((key) => !['keep', 'keepFailed', 'detailed'].includes(key));
        if (unknown.length) errors.push(`reports: unknown field(s) ${unknown.map((key) => `"${key}"`).join(', ')}`);
        return errors;
    }

    /**
     * Best-effort undo of a create whose build failed: removes the partial analysis (its
     * anchor target is detached first, so the linked building node survives), plus the
     * context when this create made it and it is left empty. Cleanup failures are logged,
     * not thrown — the build error is the one the caller needs to see.
     */
    private async rollbackCreate(
        analysisNode: SpinalNode<any>,
        createdContext?: SpinalNode<any>
    ): Promise<void> {
        try {
            await this.nodeManager.deleteAnalysisNode(analysisNode);
        } catch (cleanupError) {
            console.error('[AnalysisFactory] Rollback: could not remove the partially created analysis', cleanupError);
            return;
        }
        if (!createdContext) return;
        try {
            const remaining = await this.nodeManager.getAnalysisNodesByContextNode(createdContext as any);
            if (remaining.length === 0) await createdContext.removeFromGraph();
        } catch (cleanupError) {
            console.error('[AnalysisFactory] Rollback: could not remove the empty context', cleanupError);
        }
    }

    /**
     * Captures an analysis as a config populateAnalysis can rebuild. getAnalyticDetails
     * exposes the anchor by server_id, but linkAnchorTarget resolves node ids through
     * SpinalGraphService — so the anchor is re-read here as a registered node id.
     */
    private async snapshotAnalysis(analysisNode: SpinalNode<any>): Promise<IAnalysisConfigJSON> {
        const snapshot = await this.nodeManager.getAnalyticDetails(analysisNode);
        const anchorNode = await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
        const targets = await anchorNode.getChildren(ANCHOR_NODE_TO_LINKED_NODE_RELATION);
        if (targets.length > 0) {
            SpinalGraphService._addNode(targets[0]);
            snapshot.anchorNodeId = targets[0].getId().get();
        } else {
            delete snapshot.anchorNodeId;
        }
        return snapshot;
    }

    /**
     * Rebuilds an analysis from a snapshot after a failed update. Best-effort: a failure here
     * is logged loudly (the analysis may be incomplete) but never masks the update error.
     */
    private async restoreSnapshot(
        analysisNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        snapshot: IAnalysisConfigJSON
    ): Promise<void> {
        try {
            await this.applyScalarConfig(analysisNode, snapshot);
            await this.nodeManager.resetAnalysisSubNodes(analysisNode);
            await this.nodeManager.addMandatorySubNodes(analysisNode, contextNode);
            await this.populateAnalysis(analysisNode, contextNode, snapshot, await this.macrosFor(snapshot, contextNode));
            logMessage(`[AnalysisFactory] Update failed — restored the previous definition of "${snapshot.analysisName}"`);
        } catch (restoreError) {
            console.error(
                `[AnalysisFactory] Update failed AND restoring the previous definition of "${snapshot.analysisName}" ` +
                'failed — the analysis may be incomplete.',
                restoreError
            );
        }
    }

    /**
     * Links the anchor target, builds the three workflow DAGs, and stores the
     * trigger configs from a config object onto an analysis node whose mandatory
     * sub-nodes already exist. Shared by createFromJSON and updateFromJSON.
     */
    private async populateAnalysis(
        analysisNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        config: IAnalysisConfigJSON,
        macros?: MacroCatalog
    ): Promise<void> {
        // ── Link anchor to target node ──
        if (config.anchorNodeId) {
            await this.linkAnchorTarget(analysisNode, config.anchorNodeId, contextNode);
            logMessage(`[AnalysisFactory] Anchor linked to node: ${config.anchorNodeId}`);
        }

        // ── Build workflow DAGs ──
        if (config.worknodeResolver && config.worknodeResolver.blocks.length > 0) {
            const resolverNode =
                await this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);
            const refToNode = await this.buildWorkflow(resolverNode, contextNode, config.worknodeResolver, macros);
            // The block whose output is the list of work nodes, when the config names it.
            const outputRef = config.worknodeResolver.outputRef;
            if (outputRef) {
                const outputNode = refToNode.get(outputRef);
                if (!outputNode) {
                    throw new Error(`[AnalysisFactory] worknodeResolver outputRef "${outputRef}" does not match any block ref`);
                }
                this.blockManager.setWorkflowOutputBlockId(resolverNode, outputNode.getId().get());
            }
            logMessage(`[AnalysisFactory] Worknode resolver workflow created (${config.worknodeResolver.blocks.length} blocks)`);
        }

        if (config.inputWorkflow && config.inputWorkflow.blocks.length > 0) {
            const inputNode =
                await this.nodeManager.getAnalysisInputNode(analysisNode);
            await this.buildWorkflow(inputNode, contextNode, config.inputWorkflow, macros);
            logMessage(`[AnalysisFactory] Input workflow created (${config.inputWorkflow.blocks.length} blocks)`);
        }

        if (config.executionWorkflow && config.executionWorkflow.blocks.length > 0) {
            const executionNode =
                await this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode);
            await this.buildWorkflow(executionNode, contextNode, config.executionWorkflow, macros);
            logMessage(`[AnalysisFactory] Execution workflow created (${config.executionWorkflow.blocks.length} blocks)`);
        }

        // ── Store trigger configurations ──
        if (config.triggers && config.triggers.length > 0) {
            await this.storeTriggerConfig(analysisNode, config.triggers);
            logMessage(`[AnalysisFactory] Trigger config stored (${config.triggers.length} trigger(s))`);
        }

        // ── The macros its blocks call, kept on the node: who calls a macro is read from there ──
        const called = [config.worknodeResolver, config.inputWorkflow, config.executionWorkflow]
            .flatMap((workflow) => calledMacroNames(workflow?.blocks))
            .map((name) => macros?.get(name)?.id)
            .filter((id): id is string => typeof id === 'string');
        writeUsedMacroIds(analysisNode, called);
    }

    /**
     * The macros a config's MACRO blocks may call — those of the graph (or of the graph a node
     * hangs from). Undefined when the config calls none: nothing is read.
     */
    private async macrosFor(
        config: IAnalysisConfigJSON,
        from: SpinalGraph<any> | SpinalNode<any>
    ): Promise<MacroCatalog | undefined> {
        if (!callsMacros(config?.worknodeResolver, config?.inputWorkflow, config?.executionWorkflow)) return undefined;
        return loadMacroCatalog(from);
    }

    /**
     * validateConfig, with the MACRO blocks checked against the macros of the graph (or of the
     * graph a node hangs from): what createFromJSON and updateFromJSON refuse.
     */
    public async validateConfigIn(config: IAnalysisConfigJSON, from: SpinalGraph<any> | SpinalNode<any>): Promise<string[]> {
        return this.validateConfig(config, { macros: await this.macrosFor(config, from) });
    }

    // ─────────────────────────────────────────────────────
    //  ANCHOR LINKING
    // ─────────────────────────────────────────────────────

    /**
     * Links the analysis anchor node to the target node in the database.
     */
    private async linkAnchorTarget(
        analysisNode: SpinalNode<any>,
        targetNodeId: string,
        contextNode: SpinalNode<any>
    ): Promise<void> {
        const anchorNode =
            await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);

        // Try to find the target node by ID
        const targetNode = SpinalGraphService.getRealNode(targetNodeId);

        if (!targetNode) {
            throw new Error(
                `[AnalysisFactory] Target node "${targetNodeId}" not found in graph. ` +
                'Make sure the node is loaded in SpinalGraphService before creating the analysis.'
            );
        }

        await anchorNode.addChildInContext(
            targetNode,
            ANCHOR_NODE_TO_LINKED_NODE_RELATION,
            SPINAL_RELATION_PTR_LST_TYPE,
            contextNode
        );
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
    private async buildWorkflow(
        workflowNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        givenConfig: IWorkflowConfigJSON,
        macros?: MacroCatalog
    ): Promise<Map<string, SpinalNode<any>>> {
        // A MACRO block's inputs, written by name, laid out as ordered inputs: wired like the others.
        const workflowConfig: IWorkflowConfigJSON = { ...givenConfig, blocks: withOrderedMacroInputs(givenConfig.blocks) };
        // Map of ref → created SpinalNode
        const refToNode = new Map<string, SpinalNode<any>>();

        // Determine which blocks are "root" (no real block inputs)
        // A block is root if it has no inputs, or all its inputs are '$node'
        const isRootBlock = (blockDef: IBlockConfigJSON): boolean => {
            if (!blockDef.inputs || blockDef.inputs.length === 0) return true;
            return blockDef.inputs.every((ref) => ref === '$node');
        };

        // ── Phase 1: Create block nodes ──
        // Root blocks → children of workflow node
        // Dependent blocks → orphans (will be parented in Phase 2)
        for (const blockDef of workflowConfig.blocks) {
            let blockNode: SpinalNode<any>;

            if (isRootBlock(blockDef)) {
                blockNode = await this.blockManager.createBlock(
                    workflowNode,
                    contextNode,
                    blockDef.algorithmName,
                    blockDef.parameters ?? {},
                    {
                        name: blockDef.name ?? blockDef.ref,
                        registerAs: blockDef.registerAs,
                    }
                );
            } else {
                blockNode = this.blockManager.createOrphanBlock(
                    blockDef.algorithmName,
                    blockDef.parameters ?? {},
                    {
                        name: blockDef.name ?? blockDef.ref,
                        registerAs: blockDef.registerAs,
                    }
                );
            }

            this.applyMacroCall(blockNode, blockDef, macros);
            refToNode.set(blockDef.ref, blockNode);
        }

        // ── Phase 1b: Build FOREACH / IF sub-workflows ──
        // Deferred until every top-level node exists, so a sub-block may reference a parent
        // block declared later in the array — the workflow is a DAG, declaration order must
        // not matter (building inline in Phase 1 only saw blocks defined before the FOREACH/IF).
        // Each build returns the outer refs its subtree reads; at this level they must all be
        // top-level blocks, and each becomes an ordering dep of its container (applied after
        // Phase 2, so the container's real inputs keep their slots).
        const containerDeps = new Map<string, Set<string>>();
        const unresolvedRefs = new Set<string>();
        await this.buildNestedContainers(
            workflowConfig.blocks,
            refToNode,
            refToNode,
            contextNode,
            new Set(),
            containerDeps,
            unresolvedRefs,
            macros
        );

        // Unreachable in practice (sub-blocks only report refs they resolved in an enclosing
        // scope, and here that scope is this workflow) — kept as a guard against drift.
        if (unresolvedRefs.size > 0) {
            throw new Error(
                `[AnalysisFactory] Sub-workflow blocks reference ${[...unresolvedRefs].map((r) => `"${r}"`).join(', ')} ` +
                'which do not exist in any enclosing workflow. Check your workflow block refs.'
            );
        }

        // ── Phase 2: Wire dependencies ──
        for (const blockDef of workflowConfig.blocks) {
            if (!blockDef.inputs || blockDef.inputs.length === 0) continue;

            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode) continue;

            // Resolve '$node' refs to WORK_NODE_RESERVED_ID in inputBlockIds
            // but skip graph edges for '$node' (it's virtual)
            const resolvedInputBlockIds: string[] = [];

            for (let slot = 0; slot < blockDef.inputs.length; slot++) {
                const sourceRef = blockDef.inputs[slot];

                if (sourceRef === '$node') {
                    // Virtual reference — just record the reserved ID, no graph edge
                    resolvedInputBlockIds.push(WORK_NODE_RESERVED_ID);
                    continue;
                }

                const sourceNode = refToNode.get(sourceRef);
                if (!sourceNode) {
                    throw new Error(
                        `[AnalysisFactory] Block "${blockDef.ref}" references input "${sourceRef}" ` +
                        'which does not exist. Check your workflow block refs.'
                    );
                }

                await this.blockManager.addDependency(
                    sourceNode,
                    dependentNode,
                    contextNode,
                    slot
                );
            }

            // If there were '$node' refs, merge them into the inputBlockIds
            if (resolvedInputBlockIds.some((id) => id === WORK_NODE_RESERVED_ID)) {
                const currentIds = JSON.parse(
                    dependentNode.info.inputBlockIds?.get() ?? '[]'
                ) as string[];

                // Build final ordered list: for each slot, use the '$node' ID or the
                // already-wired ID. addDependency() inserts each real input at its real
                // slot index (padding earlier slots with ''), so currentIds is already
                // slot-aligned — read it by the actual slot, not a compacted counter.
                const finalIds: string[] = [];
                for (let slot = 0; slot < blockDef.inputs!.length; slot++) {
                    if (blockDef.inputs![slot] === '$node') {
                        finalIds.push(WORK_NODE_RESERVED_ID);
                    } else {
                        finalIds.push(currentIds[slot] ?? '');
                    }
                }

                dependentNode.info.inputBlockIds.set(JSON.stringify(finalIds));
            }
        }

        // ── Phase 2b: Order FOREACH / IF containers after the blocks their sub-workflows read ──
        await this.applyContainerDeps(containerDeps, refToNode, contextNode);

        // ── Phase 3: Wire order-only dependencies (`after`) and the blocks giving parameters ──
        this.wireAfter(workflowConfig.blocks, 'workflow', refToNode);
        this.wireParameterInputs(workflowConfig.blocks, 'workflow', refToNode);
        return refToNode;
    }

    /**
     * Resolves the order-only dependencies (`after`) of each block to block IDs and
     * stores them. Order-only deps gate execution but pass no data, so — unlike inputs —
     * they add no graph edge and no input slot; they only widen the topological sort.
     */
    private wireAfter(
        blocks: IBlockConfigJSON[],
        scope: string,
        refToNode: Map<string, SpinalNode<any>>,
        parentRefToNode?: Map<string, SpinalNode<any>>,
        knownItemRefs?: Set<string>
    ): void {
        for (const blockDef of blocks) {
            if (!blockDef.after || blockDef.after.length === 0) continue;
            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode) continue;

            const orderIds = blockDef.after.map((ref) =>
                this.resolveOrderRef(ref, blockDef.ref, scope, refToNode, parentRefToNode, knownItemRefs)
            );
            this.blockManager.setOrderBlockIds(dependentNode, orderIds);
        }
    }

    /**
     * Resolves the blocks that give each block's parameters (`parameterInputs`) to block IDs and
     * stores them. Like `after`, they add no graph edge and no input slot: the block runs after
     * them and reads their outputs as parameter values.
     */
    private wireParameterInputs(
        blocks: IBlockConfigJSON[],
        scope: string,
        refToNode: Map<string, SpinalNode<any>>,
        parentRefToNode?: Map<string, SpinalNode<any>>,
        knownItemRefs?: Set<string>
    ): void {
        for (const blockDef of blocks) {
            const entries = Object.entries(blockDef.parameterInputs ?? {});
            if (entries.length === 0) continue;
            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode) continue;

            const ids: Record<string, string> = {};
            for (const [parameter, ref] of entries) {
                ids[parameter] = this.resolveOrderRef(
                    ref, blockDef.ref, scope, refToNode, parentRefToNode, knownItemRefs, `parameterInputs.${parameter}`
                );
            }
            this.blockManager.setParameterBlockIds(dependentNode, ids);
        }
    }

    /**
     * Resolves a single `after` ref to a block ID (or virtual ID for $node / itemRefs).
     * Virtual / parent IDs are always available before the block runs, so when they
     * fall outside the current DAG the topological sort simply skips them (a no-op).
     */
    private resolveOrderRef(
        ref: string,
        ownRef: string,
        scope: string,
        refToNode: Map<string, SpinalNode<any>>,
        parentRefToNode?: Map<string, SpinalNode<any>>,
        knownItemRefs?: Set<string>,
        field = 'after'
    ): string {
        if (ref === '$node') return WORK_NODE_RESERVED_ID;

        const itemVirtual = this.resolveItemRef(ref, undefined, knownItemRefs);
        if (itemVirtual) return itemVirtual;

        const local = refToNode.get(ref);
        if (local) return local.getId().get();

        if (parentRefToNode) {
            const parent = parentRefToNode.get(ref);
            if (parent) return parent.getId().get();
        }

        throw new Error(
            `[AnalysisFactory] ${scope} block "${ownRef}" has a "${field}" ref "${ref}" that does not ` +
            'resolve to a known block, itemRef, or "$node".'
        );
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
    private async buildNestedContainers(
        blocks: IBlockConfigJSON[],
        refToNode: Map<string, SpinalNode<any>>,
        scopeRefToNode: Map<string, SpinalNode<any>>,
        contextNode: SpinalNode<any>,
        knownItemRefs: Set<string>,
        containerDeps: Map<string, Set<string>>,
        passUp: Set<string>,
        macros?: MacroCatalog
    ): Promise<void> {
        for (const blockDef of blocks) {
            const blockNode = refToNode.get(blockDef.ref);
            if (!blockNode) continue;

            if (isIterationBlock(blockDef.algorithmName) && blockDef.subWorkflow) {
                if (!blockDef.itemRef) {
                    throw new Error(
                        `[AnalysisFactory] ${blockDef.algorithmName} block "${blockDef.ref}" is missing itemRef. ` +
                        `Each ${blockDef.algorithmName} must declare a named ref for its iteration element.`
                    );
                }
                // Store itemRef + (optional) iteration concurrency on the node
                this.blockManager.updateBlock(blockNode, {
                    foreachItemRef: blockDef.itemRef,
                    foreachConcurrency: blockDef.concurrency
                        ? JSON.stringify(blockDef.concurrency)
                        : undefined,
                });
                const nestedRefs = await this.buildSubWorkflow(
                    blockNode,
                    contextNode,
                    blockDef.subWorkflow,
                    ITERATION_SUB_WORKFLOW_SLOT,
                    blockDef.algorithmName,
                    scopeRefToNode,
                    new Set([...knownItemRefs, blockDef.itemRef]),
                    macros
                );
                this.routeExternalRefs(blockDef, nestedRefs, refToNode, containerDeps, passUp);
            }

            if (blockDef.algorithmName === 'IF') {
                const branches: Array<[ISubWorkflowSlot, string, IBlockConfigJSON['thenWorkflow']]> = [
                    [IF_THEN_SUB_WORKFLOW_SLOT, 'IF then', blockDef.thenWorkflow],
                    [IF_ELSE_SUB_WORKFLOW_SLOT, 'IF else', blockDef.elseWorkflow],
                ];
                for (const [slot, label, branchConfig] of branches) {
                    if (!branchConfig) continue;
                    const nestedRefs = await this.buildSubWorkflow(
                        blockNode,
                        contextNode,
                        branchConfig,
                        slot,
                        label,
                        scopeRefToNode,
                        knownItemRefs,
                        macros
                    );
                    this.routeExternalRefs(blockDef, nestedRefs, refToNode, containerDeps, passUp);
                }
            }
        }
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
    private async buildSubWorkflow(
        containerNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        subWorkflowConfig: { blocks: IBlockConfigJSON[]; outputRef: string },
        slot: ISubWorkflowSlot,
        label: string,
        ancestorRefToNode: Map<string, SpinalNode<any>>,
        knownItemRefs: Set<string>,
        macros?: MacroCatalog
    ): Promise<Set<string>> {
        const refToNode = new Map<string, SpinalNode<any>>();
        const externalRefs = new Set<string>();
        const containerDeps = new Map<string, Set<string>>();

        // Phase 1: Create sub-blocks
        for (const blockDef of subWorkflowConfig.blocks) {
            const subBlockNode = await this.blockManager.createSubBlock(
                containerNode,
                contextNode,
                slot,
                blockDef.algorithmName,
                blockDef.parameters ?? {},
                {
                    name: blockDef.name ?? blockDef.ref,
                    registerAs: blockDef.registerAs,
                }
            );
            this.applyMacroCall(subBlockNode, blockDef, macros);
            refToNode.set(blockDef.ref, subBlockNode);
        }

        // Phase 1b: Build nested containers (after all siblings exist, so a nested sub-block
        // may reference a sibling declared later in this sub-workflow).
        const scopeRefToNode = new Map([...ancestorRefToNode, ...refToNode]);
        await this.buildNestedContainers(
            subWorkflowConfig.blocks,
            refToNode,
            scopeRefToNode,
            contextNode,
            knownItemRefs,
            containerDeps,
            externalRefs,
            macros
        );

        // Phase 2: Wire dependencies and build inputBlockIds
        for (const blockDef of subWorkflowConfig.blocks) {
            if (!blockDef.inputs || blockDef.inputs.length === 0) continue;

            const dependentNode = refToNode.get(blockDef.ref);
            if (!dependentNode) continue;

            const finalIds: string[] = [];

            for (const sourceRef of blockDef.inputs) {
                // '$node' is the implicit work node — pre-seeded at runtime under
                // WORK_NODE_RESERVED_ID, so it needs no graph edge.
                if (sourceRef === '$node') {
                    finalIds.push(WORK_NODE_RESERVED_ID);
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
                    await this.blockManager.addSubBlockDependency(
                        localNode,
                        dependentNode,
                        contextNode
                    );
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
                throw new Error(
                    `[AnalysisFactory] ${label} sub-block "${blockDef.ref}" references input "${sourceRef}" ` +
                    `which does not exist in the sub-workflow or any enclosing workflow.${itemHint}`
                );
            }

            // Set the correctly ordered inputBlockIds (overrides addSubBlockDependency side effects)
            dependentNode.info.inputBlockIds.set(JSON.stringify(finalIds));
        }

        // Phase 2b: order nested containers after the sibling blocks their subtrees read.
        await this.applyContainerDeps(containerDeps, refToNode, contextNode);

        // Order-only dependencies (`after`); outer ones also constrain the enclosing order.
        this.wireAfter(subWorkflowConfig.blocks, label, refToNode, ancestorRefToNode, knownItemRefs);
        this.wireParameterInputs(subWorkflowConfig.blocks, label, refToNode, ancestorRefToNode, knownItemRefs);
        this.collectExternalAfterRefs(subWorkflowConfig.blocks, refToNode, ancestorRefToNode, knownItemRefs, externalRefs);

        // Record the sub-workflow's output block on the container
        const outputRef = subWorkflowConfig.outputRef;
        const outputNode = refToNode.get(outputRef);
        if (!outputNode) {
            throw new Error(
                `[AnalysisFactory] ${label} outputRef "${outputRef}" does not match any sub-block ref`
            );
        }
        this.blockManager.updateBlock(containerNode, {
            [slot.outputField]: outputNode.getId().get(),
        });

        return externalRefs;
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
    private routeExternalRefs(
        containerDef: IBlockConfigJSON,
        externalRefs: Set<string>,
        refToNode: Map<string, SpinalNode<any>>,
        containerDeps: Map<string, Set<string>>,
        passUp: Set<string>
    ): void {
        for (const ref of externalRefs) {
            if (!refToNode.has(ref)) {
                passUp.add(ref);
                continue;
            }
            if (ref === containerDef.ref) {
                throw new Error(
                    `[AnalysisFactory] "${containerDef.ref}" is referenced from inside its own sub-workflow, which is a cycle.`
                );
            }
            // Already a real input of the container → already wired and ordered.
            if (containerDef.inputs?.includes(ref)) continue;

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
    private async applyContainerDeps(
        containerDeps: Map<string, Set<string>>,
        refToNode: Map<string, SpinalNode<any>>,
        contextNode: SpinalNode<any>
    ): Promise<void> {
        for (const [containerRef, depRefs] of containerDeps) {
            const containerNode = refToNode.get(containerRef);
            if (!containerNode) continue;

            const ids = JSON.parse(containerNode.info.inputBlockIds?.get() ?? '[]') as string[];
            for (const depRef of depRefs) {
                const depNode = refToNode.get(depRef);
                if (!depNode) continue;

                const depId = depNode.getId().get();
                if (ids.includes(depId)) continue;
                ids.push(depId);
                await this.blockManager.addEdge(depNode, containerNode, contextNode);
            }
            containerNode.info.inputBlockIds.set(JSON.stringify(ids));
        }
    }

    /**
     * Adds to `externalRefs` the `after` and `parameterInputs` refs of these blocks that point to
     * an enclosing scope (not local, not an itemRef, not '$node') — they constrain the enclosing
     * order too.
     */
    private collectExternalAfterRefs(
        blocks: IBlockConfigJSON[],
        refToNode: Map<string, SpinalNode<any>>,
        ancestorRefToNode: Map<string, SpinalNode<any>> | undefined,
        knownItemRefs: Set<string>,
        externalRefs: Set<string>
    ): void {
        if (!ancestorRefToNode) return;
        for (const blockDef of blocks) {
            for (const ref of [...(blockDef.after ?? []), ...Object.values(blockDef.parameterInputs ?? {})]) {
                if (ref === '$node' || knownItemRefs.has(ref) || refToNode.has(ref)) continue;
                if (ancestorRefToNode.has(ref)) externalRefs.add(ref);
            }
        }
    }

    // ─────────────────────────────────────────────────────
    //  MACROS
    // ─────────────────────────────────────────────────────

    /**
     * Keeps, on a MACRO block's node, the macro it calls (by the macro node's id) and the names of
     * the macro inputs its inputs feed, in their order. A no-op for any other block.
     */
    private applyMacroCall(blockNode: SpinalNode<any>, blockDef: IBlockConfigJSON, macros?: MacroCatalog): void {
        if (!isMacroBlock(blockDef.algorithmName)) return;
        const name = typeof blockDef.macro === 'string' ? blockDef.macro.trim() : '';
        const entry = macros?.get(name);
        if (!entry) {
            throw new Error(`[AnalysisFactory] Block "${blockDef.ref}" calls the macro "${name}", which does not exist.`);
        }
        const wired = blockDef.macroInputs && typeof blockDef.macroInputs === 'object' ? blockDef.macroInputs : {};
        const inputNames = Object.entries(wired).filter(([, ref]) => typeof ref === 'string').map(([input]) => input);
        this.blockManager.setMacroCall(blockNode, { id: entry.id, name, inputNames });
    }

    /**
     * Builds a macro's blocks under its body node, like a workflow of an analysis, and names the
     * body's output block (`outputRef`, else its one last block). The config must have passed
     * validateMacro. Returns the ids of the macros its blocks call.
     */
    public async buildMacroBody(
        bodyNode: SpinalNode<any>,
        contextNode: SpinalNode<any>,
        config: IMacroConfigJSON,
        macros: MacroCatalog
    ): Promise<string[]> {
        const refToNode = await this.buildWorkflow(bodyNode, contextNode, { blocks: config.blocks }, macros);
        const outputRef = config.outputRef ?? resolverLeaves(config.blocks)[0];
        const outputNode = outputRef ? refToNode.get(outputRef) : undefined;
        if (!outputNode) throw new Error(`[AnalysisFactory] macro "${config.name}": outputRef "${outputRef}" does not match any block ref`);
        this.blockManager.setWorkflowOutputBlockId(bodyNode, outputNode.getId().get());
        return calledMacroNames(config.blocks)
            .map((name) => macros.get(name)?.id)
            .filter((id): id is string => typeof id === 'string');
    }

    /**
     * Checks a macro as a save would, without touching the graph: its name, its blocks (as the
     * blocks of a workflow, MACRO_INPUT and MACRO_PARAMETER accepted at their top level), its
     * inputs and parameters (named, each name once), its output, and that it does not end up
     * calling itself through the macros it calls. `macros` is the library it is saved in;
     * `replaces` is the name it has there when it is an update (it may be renamed).
     */
    public validateMacro(config: IMacroConfigJSON, macros: MacroCatalog, options: { replaces?: string } = {}): string[] {
        const errors: string[] = [];
        const name = typeof config?.name === 'string' ? config.name.trim() : '';
        if (!name) errors.push('macro: missing or invalid "name"');
        else if (name !== config.name) errors.push('macro: "name" must not start or end with a space');
        else if (name.length > 120) errors.push('macro: "name" is too long (120 characters at most)');
        if (config?.description !== undefined && typeof config.description !== 'string') errors.push('macro: "description" must be a text');
        if (!config || !Array.isArray(config.blocks)) {
            errors.push('macro: "blocks" must be an array');
            return errors;
        }
        if (config.blocks.length === 0) errors.push('macro: a macro needs at least one block');

        // Its own entry is left out: a block of the macro that calls it is said to call itself.
        const others: MacroCatalog = new Map([...macros].filter(([key]) => key !== name && key !== options.replaces));
        const own = new Set([name, options.replaces].filter((value): value is string => !!value));
        errors.push(...this.validateWorkflow({ blocks: config.blocks }, 'macro', new Set(), { macros: others, macro: { name } })
            // A call to itself reads as an unknown macro in a library without it.
            .map((error) => {
                const selfCall = /^(.*): unknown macro "(.*?)"/.exec(error);
                return selfCall && own.has(selfCall[2]) ? `${selfCall[1]}: the macro calls itself` : error;
            }));
        errors.push(...this.validateMacroInterface(config.blocks));
        errors.push(...this.validateMacroOutput(config));

        // A macro it calls that calls it back (through any number of macros) would never end.
        for (const called of calledMacroNames(config.blocks)) {
            const path = this.pathToAny(called, own, others, [called]);
            if (path) {
                errors.push(
                    `macro: it calls the macro "${called}", which ${path.length > 1 ? `(through ${path.slice(1).map((step) => `"${step}"`).join(' → ')}) ` : ''}` +
                    'calls this macro: they would call each other in a cycle'
                );
            }
        }
        return errors;
    }

    /**
     * A library made of macro configs alone — a file of macros, the macros of an export bundle —
     * to check configs against without a graph. Each macro is checked as a save checks it, after
     * the macros it calls; `errors` name the macro each comes from. `base`: macros already known.
     */
    public macroCatalogOf(configs: IMacroConfigJSON[], base: MacroCatalog = new Map()): { macros: MacroCatalog; errors: string[] } {
        const macros: MacroCatalog = new Map(base);
        const errors: string[] = [];
        let pending = (Array.isArray(configs) ? configs : []).filter((config) => config && typeof config === 'object');
        const names = new Set(pending.map((config) => config.name));
        const add = (config: IMacroConfigJSON) => {
            const found = this.validateMacro(config, macros, { replaces: config.name });
            if (found.length > 0) {
                errors.push(...found.map((error) => `macro "${config.name}": ${error}`));
                return;
            }
            const others: MacroCatalog = new Map([...macros].filter(([name]) => name !== config.name));
            macros.set(config.name, { id: macros.get(config.name)?.id ?? `config:${config.name}`, signature: this.macroSignature(config, others) });
        };
        // Those whose calls are all known first; what is left calls an unknown macro, or each other.
        while (pending.length > 0) {
            const ready = pending.filter((config) =>
                calledMacroNames(config.blocks).every((called) => !names.has(called) || macros.has(called) && !pending.some((other) => other.name === called)));
            if (ready.length === 0) break;
            ready.forEach(add);
            pending = pending.filter((config) => !ready.includes(config));
        }
        pending.forEach(add);
        return { macros, errors };
    }

    /** The macros from `from` to one of `targets` through `uses`, `from` first — or undefined when none leads there. */
    private pathToAny(from: string, targets: Set<string>, macros: MacroCatalog, path: string[], seen = new Set<string>()): string[] | undefined {
        if (seen.has(from)) return undefined;
        seen.add(from);
        for (const next of macros.get(from)?.signature.uses ?? []) {
            if (targets.has(next)) return path;
            const further = this.pathToAny(next, targets, macros, [...path, next], seen);
            if (further) return further;
        }
        return undefined;
    }

    /** The MACRO_INPUT and MACRO_PARAMETER blocks of a macro: each names what it declares, once. */
    private validateMacroInterface(blocks: IBlockConfigJSON[]): string[] {
        const errors: string[] = [];
        for (const [algorithm, what, read] of [
            [MACRO_INPUT_BLOCK_NAME, 'input', macroInputOf],
            [MACRO_PARAMETER_BLOCK_NAME, 'parameter', macroParameterOf],
        ] as const) {
            const seen = new Map<string, string>();
            for (const block of blocks.filter((candidate) => candidate?.algorithmName === algorithm && typeof candidate.ref === 'string')) {
                const declared = read(block.parameters);
                if (!declared.name) continue; // the missing required "name" is already reported
                const first = seen.get(declared.name);
                if (first) errors.push(`macro.${block.ref}: the ${what} "${declared.name}" is already declared by "${first}"`);
                else seen.set(declared.name, block.ref);
            }
        }
        return errors;
    }

    /**
     * A macro's output: the block its `outputRef` names — a top-level block — or else the one
     * block no other block uses.
     */
    private validateMacroOutput(config: IMacroConfigJSON): string[] {
        const refs = config.blocks.map((block) => block?.ref).filter((ref): ref is string => typeof ref === 'string');
        if (config.outputRef !== undefined) {
            if (typeof config.outputRef !== 'string' || !refs.includes(config.outputRef)) {
                return [
                    `macro: outputRef ${JSON.stringify(config.outputRef)} does not match any block ref of the macro` +
                    (typeof config.outputRef === 'string' ? didYouMean(config.outputRef, refs) : ''),
                ];
            }
            return [];
        }
        const leaves = resolverLeaves(config.blocks.filter((block) => block && typeof block.ref === 'string'));
        if (leaves.length === 1 || config.blocks.length === 0) return [];
        return [
            `macro: ${leaves.length} blocks are used by no other block (${leaves.map((ref) => `"${ref}"`).join(', ')}) — ` +
            'set "outputRef" to the one whose output is the macro\'s output',
        ];
    }

    /**
     * What a macro looks like from outside (IMacroSignature), read from its config: its inputs and
     * parameters from its MACRO_INPUT / MACRO_PARAMETER blocks, the type of its output block,
     * whether one of its blocks writes, and the macros it calls. `macros` gives those of the macros
     * it calls. The config must have passed validateMacro.
     */
    public macroSignature(config: IMacroConfigJSON, macros: MacroCatalog): IMacroSignature {
        const top = config.blocks.filter((block) => block && typeof block.ref === 'string');
        const outputRef = config.outputRef ?? resolverLeaves(top)[0];
        const outputBlock = top.find((block) => block.ref === outputRef);
        const writes = allBlocks(config.blocks).some((block) => this.blockWrites(block, macros));
        return {
            name: config.name,
            description: typeof config.description === 'string' ? config.description : '',
            inputs: inDeclaredOrder(top.filter((block) => block.algorithmName === MACRO_INPUT_BLOCK_NAME).map((block) => macroInputOf(block.parameters))),
            parameters: inDeclaredOrder(top.filter((block) => block.algorithmName === MACRO_PARAMETER_BLOCK_NAME).map((block) => macroParameterOf(block.parameters))),
            outputType: outputBlock ? this.outputTypeOf(outputBlock, macros) : 'any',
            writes,
            uses: calledMacroNames(config.blocks),
        };
    }

    /** Whether a block writes or acts outside — it does not run in an execution that writes nothing —, or calls a macro that does. */
    private blockWrites(block: IBlockConfigJSON, macros?: MacroCatalog): boolean {
        if (!block || typeof block.algorithmName !== 'string') return false;
        if (isMacroBlock(block.algorithmName)) return macros?.get(String(block.macro ?? '').trim())?.signature.writes === true;
        if (!this.registry.has(block.algorithmName)) return false;
        return dryRunBehaviourOf(this.registry.get(block.algorithmName), (block.parameters ?? {}) as any) === 'held';
    }

    /** A macro as a block's definition: what its MACRO block's parameters are checked against. */
    private macroAsDefinition(signature: IMacroSignature): AlgorithmDefinition {
        return {
            name: `the macro "${signature.name}"`,
            description: signature.description,
            inputs: signature.inputs.map((input) => ({ name: input.name, types: [input.type], description: input.description, required: input.required })),
            outputType: signature.outputType,
            parameters: signature.parameters,
            run: async () => undefined,
        };
    }

    // ─────────────────────────────────────────────────────
    //  HELPERS
    // ─────────────────────────────────────────────────────

    /**
     * Checks if a source ref matches any known FOREACH itemRef.
     * Returns the virtual ID if it matches, otherwise undefined.
     */
    private resolveItemRef(
        sourceRef: string,
        currentItemRef?: string,
        knownItemRefs?: Set<string>
    ): string | undefined {
        // Direct match with the current FOREACH's itemRef
        if (currentItemRef && sourceRef === currentItemRef) {
            return foreachItemVirtualId(sourceRef);
        }

        // Match with any ancestor FOREACH's itemRef
        if (knownItemRefs && knownItemRefs.has(sourceRef)) {
            return foreachItemVirtualId(sourceRef);
        }

        return undefined;
    }

    // ─────────────────────────────────────────────────────
    //  VALIDATION
    // ─────────────────────────────────────────────────────

    /**
     * Validates a workflow config (top-level: worknodeResolver, inputWorkflow, executionWorkflow).
     */
    private validateWorkflow(
        workflow: IWorkflowConfigJSON,
        path: string,
        parentItemRefs: Set<string>,
        scope: ValidationScope = {}
    ): string[] {
        const errors: string[] = [];

        if (!workflow.blocks || !Array.isArray(workflow.blocks)) {
            errors.push(`${path}: "blocks" must be an array`);
            return errors;
        }

        const refs = new Set<string>();
        const knownItemRefs = new Set(parentItemRefs);
        // What each block outputs, to check the inputs it feeds.
        const refTypes = new Map<string, string>();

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
            refTypes.set(block.ref, this.outputTypeOf(block, scope.macros));

            if (isIterationBlock(block.algorithmName) && block.itemRef) {
                knownItemRefs.add(block.itemRef);
            }
        }

        // Validate each block
        for (const block of workflow.blocks) {
            if (!block.ref) continue;
            errors.push(
                ...this.validateBlock(block, refs, knownItemRefs, `${path}.${block.ref}`, refTypes, scope)
            );
        }

        return errors;
    }

    /**
     * What a block outputs, as far as the blocks it feeds are concerned: its algorithm's
     * outputType — but "any" for a FOREACH / FILTER / IF, whose output depends on what runs inside
     * (the builder gives their outputs no type either), and for an unknown algorithm. A MACRO
     * block outputs what its macro's output block does (`macros` says; "any" without it), a
     * MACRO_INPUT / MACRO_PARAMETER the type it declares.
     */
    public outputTypeOf(block: IBlockConfigJSON, macros?: MacroCatalog): string {
        if (isIterationBlock(block.algorithmName) || block.algorithmName === 'IF') return 'any';
        if (isMacroBlock(block.algorithmName)) {
            return macros?.get(typeof block.macro === 'string' ? block.macro.trim() : '')?.signature.outputType ?? 'any';
        }
        if (block.algorithmName === MACRO_INPUT_BLOCK_NAME) return macroInputOf(block.parameters).type;
        if (block.algorithmName === MACRO_PARAMETER_BLOCK_NAME) return macroParameterOf(block.parameters).type;
        return this.registry.has(block.algorithmName) ? this.registry.get(block.algorithmName).outputType : 'any';
    }

    private isKnownFlowType(type: string): boolean {
        return knownFlowTypes().has(flowTypeKey(type));
    }

    /**
     * Whether an output of type `source` can feed an input taking `targets`: the builder's rule
     * (areFlowTypesCompatible), with "any" and the types the catalog does not know accepted.
     */
    public canFeed(source: string, targets: readonly string[]): boolean {
        if (!this.isKnownFlowType(source)) return true;
        return targets.some((target) => !this.isKnownFlowType(target) || areFlowTypesCompatible(source, target));
    }

    /** The type a ref gives: the work node, an iteration element (unknown), or a block's output. */
    private typeOfRef(ref: string, knownItemRefs: Set<string>, refTypes: Map<string, string>): string {
        if (ref === '$node') return 'SpinalNode';
        if (knownItemRefs.has(ref)) return 'any';
        return refTypes.get(ref) ?? 'any';
    }

    /**
     * Checks the inputs wired to a block against its algorithm's declaration, so that a block
     * cannot be saved with an input missing, one too many, or one the builder would refuse to
     * draw: every required input wired, no more inputs than declared unless the last one takes
     * several (variadic), and each wired output of a type the input takes.
     */
    private validateInputs(
        block: IBlockConfigJSON,
        definition: AlgorithmDefinition,
        knownItemRefs: Set<string>,
        refTypes: Map<string, string>,
        path: string
    ): string[] {
        if (block.inputs !== undefined && !Array.isArray(block.inputs)) return [`${path}: "inputs" must be a list of refs`];
        const errors: string[] = [];
        const wired = block.inputs ?? [];
        const declared = definition.inputs;
        const variadic = declared.length > 0 && declared[declared.length - 1].variadic === true;
        const describeInput = (index: number) => {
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
            errors.push(
                `${path}: ${definition.name} takes ${declared.length === 0 ? 'no input' : `${declared.length} input(s) (${declared.map((input) => input.name).join(', ')})`}` +
                `, ${wired.length} wired`
            );
        }

        wired.forEach((ref, index) => {
            const input = declared[index] ?? (variadic ? declared[declared.length - 1] : undefined);
            if (!input || typeof ref !== 'string') return;
            const source = this.typeOfRef(ref, knownItemRefs, refTypes);
            if (this.canFeed(source, input.types)) return;
            errors.push(
                `${path}: ${definition.name}'s input ${index + 1} "${input.name}" takes ${input.types.join(' | ')}, ` +
                `but "${ref}" gives ${source}`
            );
        });
        return errors;
    }

    /**
     * The worknode resolver's output: the block its `outputRef` names — a block of the resolver,
     * not one inside a container — or else the one block no other block uses. Several such
     * blocks without an `outputRef` are refused: which one gives the work nodes would be a guess.
     */
    private validateResolverOutput(workflow: IWorkflowConfigJSON): string[] {
        if (!Array.isArray(workflow.blocks)) return [];
        const refs = workflow.blocks.map((block) => block.ref).filter((ref): ref is string => typeof ref === 'string');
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
        if (leaves.length <= 1) return [];
        return [
            `worknodeResolver: ${leaves.length} blocks are used by no other block (${leaves.map((ref) => `"${ref}"`).join(', ')}) — ` +
            'set "outputRef" to the one whose output is the list of work nodes',
        ];
    }

    /**
     * Validates a single block definition.
     */
    private validateBlock(
        block: IBlockConfigJSON,
        availableRefs: Set<string>,
        knownItemRefs: Set<string>,
        path: string,
        refTypes: Map<string, string>,
        scope: ValidationScope = {}
    ): string[] {
        const errors: string[] = [];

        if (!block.algorithmName || typeof block.algorithmName !== 'string') {
            errors.push(`${path}: missing or invalid "algorithmName"`);
        } else if (!this.registry.has(block.algorithmName)) {
            const known = this.registry.list().map((algorithm) => algorithm.name);
            errors.push(`${path}: unknown algorithm "${block.algorithmName}"${didYouMean(block.algorithmName, known)}`);
        } else if (this.registry.get(block.algorithmName).deprecated) {
            errors.push(`${path}: ${block.algorithmName} is no longer accepted: ${this.registry.get(block.algorithmName).deprecated}`);
        } else if (isMacroBlock(block.algorithmName)) {
            errors.push(...this.validateMacroCall(block, availableRefs, knownItemRefs, path, refTypes, scope));
        } else {
            const definition = this.registry.get(block.algorithmName);
            errors.push(...this.validateParameters(block, definition, path));
            errors.push(...this.validateParameterInputs(block, definition, availableRefs, knownItemRefs, path, refTypes));
            errors.push(...this.validateInputs(block, definition, knownItemRefs, refTypes, path));
            if (isMacroInterfaceBlock(block.algorithmName)) {
                if (!scope.macro) {
                    errors.push(`${path}: ${block.algorithmName} only applies inside a macro, where it gives what the block that calls the macro ${block.algorithmName === MACRO_INPUT_BLOCK_NAME ? 'wired' : 'set'}`);
                } else if (scope.nested) {
                    errors.push(`${path}: ${block.algorithmName} must be at the top level of the macro's blocks, not inside a FOREACH / FILTER / IF (the blocks inside can read it)`);
                }
            }
        }
        if (!isMacroBlock(block.algorithmName) && (block.macro !== undefined || block.macroInputs !== undefined)) {
            errors.push(`${path}: "macro" and "macroInputs" only apply to a MACRO block`);
        }

        if (block.registerAs !== undefined) {
            errors.push(
                `${path}: "registerAs" is no longer accepted (3.11.0): registers are gone — link the block straight to ` +
                'the blocks that use its output, and name it in a COV trigger with "blockRef"'
            );
        }

        // Validate inputs
        if (Array.isArray(block.inputs)) {
            for (const inputRef of block.inputs) {
                if (inputRef === '$node') continue;
                if (knownItemRefs.has(inputRef)) continue;
                if (availableRefs.has(inputRef)) continue;
                errors.push(
                    `${path}: input "${inputRef}" does not resolve to a known block ref, itemRef, or "$node"`
                );
            }

            // Self-reference check
            if (block.inputs.includes(block.ref)) {
                errors.push(`${path}: block references itself`);
            }
        }

        // Validate order-only deps (`after`) — same ref rules as inputs
        if (block.after) {
            for (const afterRef of block.after) {
                if (afterRef === '$node') continue;
                if (knownItemRefs.has(afterRef)) continue;
                if (availableRefs.has(afterRef)) continue;
                errors.push(
                    `${path}: after "${afterRef}" does not resolve to a known block ref, itemRef, or "$node"`
                );
            }
            if (block.after.includes(block.ref)) {
                errors.push(`${path}: block lists itself in "after"`);
            }
        }

        // FOREACH / FILTER validation
        if (isIterationBlock(block.algorithmName)) {
            if (!block.itemRef) {
                errors.push(`${path}: ${block.algorithmName} block must have "itemRef"`);
            }
            if (!block.subWorkflow) {
                errors.push(`${path}: ${block.algorithmName} block must have "subWorkflow"`);
            } else {
                if (block.itemRef && availableRefs.has(block.itemRef)) {
                    errors.push(`${path}: itemRef "${block.itemRef}" conflicts with an existing block ref`);
                }
                errors.push(
                    ...this.validateSubWorkflow(
                        block.subWorkflow,
                        availableRefs,
                        knownItemRefs,
                        `${path}.subWorkflow`,
                        refTypes,
                        scope
                    )
                );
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
                errors.push(
                    ...this.validateSubWorkflow(
                        block.thenWorkflow,
                        availableRefs,
                        knownItemRefs,
                        `${path}.thenWorkflow`,
                        refTypes,
                        scope
                    )
                );
            }
            if (block.elseWorkflow) {
                errors.push(
                    ...this.validateSubWorkflow(
                        block.elseWorkflow,
                        availableRefs,
                        knownItemRefs,
                        `${path}.elseWorkflow`,
                        refTypes,
                        scope
                    )
                );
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
    private validateParameters(block: IBlockConfigJSON, definition: AlgorithmDefinition, path: string): string[] {
        const errors: string[] = [];
        const declared = new Map(definition.parameters.map((parameter) => [parameter.name, parameter]));
        const given: Record<string, unknown> = block.parameters ?? {};

        for (const [name, value] of Object.entries(given)) {
            const parameter = declared.get(name);
            if (!parameter) {
                const names = [...declared.keys()];
                errors.push(
                    `${path}: unknown parameter "${name}" for ${definition.name}${didYouMean(name, names)}` +
                    (names.length ? ` (its parameters: ${names.join(', ')})` : ' (it takes no parameter)')
                );
                continue;
            }
            if (isBlankParameter(value)) continue;
            const text = String(value).trim();
            if (parameter.options) {
                if (!parameter.options.some((option) => String(option).toLowerCase() === text.toLowerCase())) {
                    errors.push(
                        `${path}: parameter "${name}" must be one of ${parameter.options.map((o) => JSON.stringify(o)).join(', ')}, ` +
                        `got ${JSON.stringify(value)}`
                    );
                }
            } else if (parameter.type === 'number' && !(typeof value === 'number' ? Number.isFinite(value) : !isNaN(Number(text)))) {
                errors.push(`${path}: parameter "${name}" must be a number, got ${JSON.stringify(value)}`);
            } else if (parameter.type === 'boolean' && typeof value !== 'boolean' && !/^(true|false)$/i.test(text)) {
                errors.push(`${path}: parameter "${name}" must be true or false, got ${JSON.stringify(value)}`);
            }
        }

        const bound = block.parameterInputs ?? {};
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
    private validateParameterFormats(definition: AlgorithmDefinition, given: Record<string, unknown>, path: string): string[] {
        const errors: string[] = [];
        // The block's regex is compiled with its static flags, when they are valid.
        let flags = '';
        for (const parameter of definition.parameters.filter((candidate) => candidate.format === 'regexFlags')) {
            const value = given[parameter.name];
            if (isBlankParameter(value)) continue;
            try {
                checkRegexFlags(String(value), `${path}: invalid "${parameter.name}"`);
                flags = String(value);
            } catch (error) {
                errors.push(messageOf(error));
            }
        }
        for (const parameter of definition.parameters) {
            const value = given[parameter.name];
            if (isBlankParameter(value)) continue;
            try {
                if (parameter.format === 'regex') compileRegex(String(value), flags, `${path}: invalid "${parameter.name}"`);
                if (parameter.format === 'nodePath') parseNodePath(String(value));
            } catch (error) {
                errors.push(parameter.format === 'nodePath' ? `${path}: invalid "${parameter.name}": ${messageOf(error)}` : messageOf(error));
            }
        }
        return errors;
    }

    /**
     * Validates `parameterInputs`: an object of parameter name → ref, each parameter declared by
     * the block and not static-only (`dynamic: false`), each ref a block, an itemRef or '$node'.
     */
    private validateParameterInputs(
        block: IBlockConfigJSON,
        definition: AlgorithmDefinition,
        availableRefs: Set<string>,
        knownItemRefs: Set<string>,
        path: string,
        refTypes: Map<string, string>
    ): string[] {
        const bound: unknown = block.parameterInputs;
        if (bound === undefined) return [];
        if (!bound || typeof bound !== 'object' || Array.isArray(bound)) {
            return [`${path}: "parameterInputs" must be an object of parameter name → block ref`];
        }
        const errors: string[] = [];
        const declared = new Map(definition.parameters.map((parameter) => [parameter.name, parameter]));
        for (const [name, ref] of Object.entries(bound as Record<string, unknown>)) {
            const parameter = declared.get(name);
            if (!parameter) {
                const names = [...declared.keys()];
                errors.push(
                    `${path}: parameterInputs names an unknown parameter "${name}" of ${definition.name}${didYouMean(name, names)}` +
                    (names.length ? ` (its parameters: ${names.join(', ')})` : ' (it takes no parameter)')
                );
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
                errors.push(
                    `${path}: parameterInputs.${name} "${ref}" does not resolve to a known block ref, itemRef, or "$node"` +
                    didYouMean(ref, [...availableRefs, ...knownItemRefs])
                );
                continue;
            }
            // The run would refuse it (a node is not a parameter value), and so does the builder.
            const source = this.typeOfRef(ref, knownItemRefs, refTypes);
            if (isNodeFlowType(source)) {
                errors.push(
                    `${path}: parameterInputs.${name} "${ref}" gives ${source} — a node or a list of nodes cannot be ` +
                    'the value of a parameter: read the field you need from it first (e.g. GET_NODE_INFO)'
                );
            }
        }
        return errors;
    }

    /**
     * Validates a sub-workflow (FOREACH subWorkflow, IF thenWorkflow/elseWorkflow).
     * Sub-blocks can reference: local refs, parent refs, and known item refs.
     */
    private validateSubWorkflow(
        subWorkflow: { blocks: IBlockConfigJSON[]; outputRef: string },
        parentRefs: Set<string>,
        parentItemRefs: Set<string>,
        path: string,
        parentTypes: Map<string, string>,
        outerScope: ValidationScope = {}
    ): string[] {
        const errors: string[] = [];
        const scope: ValidationScope = { ...outerScope, nested: true };

        if (!subWorkflow.blocks || !Array.isArray(subWorkflow.blocks)) {
            errors.push(`${path}: "blocks" must be an array`);
            return errors;
        }

        if (!subWorkflow.outputRef) {
            errors.push(`${path}: missing "outputRef"`);
        }

        const localRefs = new Set<string>();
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
            refTypes.set(block.ref, this.outputTypeOf(block, scope.macros));

            if (isIterationBlock(block.algorithmName) && block.itemRef) {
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
            if (!block.ref) continue;
            errors.push(
                ...this.validateBlock(block, allRefs, knownItemRefs, `${path}.${block.ref}`, refTypes, scope)
            );
        }

        return errors;
    }

    /**
     * Validates a MACRO block: the macro it names, its inputs wired by name (`macroInputs`) — each
     * one an input of the macro, fed by a ref of a type it takes, every required one wired — and
     * its parameters, checked against the macro's like any block's against its algorithm's. Without
     * a library (`scope.macros`), only what does not need the macro: its name and the refs.
     */
    private validateMacroCall(
        block: IBlockConfigJSON,
        availableRefs: Set<string>,
        knownItemRefs: Set<string>,
        path: string,
        refTypes: Map<string, string>,
        scope: ValidationScope
    ): string[] {
        const errors: string[] = [];
        if (block.inputs !== undefined && !(Array.isArray(block.inputs) && block.inputs.length === 0)) {
            errors.push(`${path}: a MACRO block wires its macro's inputs by name — "macroInputs": { "<input>": "<ref>" } — not with "inputs"`);
        }
        const name = typeof block.macro === 'string' ? block.macro.trim() : '';
        if (!name) errors.push(`${path}: a MACRO block must name the macro it calls ("macro")`);

        const given: unknown = block.macroInputs;
        if (given !== undefined && (!given || typeof given !== 'object' || Array.isArray(given))) {
            errors.push(`${path}: "macroInputs" must be an object of input name → block ref`);
            return errors;
        }
        const wired = (given ?? {}) as Record<string, unknown>;
        const resolved = new Map<string, string>();
        for (const [input, ref] of Object.entries(wired)) {
            if (typeof ref !== 'string' || ref.trim() === '') {
                errors.push(`${path}: macroInputs.${input} must be a block ref, got ${JSON.stringify(ref)}`);
            } else if (ref === block.ref) {
                errors.push(`${path}: macroInputs.${input} references the block itself`);
            } else if (ref !== '$node' && !knownItemRefs.has(ref) && !availableRefs.has(ref)) {
                errors.push(
                    `${path}: macroInputs.${input} "${ref}" does not resolve to a known block ref, itemRef, or "$node"` +
                    didYouMean(ref, [...availableRefs, ...knownItemRefs])
                );
            } else {
                resolved.set(input, ref);
            }
        }
        if (!name || !scope.macros) return errors;

        const entry = scope.macros.get(name);
        if (!entry) {
            errors.push(`${path}: unknown macro "${name}"${didYouMean(name, [...scope.macros.keys()])}`);
            return errors;
        }
        const signature = entry.signature;
        const declared = new Map(signature.inputs.map((input) => [input.name, input]));
        for (const input of Object.keys(wired)) {
            const expected = declared.get(input);
            if (!expected) {
                const names = [...declared.keys()];
                errors.push(
                    `${path}: macroInputs names an unknown input "${input}" of the macro "${name}"${didYouMean(input, names)}` +
                    (names.length ? ` (its inputs: ${names.join(', ')})` : ' (it takes no input)')
                );
                continue;
            }
            const ref = resolved.get(input);
            if (ref === undefined) continue;
            const source = this.typeOfRef(ref, knownItemRefs, refTypes);
            if (!this.canFeed(source, [expected.type])) {
                errors.push(`${path}: the macro "${name}"'s input "${input}" takes ${expected.type}, but "${ref}" gives ${source}`);
            }
        }
        for (const input of signature.inputs) {
            if (input.required && !(input.name in wired)) {
                errors.push(`${path}: the macro "${name}"'s input "${input.name}" (${input.type}) is not wired`);
            }
        }
        const definition = this.macroAsDefinition(signature);
        errors.push(...this.validateParameters(block, definition, path));
        errors.push(...this.validateParameterInputs(block, definition, availableRefs, knownItemRefs, path, refTypes));
        return errors;
    }

    /**
     * Validates trigger configurations.
     */
    private validateTriggers(triggers: ITriggerConfigJSON[], config: IAnalysisConfigJSON, scope: ValidationScope = {}): string[] {
        const errors: string[] = [];

        for (let i = 0; i < triggers.length; i++) {
            const trigger = triggers[i];
            const path = `triggers[${i}]`;

            if (!trigger.type) {
                errors.push(`${path}: missing "type"`);
                continue;
            }

            if (trigger.type === 'INTERVAL_TIME') {
                const interval =
                    typeof trigger.intervalTimeMs === 'number'
                        ? trigger.intervalTimeMs
                        : typeof (trigger as any).value === 'number'
                            ? (trigger as any).value
                            : undefined;
                if (typeof interval !== 'number' || interval <= 0) {
                    errors.push(`${path}: INTERVAL_TIME requires "intervalTimeMs" > 0`);
                }
            }

            if (trigger.type === 'CRON') {
                const cron =
                    typeof trigger.cronExpression === 'string'
                        ? trigger.cronExpression
                        : typeof (trigger as any).value === 'string'
                            ? (trigger as any).value
                            : undefined;
                if (typeof cron !== 'string' || cron.trim().length === 0) {
                    errors.push(`${path}: CRON requires non-empty "cronExpression"`);
                }
            }

            if (trigger.type === 'COV') {
                errors.push(...this.validateCOVTarget(trigger, config, path, scope));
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
    private validateCOVTarget(trigger: ITriggerConfigJSON, config: IAnalysisConfigJSON, path: string, scope: ValidationScope = {}): string[] {
        const hasRegister = typeof trigger.inputRegister === 'string' && trigger.inputRegister.trim().length > 0;
        if (trigger.blockRef === undefined) {
            return [hasRegister
                ? `${path}: COV "inputRegister" is no longer accepted (3.11.0): registers are gone — name the watched block with "blockRef"`
                : `${path}: COV requires "blockRef" (the block whose value is watched, or "$node")`];
        }
        if (typeof trigger.blockRef !== 'string' || trigger.blockRef.trim().length === 0) {
            return [`${path}: COV "blockRef" must be the ref of a block (or "$node")`];
        }
        const errors: string[] = [];
        if (trigger.inputRegister !== undefined) {
            errors.push(`${path}: COV takes "blockRef" only: remove "inputRegister"`);
        }
        const ref = trigger.blockRef;
        if (ref === COV_WORK_NODE_REF) return errors;

        const blocks = Array.isArray(config.executionWorkflow?.blocks) ? config.executionWorkflow!.blocks : [];
        const target = blocks.find((block) => block.ref === ref);
        if (!target) {
            const refs = blocks.map((block) => block.ref).filter((r): r is string => typeof r === 'string');
            errors.push(`${path}: COV blockRef "${ref}" is not a top-level block of the executionWorkflow${didYouMean(ref, refs)}`);
            return errors;
        }
        if (isIterationBlock(target.algorithmName) || target.algorithmName === 'IF') {
            errors.push(
                `${path}: COV blockRef "${ref}" is a ${target.algorithmName}: name the block that gives the endpoint ` +
                '(or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL)'
            );
            return errors;
        }
        const type = this.outputTypeOf(target, scope.macros);
        if (this.isKnownFlowType(type) && !['any', 'spinalnode', 'spinalattribute'].includes(flowTypeKey(type))) {
            errors.push(
                `${path}: COV blockRef "${ref}" gives ${type}, which cannot be watched — name the block that gives the ` +
                'endpoint node, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL'
            );
        }
        // To bind, the organ runs the blocks before the target writing nothing: one that writes or
        // acts would not run, and the target would get nothing.
        const writers = allBlocks(upstreamRefs(blocks, ref))
            .filter((block) => this.blockWrites(block, scope.macros))
            .map((block) => `"${block.ref}" (${isMacroBlock(block.algorithmName) ? `the macro "${block.macro}"` : block.algorithmName})`);
        if (writers.length > 0) {
            errors.push(
                `${path}: COV blockRef "${ref}" depends on ${writers.join(', ')}, which write(s) or act(s): to bind, the ` +
                `blocks before "${ref}" run writing nothing, so it would get no value — make it depend on blocks that only read`
            );
        }
        return errors;
    }

    // ─────────────────────────────────────────────────────
    //  TRIGGER CONFIGURATION
    // ─────────────────────────────────────────────────────

    /**
     * Stores trigger configurations as an attribute on the analysis trigger node.
     */
    private async storeTriggerConfig(
        analysisNode: SpinalNode<any>,
        triggers: ITriggerConfigJSON[]
    ): Promise<void> {
        const triggerNode = await this.nodeManager.getAnalysisTriggerNode(analysisNode);
        await attributeService.createOrUpdateAttrsAndCategories(
            triggerNode,
            'triggerConfig',
            { triggers: JSON.stringify(triggers) }
        );
    }
}
