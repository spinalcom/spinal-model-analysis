import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import { AlgorithmRegistry, ExecutionMetadata } from '../algorithms/definitions/core';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import { ValidateOptions } from './AnalysisFactoryService';
import { AnalysisExecutionResult } from './AnalysisExecutionService';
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
export declare class AnalysisConfigError extends Error {
    readonly errors: string[];
    constructor(errors: string[]);
}
export interface SimulationOptions {
    /** The node to run on — the anchor's target. Default: the node of config.anchorNodeId in SpinalGraphService. */
    anchorTarget?: SpinalNode<any>;
    /** What to keep of the FOREACH / FILTER / IF runs (ExecutionMetadata.trace). Default: true. */
    trace?: ExecutionMetadata['trace'];
    /** The time the analysis runs as. Default: now. */
    referenceTime?: number;
    /**
     * The graph whose macros the config's MACRO blocks call (the building's). Default: the
     * process's graph (SpinalGraphService.getGraph), else the graphs the node to run on hangs from.
     */
    graph?: SpinalGraph<any>;
}
export default class AnalysisSimulationService {
    private readonly factory;
    private readonly executions;
    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry);
    /**
     * What keeps this config from being simulated (or created): [] when it can run. Its MACRO
     * blocks are checked against the macros given — not at all without them.
     */
    validate(config: IAnalysisConfigJSON, options?: ValidateOptions): string[];
    /**
     * Runs the config as a dry run on the building, without creating it. Throws an
     * AnalysisConfigError when the config is refused, an Error when there is no node to run on.
     */
    simulate(config: IAnalysisConfigJSON, options?: SimulationOptions): Promise<AnalysisExecutionResult>;
}
