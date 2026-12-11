import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { TRIGGER_TYPE } from '../constants/analysisTrigger';
import { ITriggerConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import { AlgorithmRegistry } from '../algorithms/definitions/core';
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
    private readonly nodeManager;
    private readonly blockManager;
    private readonly executor;
    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry);
    /**
     * Stores trigger configurations on the analysis trigger node.
     * @param analysisNode - The analysis node
     * @param triggers - Array of trigger configurations
     */
    setTriggerConfig(analysisNode: SpinalNode<any>, triggers: ITriggerConfigJSON[]): Promise<void>;
    /**
     * Loads trigger configurations from the analysis trigger node.
     * @param analysisNode - The analysis node
     * @returns Array of resolved trigger configs
     */
    getTriggerConfig(analysisNode: SpinalNode<any>): Promise<IResolvedTrigger[]>;
    /**
     * Checks whether an analysis has a specific trigger type configured.
     */
    hasTriggerType(analysisNode: SpinalNode<any>, type: TRIGGER_TYPE): Promise<boolean>;
    /**
     * Resolves the input register models for COV binding, for every current work node, and
     * logs the work nodes it had to skip. Kept for callers that bind once; an organ that keeps
     * its binds in sync with new work nodes uses resolveCOVWorkNodes + resolveCOVBindings.
     *
     * @param analysisNode - The analysis node
     * @returns Array of COV binding results (one per work node and COV trigger)
     */
    resolveInputRegistersForBinding(analysisNode: SpinalNode<any>): Promise<ICOVBindingResult[]>;
    /**
     * The analysis's CURRENT work nodes: its anchor target run through the worknode resolver.
     * Cheap compared to resolveCOVBindings (no input workflow), so an organ can call it on every
     * sync to notice work nodes that appeared or disappeared since it bound them — e.g. tickets
     * created after the organ started.
     */
    resolveCOVWorkNodes(analysisNode: SpinalNode<any>): Promise<SpinalNode<any>[]>;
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
    resolveCOVBindings(analysisNode: SpinalNode<any>, workNodes?: SpinalNode<any>[]): Promise<ICOVBindingResolution>;
    /**
     * Binds the triggers that name a block, on one work node: runs the blocks they need (`cone`),
     * writing nothing — a block that writes or acts does not run, and what depends on it gets no
     * value — then takes the model of what each named block gave.
     */
    private bindBlockTriggers;
    private resolveWorkNodes;
    private executeInputWorkflow;
    private normalizeTriggerConfig;
    private getDefaultExecutionMetadata;
}
