/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalGraph, SpinalGraphService, SpinalNode } from 'spinal-env-viewer-graph-service';
import { AlgorithmRegistry, ExecutionMetadata } from '../algorithms/definitions/core';
import { IAnalysisConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisFactoryService, { ValidateOptions, callsMacros } from './AnalysisFactoryService';
import { loadMacroCatalog, processGraph } from './macroLibrary';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import AnalysisExecutionService, { AnalysisExecutionResult } from './AnalysisExecutionService';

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
export class AnalysisConfigError extends Error {
    public readonly errors: string[];

    constructor(errors: string[]) {
        super(`Invalid analysis config:\n${errors.map((error) => `  - ${error}`).join('\n')}`);
        this.name = 'AnalysisConfigError';
        this.errors = errors;
    }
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
    private readonly factory: AnalysisFactoryService;
    private readonly executions: AnalysisExecutionService;

    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry) {
        this.factory = new AnalysisFactoryService(nodeManager, new WorkflowBlockManagerService(), registry);
        this.executions = new AnalysisExecutionService(nodeManager, registry);
    }

    /**
     * What keeps this config from being simulated (or created): [] when it can run. Its MACRO
     * blocks are checked against the macros given — not at all without them.
     */
    public validate(config: IAnalysisConfigJSON, options: ValidateOptions = {}): string[] {
        return this.factory.validateConfig(prepare(config), options);
    }

    /**
     * Runs the config as a dry run on the building, without creating it. Throws an
     * AnalysisConfigError when the config is refused, an Error when there is no node to run on.
     */
    public async simulate(config: IAnalysisConfigJSON, options: SimulationOptions = {}): Promise<AnalysisExecutionResult> {
        const prepared = prepare(config);
        // The macros it calls are the building's: read where the run takes place, not in the
        // private graph the analysis is built in.
        const macros = callsMacros(prepared.worknodeResolver, prepared.inputWorkflow, prepared.executionWorkflow)
            ? await loadMacroCatalog(options.graph ?? processGraph() ?? options.anchorTarget ?? safeNode(config.anchorNodeId))
            : undefined;
        const errors = this.factory.validateConfig(prepared, { macros });
        if (errors.length) throw new AnalysisConfigError(errors);
        const anchorTarget = options.anchorTarget ?? findAnchorTarget(config.anchorNodeId);

        const graph = new SpinalGraph('analysis-simulation');
        try {
            const analysisNode = await this.factory.createFromJSON(prepared, graph, { macros });
            return await this.executions.executeAnalysis(analysisNode, {
                dryRun: true,
                anchorTarget,
                trace: options.trace ?? true,
                referenceTime: options.referenceTime,
            });
        } finally {
            await forgetPrivateNodes(graph);
        }
    }
}

/**
 * The config as it is built for a simulation: no anchor link (the target is given to the run),
 * no triggers (they do not change a run, and an unfinished one must not stop a simulation),
 * never Active, and a name and context even when the draft has none yet.
 */
function prepare(config: IAnalysisConfigJSON): IAnalysisConfigJSON {
    const raw = (config ?? {}) as IAnalysisConfigJSON & Record<string, unknown>;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { anchorNodeId, triggers, status, analysisId, reports, ...rest } = raw;
    return {
        ...rest,
        contextName: typeof raw.contextName === 'string' && raw.contextName.trim() ? raw.contextName : 'Simulation',
        analysisName: typeof raw.analysisName === 'string' && raw.analysisName.trim() ? raw.analysisName : 'Simulation',
        status: 'Inactive',
    };
}

/** The node of an id, when SpinalGraphService knows it. */
function safeNode(anchorNodeId: unknown): SpinalNode<any> | undefined {
    const id = anchorNodeId === undefined || anchorNodeId === null ? '' : String(anchorNodeId).trim();
    return id ? SpinalGraphService.getRealNode(id) : undefined;
}

function findAnchorTarget(anchorNodeId: unknown): SpinalNode<any> {
    const id = anchorNodeId === undefined || anchorNodeId === null ? '' : String(anchorNodeId).trim();
    if (!id) {
        throw new Error(
            'No node to run on: give the analysis its entity (anchorNodeId) — a simulation runs on the building\'s nodes.'
        );
    }
    const node = SpinalGraphService.getRealNode(id);
    if (!node) {
        throw new Error(`Node "${id}" (anchorNodeId) is not loaded: load it in SpinalGraphService before simulating.`);
    }
    return node;
}

/**
 * Takes the nodes of a private graph out of SpinalGraphService's index, where creating them put
 * them. Stops at any node that has a server id: such a node is the hub's, not the simulation's.
 */
async function forgetPrivateNodes(graph: SpinalGraph<any>): Promise<void> {
    const index: Record<string, unknown> = (SpinalGraphService as any).nodes ?? {};
    const infos: Record<string, unknown> | undefined = (SpinalGraphService as any).nodesInfo;
    const seen = new Set<SpinalNode<any>>();
    let generation: SpinalNode<any>[] = [];
    try {
        generation = await graph.getChildren();
    } catch {
        return;
    }
    while (generation.length) {
        const next: SpinalNode<any>[] = [];
        for (const node of generation) {
            if (!node || seen.has(node) || (node as any)._server_id) continue;
            seen.add(node);
            const id = node.getId?.()?.get?.();
            if (id) {
                if (index[id] === node) delete index[id];
                if (infos && infos[id]) delete infos[id];
            }
            try {
                next.push(...(await node.getChildren()));
            } catch {
                /* a relation that cannot be read holds nothing of ours */
            }
        }
        generation = next;
    }
}
