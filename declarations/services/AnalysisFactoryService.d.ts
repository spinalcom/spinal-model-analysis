import { SpinalNode, SpinalGraph } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import { IAnalysisConfigJSON, IWorkflowConfigJSON, IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { AlgorithmRegistry } from '../algorithms/definitions/core';
import { IMacroConfigJSON, IMacroSignature } from '../interfaces/IMacroConfigJSON';
import { MacroCatalog } from './macroLibrary';
/** Whether any block of these workflows — those inside FOREACH / FILTER / IF included — is a MACRO block. */
export declare function callsMacros(...workflows: (IWorkflowConfigJSON | {
    blocks?: IBlockConfigJSON[];
} | undefined)[]): boolean;
/** The names of the macros the blocks call, those inside FOREACH / FILTER / IF included, each once. */
export declare function calledMacroNames(blocks: IBlockConfigJSON[] | undefined): string[];
/** What validateConfig takes besides the config. */
export interface ValidateOptions {
    /** The macros of the BOS, by name: MACRO blocks are checked against them. */
    macros?: MacroCatalog;
}
/** The refs of a workflow's blocks that no other block waits for — its last blocks. */
export declare function resolverLeaves(blocks: IBlockConfigJSON[]): string[];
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
    private readonly nodeManager;
    private readonly blockManager;
    /** The blocks a config is validated against: their names, parameters and choices. */
    private readonly registry;
    constructor(nodeManager: AnalyticNodeManagerService, blockManager: WorkflowBlockManagerService, registry?: AlgorithmRegistry);
    /**
     * Validates a JSON config without touching the database.
     * Returns an array of error messages. Empty array = valid config.
     *
     * Call this before createFromJSON to avoid partial writes on invalid configs.
     */
    validateConfig(config: IAnalysisConfigJSON, options?: ValidateOptions): string[];
    /**
     * Validates the optional concurrency config. Mode must be one of the known
     * strategies; for BOUNDED, an explicit limit (if given) must be a positive integer.
     */
    private validateConcurrency;
    /**
     * Creates a complete analysis from a JSON configuration.
     * Validates the config first — throws if invalid to prevent partial writes.
     *
     * @param config - The JSON analysis descriptor
     * @returns The created analysis SpinalNode
     */
    createFromJSON(config: IAnalysisConfigJSON, graph: SpinalGraph<any>, options?: {
        macros?: MacroCatalog;
    }): Promise<SpinalNode<any>>;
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
    updateFromJSON(analysisNode: SpinalNode<any>, config: IAnalysisConfigJSON): Promise<SpinalNode<any>>;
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
    patchAnalysis(analysisNode: SpinalNode<any>, patch: Partial<Pick<IAnalysisConfigJSON, 'analysisName' | 'description' | 'concurrency' | 'status' | 'errorPolicy' | 'reports'>>): Promise<SpinalNode<any>>;
    /** Sets name / description / concurrency / status / errorPolicy / reports on the analysis node. */
    private applyScalarConfig;
    /** Errors of a `reports` setting (IAnalysisConfigJSON.reports); [] when valid. */
    private validateReportSettings;
    /**
     * Best-effort undo of a create whose build failed: removes the partial analysis (its
     * anchor target is detached first, so the linked building node survives), plus the
     * context when this create made it and it is left empty. Cleanup failures are logged,
     * not thrown — the build error is the one the caller needs to see.
     */
    private rollbackCreate;
    /**
     * Captures an analysis as a config populateAnalysis can rebuild. getAnalyticDetails
     * exposes the anchor by server_id, but linkAnchorTarget resolves node ids through
     * SpinalGraphService — so the anchor is re-read here as a registered node id.
     */
    private snapshotAnalysis;
    /**
     * Rebuilds an analysis from a snapshot after a failed update. Best-effort: a failure here
     * is logged loudly (the analysis may be incomplete) but never masks the update error.
     */
    private restoreSnapshot;
    /**
     * Links the anchor target, builds the three workflow DAGs, and stores the
     * trigger configs from a config object onto an analysis node whose mandatory
     * sub-nodes already exist. Shared by createFromJSON and updateFromJSON.
     */
    private populateAnalysis;
    /**
     * The macros a config's MACRO blocks may call — those of the graph (or of the graph a node
     * hangs from). Undefined when the config calls none: nothing is read.
     */
    private macrosFor;
    /**
     * validateConfig, with the MACRO blocks checked against the macros of the graph (or of the
     * graph a node hangs from): what createFromJSON and updateFromJSON refuse.
     */
    validateConfigIn(config: IAnalysisConfigJSON, from: SpinalGraph<any> | SpinalNode<any>): Promise<string[]>;
    /**
     * Links the analysis anchor node to the target node in the database.
     */
    private linkAnchorTarget;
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
    private buildWorkflow;
    /**
     * Resolves the order-only dependencies (`after`) of each block to block IDs and
     * stores them. Order-only deps gate execution but pass no data, so — unlike inputs —
     * they add no graph edge and no input slot; they only widen the topological sort.
     */
    private wireAfter;
    /**
     * Resolves the blocks that give each block's parameters (`parameterInputs`) to block IDs and
     * stores them. Like `after`, they add no graph edge and no input slot: the block runs after
     * them and reads their outputs as parameter values.
     */
    private wireParameterInputs;
    /**
     * Resolves a single `after` ref to a block ID (or virtual ID for $node / itemRefs).
     * Virtual / parent IDs are always available before the block runs, so when they
     * fall outside the current DAG the topological sort simply skips them (a no-op).
     */
    private resolveOrderRef;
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
    private buildNestedContainers;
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
    private buildSubWorkflow;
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
    private routeExternalRefs;
    /**
     * Appends each container's recorded ordering deps to its inputBlockIds and draws the
     * matching same-scope edge. Runs after the scope's Phase 2, which (re)sets the container's
     * real inputs — appending here keeps slot 0 as the FOREACH collection / IF predicate, the
     * only slot those executors read, and keeps the deps from being overwritten.
     */
    private applyContainerDeps;
    /**
     * Adds to `externalRefs` the `after` and `parameterInputs` refs of these blocks that point to
     * an enclosing scope (not local, not an itemRef, not '$node') — they constrain the enclosing
     * order too.
     */
    private collectExternalAfterRefs;
    /**
     * Keeps, on a MACRO block's node, the macro it calls (by the macro node's id) and the names of
     * the macro inputs its inputs feed, in their order. A no-op for any other block.
     */
    private applyMacroCall;
    /**
     * Builds a macro's blocks under its body node, like a workflow of an analysis, and names the
     * body's output block (`outputRef`, else its one last block). The config must have passed
     * validateMacro. Returns the ids of the macros its blocks call.
     */
    buildMacroBody(bodyNode: SpinalNode<any>, contextNode: SpinalNode<any>, config: IMacroConfigJSON, macros: MacroCatalog): Promise<string[]>;
    /**
     * Checks a macro as a save would, without touching the graph: its name, its blocks (as the
     * blocks of a workflow, MACRO_INPUT and MACRO_PARAMETER accepted at their top level), its
     * inputs and parameters (named, each name once), its output, and that it does not end up
     * calling itself through the macros it calls. `macros` is the library it is saved in;
     * `replaces` is the name it has there when it is an update (it may be renamed).
     */
    validateMacro(config: IMacroConfigJSON, macros: MacroCatalog, options?: {
        replaces?: string;
    }): string[];
    /**
     * A library made of macro configs alone — a file of macros, the macros of an export bundle —
     * to check configs against without a graph. Each macro is checked as a save checks it, after
     * the macros it calls; `errors` name the macro each comes from. `base`: macros already known.
     */
    macroCatalogOf(configs: IMacroConfigJSON[], base?: MacroCatalog): {
        macros: MacroCatalog;
        errors: string[];
    };
    /** The macros from `from` to one of `targets` through `uses`, `from` first — or undefined when none leads there. */
    private pathToAny;
    /** The MACRO_INPUT and MACRO_PARAMETER blocks of a macro: each names what it declares, once. */
    private validateMacroInterface;
    /**
     * A macro's output: the block its `outputRef` names — a top-level block — or else the one
     * block no other block uses.
     */
    private validateMacroOutput;
    /**
     * What a macro looks like from outside (IMacroSignature), read from its config: its inputs and
     * parameters from its MACRO_INPUT / MACRO_PARAMETER blocks, the type of its output block,
     * whether one of its blocks writes, and the macros it calls. `macros` gives those of the macros
     * it calls. The config must have passed validateMacro.
     */
    macroSignature(config: IMacroConfigJSON, macros: MacroCatalog): IMacroSignature;
    /** Whether a block writes or acts outside — it does not run in an execution that writes nothing —, or calls a macro that does. */
    private blockWrites;
    /** A macro as a block's definition: what its MACRO block's parameters are checked against. */
    private macroAsDefinition;
    /**
     * Checks if a source ref matches any known FOREACH itemRef.
     * Returns the virtual ID if it matches, otherwise undefined.
     */
    private resolveItemRef;
    /**
     * Validates a workflow config (top-level: worknodeResolver, inputWorkflow, executionWorkflow).
     */
    private validateWorkflow;
    /**
     * What a block outputs, as far as the blocks it feeds are concerned: its algorithm's
     * outputType — but "any" for a FOREACH / FILTER / IF, whose output depends on what runs inside
     * (the builder gives their outputs no type either), and for an unknown algorithm. A MACRO
     * block outputs what its macro's output block does (`macros` says; "any" without it), a
     * MACRO_INPUT / MACRO_PARAMETER the type it declares.
     */
    outputTypeOf(block: IBlockConfigJSON, macros?: MacroCatalog): string;
    private isKnownFlowType;
    /**
     * Whether an output of type `source` can feed an input taking `targets`: the builder's rule
     * (areFlowTypesCompatible), with "any" and the types the catalog does not know accepted.
     */
    canFeed(source: string, targets: readonly string[]): boolean;
    /** The type a ref gives: the work node, an iteration element (unknown), or a block's output. */
    private typeOfRef;
    /**
     * Checks the inputs wired to a block against its algorithm's declaration, so that a block
     * cannot be saved with an input missing, one too many, or one the builder would refuse to
     * draw: every required input wired, no more inputs than declared unless the last one takes
     * several (variadic), and each wired output of a type the input takes.
     */
    private validateInputs;
    /**
     * The worknode resolver's output: the block its `outputRef` names — a block of the resolver,
     * not one inside a container — or else the one block no other block uses. Several such
     * blocks without an `outputRef` are refused: which one gives the work nodes would be a guess.
     */
    private validateResolverOutput;
    /**
     * Validates a single block definition.
     */
    private validateBlock;
    /**
     * Validates a block's parameters against its algorithm's declaration, so a mistake is refused
     * when the analytic is saved instead of failing — or being silently ignored — at every run:
     * an unknown parameter name, a required parameter left empty, a value outside the allowed
     * choices, text where a number or a boolean is expected.
     */
    private validateParameters;
    /**
     * Checks the static values of the parameters declared with a `format` (IAlgorithmParameter):
     * a regex that does not compile, bad regex flags, a GET_NODES_BY_PATH path that cannot be
     * read — refused at save, with the message the block would fail with at every run. A value
     * given by a block (parameterInputs) is checked when the block runs.
     */
    private validateParameterFormats;
    /**
     * Validates `parameterInputs`: an object of parameter name → ref, each parameter declared by
     * the block and not static-only (`dynamic: false`), each ref a block, an itemRef or '$node'.
     */
    private validateParameterInputs;
    /**
     * Validates a sub-workflow (FOREACH subWorkflow, IF thenWorkflow/elseWorkflow).
     * Sub-blocks can reference: local refs, parent refs, and known item refs.
     */
    private validateSubWorkflow;
    /**
     * Validates a MACRO block: the macro it names, its inputs wired by name (`macroInputs`) — each
     * one an input of the macro, fed by a ref of a type it takes, every required one wired — and
     * its parameters, checked against the macro's like any block's against its algorithm's. Without
     * a library (`scope.macros`), only what does not need the macro: its name and the refs.
     */
    private validateMacroCall;
    /**
     * Validates trigger configurations.
     */
    private validateTriggers;
    /**
     * What a COV trigger watches: `blockRef`, "$node" or a top-level block of the execution workflow
     * that gives a value that can be watched (an endpoint node, ENDPOINT_NODE_CURRENT_VALUE_MODEL,
     * GET_ATTRIBUTE_MODEL), and whose blocks before it write nothing — the organ runs them, writing
     * nothing, to get the value to bind. A register (`inputRegister`) is refused since 3.11.0.
     */
    private validateCOVTarget;
    /**
     * Stores trigger configurations as an attribute on the analysis trigger node.
     */
    private storeTriggerConfig;
}
