/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import {
    attributeService,
} from 'spinal-env-viewer-plugin-documentation-service';
import { TRIGGER_TYPE, TRIGGER_CATEGORY, TRIGGER_ATTR_CONFIGS } from '../constants/analysisTrigger';
import { ITriggerConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import WorkflowExecutionService, { WorkflowExecutionContext } from './WorkflowExecutionService';
import { IWorkflowDAG } from '../interfaces/IWorkflowBlock';
import {
    AlgorithmRegistry,
    ExecutionMetadata,
    RunCache,
    createRunCache,
} from '../algorithms/definitions/core';
import { ANCHOR_NODE_TO_LINKED_NODE_RELATION } from '../constants/analysisAnchor';
import { toWorkNodes, resolverOutputBlock } from './workNodes';
import { COV_WORK_NODE_REF, bindableModelOf, upstreamBlocks } from './covTarget';

/**
 * Represents a resolved trigger configuration ready for use by the orchestrator program.
 */
export interface IResolvedTrigger {
    id?: string;
    type: TRIGGER_TYPE;
    intervalTimeMs?: number;
    cronExpression?: string;
    /** COV: the block watched (see ITriggerConfigJSON.blockRef). */
    blockRef?: string;
    /**
     * COV: the name the organ binds under — the blockRef, or the register of an analysis saved
     * before 3.11.0 (which has no blockRef). An organ that only knows this field keeps working.
     */
    inputRegister?: string;
    threshold?: number;
}

/**
 * Result of resolving COV bindings for an analysis.
 * Contains the resolved input register values (spinal models) that should be bound on.
 */
export interface ICOVBindingResult {
    /** The work node this binding set belongs to */
    workNode: SpinalNode<any>;
    /** Trigger id if provided in config */
    triggerId?: string;
    /** The block watched (absent for a trigger saved with a register, before 3.11.0) */
    blockRef?: string;
    /** The name this binding is under: the trigger's blockRef, or its register (see IResolvedTrigger) */
    inputRegister: string;
    /** Optional deadband/threshold from trigger config */
    threshold?: number;
    /** Resolved model value to bind on */
    model: unknown;
}

/** A work node (or one of its COV triggers) that could not be bound, and why. */
export interface ICOVBindingSkip {
    workNode: SpinalNode<any>;
    triggerId?: string;
    /** The name of the trigger that could not be bound (see IResolvedTrigger); absent when the whole input workflow failed. */
    inputRegister?: string;
    reason: string;
}

/** What resolveCOVBindings found: the models to bind, and the work nodes it had to skip. */
export interface ICOVBindingResolution {
    bindings: ICOVBindingResult[];
    skipped: ICOVBindingSkip[];
}

/**
 * Service responsible for managing trigger configurations on analysis nodes.
 *
 * Trigger configs are stored as a JSON attribute on the analysis trigger node.
 * The orchestrator program uses this service to:
 * 1. Load trigger configurations for an analysis
 * 2. For COV triggers, resolve the models to bind on: what the block each trigger names gives
 *    (or, for an analysis saved before 3.11.0, the register its input workflow sets)
 */
export default class AnalysisTriggerService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly blockManager: WorkflowBlockManagerService;
    private readonly executor: WorkflowExecutionService;

    constructor(
        nodeManager: AnalyticNodeManagerService,
        registry: AlgorithmRegistry
    ) {
        this.nodeManager = nodeManager;
        this.blockManager = new WorkflowBlockManagerService();
        this.executor = new WorkflowExecutionService(registry);
    }

    // ─────────────────────────────────────────────────────
    //  TRIGGER CONFIGURATION STORAGE
    // ─────────────────────────────────────────────────────

    /**
     * Stores trigger configurations on the analysis trigger node.
     * @param analysisNode - The analysis node
     * @param triggers - Array of trigger configurations
     */
    public async setTriggerConfig(
        analysisNode: SpinalNode<any>,
        triggers: ITriggerConfigJSON[]
    ): Promise<void> {
        const triggerNode = await this.nodeManager.getAnalysisTriggerNode(analysisNode);
        await attributeService.createOrUpdateAttrsAndCategories(
            triggerNode,
            TRIGGER_CATEGORY,
            { [TRIGGER_ATTR_CONFIGS]: JSON.stringify(triggers) }
        );
    }

    /**
     * Loads trigger configurations from the analysis trigger node.
     * @param analysisNode - The analysis node
     * @returns Array of resolved trigger configs
     */
    public async getTriggerConfig(
        analysisNode: SpinalNode<any>
    ): Promise<IResolvedTrigger[]> {
        const triggerNode = await this.nodeManager.getAnalysisTriggerNode(analysisNode);
        const attrs = await attributeService.getAttributesByCategory(triggerNode, TRIGGER_CATEGORY);
        const configAttr = attrs.find((a: any) => a.label?.get() === TRIGGER_ATTR_CONFIGS);

        if (!configAttr) return [];

        const raw = configAttr.value?.get();
        if (typeof raw !== 'string') return [];

        const parsed: ITriggerConfigJSON[] = JSON.parse(raw);
        return parsed.map((t) => this.normalizeTriggerConfig(t));
    }

    /**
     * Checks whether an analysis has a specific trigger type configured.
     */
    public async hasTriggerType(
        analysisNode: SpinalNode<any>,
        type: TRIGGER_TYPE
    ): Promise<boolean> {
        const triggers = await this.getTriggerConfig(analysisNode);
        return triggers.some((t) => t.type === type);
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
    public async resolveInputRegistersForBinding(
        analysisNode: SpinalNode<any>
    ): Promise<ICOVBindingResult[]> {
        const { bindings, skipped } = await this.resolveCOVBindings(analysisNode);
        for (const skip of skipped) {
            console.warn(`[AnalysisTrigger] Skipping work node "${skip.workNode.getName().get()}" for COV binding — ${skip.reason}`);
        }
        return bindings;
    }

    /**
     * The analysis's CURRENT work nodes: its anchor target run through the worknode resolver.
     * Cheap compared to resolveCOVBindings (no input workflow), so an organ can call it on every
     * sync to notice work nodes that appeared or disappeared since it bound them — e.g. tickets
     * created after the organ started.
     */
    public async resolveCOVWorkNodes(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>[]> {
        const anchorNode = await this.nodeManager.getAnalysisAnchorNodeNode(analysisNode);
        const targets = await anchorNode.getChildren(ANCHOR_NODE_TO_LINKED_NODE_RELATION);
        if (targets.length === 0) {
            throw new Error(`Analysis "${analysisNode.getName().get()}" anchor has no linked target node`);
        }
        return this.resolveWorkNodes(analysisNode, targets[0]);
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
    public async resolveCOVBindings(
        analysisNode: SpinalNode<any>,
        workNodes?: SpinalNode<any>[]
    ): Promise<ICOVBindingResolution> {
        const triggers = await this.getTriggerConfig(analysisNode);
        const covTriggers = triggers.filter((t) => t.type === TRIGGER_TYPE.COV);
        if (covTriggers.length === 0) return { bindings: [], skipped: [] };

        // A trigger that names nothing is a config error, not work-node specific: fail loudly.
        for (const trigger of covTriggers) {
            if (!trigger.blockRef && !trigger.inputRegister) {
                throw new Error(
                    `COV trigger${trigger.id ? ` "${trigger.id}"` : ''} names no block (blockRef)`
                );
            }
        }
        const blockTriggers = covTriggers.filter((t) => t.blockRef);
        const registerTriggers = covTriggers.filter((t) => !t.blockRef);

        // The blocks to run for the triggers that name one: theirs and those they depend on, once.
        let cone: IWorkflowDAG = { blocks: [] };
        const targetIds = new Map<string, string>();
        const namedBlocks = blockTriggers.filter((t) => t.blockRef !== COV_WORK_NODE_REF);
        if (namedBlocks.length > 0) {
            const executionDAG = await this.blockManager.loadWorkflowDAG(
                await this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode)
            );
            const needed = new Set<string>();
            for (const trigger of namedBlocks) {
                const target = executionDAG.blocks.find((block) => block.name === trigger.blockRef);
                if (!target) {
                    throw new Error(
                        `COV trigger${trigger.id ? ` "${trigger.id}"` : ''}: blockRef "${trigger.blockRef}" ` +
                        'is not a top-level block of the execution workflow'
                    );
                }
                targetIds.set(trigger.blockRef!, target.id);
                for (const block of upstreamBlocks(executionDAG.blocks, target.id)) needed.add(block.id);
            }
            cone = { blocks: executionDAG.blocks.filter((block) => needed.has(block.id)) };
        }

        const nodes = workNodes ?? (await this.resolveCOVWorkNodes(analysisNode));
        const bindings: ICOVBindingResult[] = [];
        const skipped: ICOVBindingSkip[] = [];
        if (nodes.length === 0) return { bindings, skipped };
        // Read once and run on every work node, rather than read again for each of them.
        const inputDAG = registerTriggers.length > 0
            ? await this.blockManager.loadWorkflowDAG(await this.nodeManager.getAnalysisInputNode(analysisNode))
            : undefined;
        // One pass over the work nodes is one run, as far as what the blocks compute once goes.
        const runCache = createRunCache();
        for (const workNode of nodes) {
            if (blockTriggers.length > 0) {
                await this.bindBlockTriggers(blockTriggers, cone, targetIds, workNode, runCache, bindings, skipped);
            }
            if (!inputDAG) continue;

            let inputRegisters: Map<string, unknown>;
            try {
                inputRegisters = await this.executeInputWorkflow(inputDAG, workNode, runCache);
            } catch (error: any) {
                const message = error instanceof Error ? error.message : String(error);
                skipped.push({ workNode, reason: `input workflow failed: ${message}` });
                continue;
            }

            for (const trigger of registerTriggers) {
                const register = trigger.inputRegister!;
                if (!inputRegisters.has(register)) {
                    skipped.push({
                        workNode,
                        triggerId: trigger.id,
                        inputRegister: register,
                        reason:
                            `input register "${register}" was not produced` +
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
    }

    /**
     * Binds the triggers that name a block, on one work node: runs the blocks they need (`cone`),
     * writing nothing — a block that writes or acts does not run, and what depends on it gets no
     * value — then takes the model of what each named block gave.
     */
    private async bindBlockTriggers(
        triggers: IResolvedTrigger[],
        cone: IWorkflowDAG,
        targetIds: Map<string, string>,
        workNode: SpinalNode<any>,
        runCache: RunCache,
        bindings: ICOVBindingResult[],
        skipped: ICOVBindingSkip[]
    ): Promise<void> {
        const failures: NonNullable<WorkflowExecutionContext['failures']> = [];
        const context: WorkflowExecutionContext = {
            workNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            failures,
            execution: {
                ...this.getDefaultExecutionMetadata(),
                runCache,
                errorPolicy: 'continue',
                dryRun: { journal: { write: () => undefined } },
            },
        };
        if (cone.blocks.length > 0) {
            try {
                await this.executor.executeDAG(cone, context);
            } catch (error: any) {
                const message = error instanceof Error ? error.message : String(error);
                for (const trigger of triggers) {
                    skipped.push({ workNode, triggerId: trigger.id, inputRegister: trigger.inputRegister, reason: `the blocks before it failed: ${message}` });
                }
                return;
            }
        }

        for (const trigger of triggers) {
            const ref = trigger.blockRef!;
            const name = trigger.inputRegister ?? ref;
            const skip = (reason: string) =>
                skipped.push({ workNode, triggerId: trigger.id, inputRegister: name, reason: `block "${ref}": ${reason}` });
            const value = ref === COV_WORK_NODE_REF ? workNode : context.blockOutputs.get(targetIds.get(ref)!);
            if (ref !== COV_WORK_NODE_REF && !context.blockOutputs.has(targetIds.get(ref)!)) {
                const failure = rootFailure(failures, targetIds.get(ref)!);
                skip(failure ? `it gave nothing (${describeFailure(failure)})` : 'it gave nothing');
                continue;
            }
            let found: Awaited<ReturnType<typeof bindableModelOf>>;
            try {
                found = await bindableModelOf(value);
            } catch (error: any) {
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
    }

    // ─────────────────────────────────────────────────────
    //  PRIVATE HELPERS
    // ─────────────────────────────────────────────────────

    private async resolveWorkNodes(
        analysisNode: SpinalNode<any>,
        targetNode: SpinalNode<any>
    ): Promise<SpinalNode<any>[]> {
        const resolverNode = await this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode);
        const dag = await this.blockManager.loadWorkflowDAG(resolverNode);

        if (dag.blocks.length === 0) {
            return [targetNode];
        }

        const context: WorkflowExecutionContext = {
            workNode: targetNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            // The resolver decides WHAT gets bound — fail fast, like AnalysisExecutionService. Under
            // 'continue' a failing resolver left no output, and the fallback below bound the anchor
            // target instead of the real work nodes.
            execution: { ...this.getDefaultExecutionMetadata(), errorPolicy: 'stop' },
        };

        await this.executor.executeDAG(dag, context);

        // The output of the resolver's output block: its outputRef, else its last block.
        return toWorkNodes(context.blockOutputs.get(resolverOutputBlock(dag).id));
    }

    private async executeInputWorkflow(
        dag: IWorkflowDAG,
        workNode: SpinalNode<any>,
        runCache: RunCache
    ): Promise<Map<string, unknown>> {
        if (dag.blocks.length === 0) {
            return new Map();
        }

        const context: WorkflowExecutionContext = {
            workNode,
            inputRegisters: new Map(),
            blockOutputs: new Map(),
            execution: { ...this.getDefaultExecutionMetadata(), runCache },
        };

        await this.executor.executeDAG(dag, context);
        return context.inputRegisters;
    }

    private normalizeTriggerConfig(trigger: ITriggerConfigJSON): IResolvedTrigger {
        if (trigger.type === TRIGGER_TYPE.INTERVAL_TIME) {
            const interval =
                typeof trigger.intervalTimeMs === 'number'
                    ? trigger.intervalTimeMs
                    : typeof (trigger as any).value === 'number'
                        ? (trigger as any).value
                        : undefined;
            return {
                id: trigger.id,
                type: TRIGGER_TYPE.INTERVAL_TIME,
                intervalTimeMs: interval,
            };
        }

        if (trigger.type === TRIGGER_TYPE.CRON) {
            const cron =
                typeof trigger.cronExpression === 'string'
                    ? trigger.cronExpression
                    : typeof (trigger as any).value === 'string'
                        ? (trigger as any).value
                        : undefined;
            return {
                id: trigger.id,
                type: TRIGGER_TYPE.CRON,
                cronExpression: cron,
            };
        }

        const blockRef = typeof trigger.blockRef === 'string' && trigger.blockRef.trim() ? trigger.blockRef : undefined;
        return {
            id: trigger.id,
            type: TRIGGER_TYPE.COV,
            ...(blockRef ? { blockRef } : {}),
            inputRegister: trigger.inputRegister ?? blockRef,
            threshold: trigger.threshold,
        };
    }

    private getDefaultExecutionMetadata(): ExecutionMetadata {
        return {
            referenceTime: Date.now(),
        };
    }
}

/** The failure that kept a block from giving its value: its own, or the one it waited on, and so on. */
function rootFailure(
    failures: NonNullable<WorkflowExecutionContext['failures']>,
    blockId: string
): NonNullable<WorkflowExecutionContext['failures']>[number] | undefined {
    let failure = failures.find((f) => f.blockId === blockId);
    const seen = new Set<string>();
    while (failure?.reason === 'skipped' && failure.blockedBy && !seen.has(failure.blockedBy)) {
        seen.add(failure.blockedBy);
        const next = failures.find((f) => f.blockId === failure!.blockedBy);
        if (!next) break;
        failure = next;
    }
    return failure;
}

/** Why a block of a COV's blocks gave nothing, for the skip's reason. */
function describeFailure(failure: NonNullable<WorkflowExecutionContext['failures']>[number]): string {
    if (failure.reason === 'dryRun') return `"${failure.blockName}" writes or acts, and does not run while binding`;
    if (failure.reason === 'skipped') return `"${failure.blockName}" did not run: a block before it gave nothing`;
    if (failure.reason === 'error') return `"${failure.blockName}" failed: ${failure.error}`;
    return `"${failure.blockName}" did not run`;
}
