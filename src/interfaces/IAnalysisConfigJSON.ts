/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * JSON-serializable descriptor for creating a complete analysis from a single object.
 * This is the input format accepted by AnalysisFactoryService.createFromJSON().
 *
 * Example:
 * ```json
 * {
 *   "contextName": "MyContext",
 *   "analysisName": "Temperature Monitor",
 *   "description": "Monitors temperature on all child sensors",
 *   "anchorNodeId": "abc-123-def",
 *   "worknodeResolver": {
 *     "blocks": [
 *       { "ref": "kids",  "algorithmName": "GET_NODE_CHILDREN", "inputs": ["$node"], "parameters": { "regex": "hasSensor" } }
 *     ]
 *   },
 *   "executionWorkflow": {
 *     "blocks": [
 *       { "ref": "ep",    "algorithmName": "GET_NODE_CHILD", "inputs": ["$node"], "parameters": { "regex": "hasBmsEndpoint", "filterProperty": "name", "regexFilter": "Température" } },
 *       { "ref": "value", "algorithmName": "ENDPOINT_NODE_CURRENT_VALUE", "inputs": ["ep"] },
 *       { "ref": "hot",   "algorithmName": "GREATER_THAN", "inputs": ["value"], "parameters": { "threshold": 26 } }
 *     ]
 *   },
 *   "triggers": [{ "type": "COV", "blockRef": "ep", "threshold": 0.5 }]
 * }
 * ```
 */
export interface IAnalysisConfigJSON {
    /** Name of the analysis context (created if it doesn't exist) */
    contextName: string;

    /** Name for the analysis node */
    analysisName: string;

    /**
     * Server id of the analysis node (analysisNode._server_id). In modern BOS this is stable
     * per-node across processes, so it's the key organ-analysis assignment matches on and what
     * the rest of the api-server loads nodes by.
     */
    analysisId?: number;

    /** Optional description */
    description?: string;

    /**
     * The SpinalNode server_id or ID of the node to link as the anchor target.
     * This is the starting node that the worknode resolver will operate on.
     * If the static ID is provided, make sure SpinalGraphService added it
     */
    anchorNodeId?: string;

    /** Worknode resolver workflow (optional — if omitted, defaults to working on anchor itself) */
    worknodeResolver?: IWorkflowConfigJSON;

    /**
     * Deprecated since 3.11.0: refused at save when it has blocks. The blocks of an analysis saved
     * before still run, before the execution workflow; the migration check moves them into it.
     */
    inputWorkflow?: IWorkflowConfigJSON;

    /** Execution workflow (optional — if omitted, nothing is executed) */
    executionWorkflow?: IWorkflowConfigJSON;

    /** Trigger configurations (optional — defines how the analysis is started) */
    triggers?: ITriggerConfigJSON[];

    /**
     * How the resolved work nodes are dispatched per execution (optional).
     * Defaults to BOUNDED parallel with a limit of 10 when omitted.
     */
    concurrency?: IConcurrencyConfig;

    /**
     * Lifecycle status of the analysis (optional). Controls whether the analysis
     * organ starts its triggers / does COV binding for this analysis.
     * - `Active`   — the organ runs it (starts triggers, binds COVs).
     * - `Inactive` — the organ leaves it parked (stored but not running).
     * Defaults to `Inactive` when omitted, so analytics can be seeded into the
     * database without running until explicitly activated.
     */
    status?: AnalysisStatus;

    /**
     * How a block failure is handled within a work node's workflow (optional).
     * - `continue` (default) — fault-isolated: the failed block and everything that
     *   transitively depends on it are skipped, but independent branches keep running.
     *   The execution reports per-block failures instead of aborting the whole analysis.
     * - `stop` — fail-fast: the first block error aborts the entire workflow for that
     *   work node (the historical behavior).
     * The worknode resolver always runs fail-fast regardless of this setting.
     */
    errorPolicy?: ErrorPolicy;

    /**
     * Which execution reports are kept, to be read later (optional): the last `keep` runs and
     * the last `keepFailed` runs that did not fully succeed — 5 and 5 when omitted. `detailed`
     * also keeps, for the organ's runs, what the blocks inside FOREACH / FILTER / IF gave.
     * See AnalysisReportService.
     */
    reports?: IReportSettings;
}

/** Which execution reports an analysis keeps (IAnalysisConfigJSON.reports). */
export interface IReportSettings {
    /** The last runs kept, whatever their outcome. 0 to 50; default 5. */
    keep?: number;
    /** The last runs kept among those in error or partial. 0 to 50; default 5. */
    keepFailed?: number;
    /**
     * Keep, for the organ's runs too, what the blocks inside FOREACH / FILTER / IF gave at each
     * iteration (it costs memory during the run). « Simuler » always reports it. Default false.
     */
    detailed?: boolean;
}

/**
 * How a block failure propagates within a work node's workflow.
 *
 * - `continue` — isolate the failure to the failed block's downstream cone; independent
 *   branches still run. The right default for multi-output analytics.
 * - `stop`     — abort the whole workflow on the first block error.
 */
export type ErrorPolicy = 'stop' | 'continue';

/**
 * Lifecycle status of an analysis, gating whether the analysis organ runs it.
 *
 * - `Active`   — the organ starts its triggers and performs COV binding.
 * - `Inactive` — the organ ignores it; it sits in the database without running.
 */
export type AnalysisStatus = 'Active' | 'Inactive';

/**
 * Strategy for executing an analysis across its resolved work nodes.
 *
 * - `BOUNDED`    — run work nodes in parallel, but never more than `limit` at once.
 * - `FULL`       — run every work node in parallel at once (no cap). Fastest for
 *                  small sets; can spike external APIs / DB / memory on large sets.
 * - `SEQUENTIAL` — run one work node at a time (previous behavior). Predictable and
 *                  gentle on resources, but slow when blocks wait (DELAY, CURL, timeseries).
 */
export type ConcurrencyMode = 'BOUNDED' | 'FULL' | 'SEQUENTIAL';

/**
 * JSON descriptor for the work-node concurrency strategy of an analysis.
 */
export interface IConcurrencyConfig {
    /** Dispatch strategy. Defaults to `BOUNDED`. */
    mode: ConcurrencyMode;

    /**
     * For `BOUNDED` mode only: maximum number of work nodes executing in parallel.
     * Ignored for `FULL` and `SEQUENTIAL`. Must be a positive integer. Defaults to 10.
     */
    limit?: number;
}

/**
 * JSON descriptor for a single trigger configuration.
 */
export interface ITriggerConfigJSON {
    /** Optional user-defined trigger identifier (e.g., "Trigger1") */
    id?: string;

    /** The type of trigger */
    type: 'INTERVAL_TIME' | 'CRON' | 'COV';

    /**
     * For INTERVAL_TIME triggers only: interval in milliseconds.
     */
    intervalTimeMs?: number;

    /**
     * For CRON triggers only: cron expression string.
     */
    cronExpression?: string;

    /**
     * For COV triggers only: the block whose value is watched — the ref of a top-level block of the
     * executionWorkflow, or "$node" for the work node. It gives a bindable value: an endpoint node
     * (its current value is watched), ENDPOINT_NODE_CURRENT_VALUE_MODEL or GET_ATTRIBUTE_MODEL. To
     * bind, the organ runs only that block and the blocks it depends on, writing nothing.
     */
    blockRef?: string;

    /**
     * Deprecated since 3.11.0 (refused at save, see blockRef): for COV triggers, the input register
     * to bind on (e.g., I0). An analysis saved before still binds on it.
     */
    inputRegister?: string;

    /**
     * For COV triggers only: optional deadband/threshold.
     * Trigger fires when absolute change is strictly greater than this value.
     */
    threshold?: number;
}

/**
 * JSON descriptor for a single workflow DAG (used for worknodeResolver, inputWorkflow, executionWorkflow).
 */
export interface IWorkflowConfigJSON {
    blocks: IBlockConfigJSON[];

    /**
     * worknodeResolver only: the ref of the top-level block whose output is the list of work nodes,
     * as a sub-workflow names its own with `outputRef`. Needed when several blocks of the resolver
     * are used by no other block; without it, the one block that no other uses. Stored on the
     * resolver node (`outputBlockId`).
     */
    outputRef?: string;
}

/**
 * JSON descriptor for a single block within a workflow.
 *
 * Uses string `ref` references instead of SpinalNode IDs for inputs,
 * since IDs don't exist yet at definition time.
 */
export interface IBlockConfigJSON {
    /**
     * Local reference name for this block within the workflow definition.
     * Used by other blocks in their `inputs` array to reference this block's output.
     * Not stored in the graph — only used during the creation process.
     */
    ref: string;

    /** Algorithm name from the AlgorithmRegistry */
    algorithmName: string;

    /** Static parameters for the algorithm */
    parameters?: Record<string, unknown>;

    /**
     * Ordered list of refs this block depends on.
     * Position in the array = input slot index.
     * e.g., ["blockA", "blockB"] means inputs[0] = blockA output, inputs[1] = blockB output
     *
     * Special refs:
     * - '$node': references the implicit work node (anchor target / current work node)
     * - Any FOREACH itemRef name: references the iteration element of that FOREACH
     */
    inputs?: string[];

    /**
     * Order-only dependencies: refs of blocks that must run BEFORE this block,
     * without their output being passed in. Use this to sequence side-effecting
     * blocks that don't have a data dependency (e.g. run a READ after a DELAY that
     * doesn't feed it). Data dependencies in `inputs` already imply ordering — only
     * list a ref here when there is no data flow. Accepts the same refs as `inputs`.
     */
    after?: string[];

    /**
     * Parameters given by other blocks: parameter name → ref of the block (or itemRef, or
     * '$node') whose output is the parameter's value at each run. It wins over the static value
     * of `parameters`, which stays as the fallback when the output is null, undefined or blank.
     * The value is converted to the parameter's declared type (a number, true / false, a text)
     * and checked against its choices. Accepts the same refs as `inputs`, and orders the block
     * after its source like they do.
     *
     * e.g. `{ "processName": "Process of the row" }` on a CREATE_TICKET in a FOREACH over the
     * rows of an Excel file: each ticket lands in the process its row names.
     */
    parameterInputs?: Record<string, string>;

    /**
     * For FOREACH / FILTER blocks only.
     * The name by which the current iteration element is referenced inside the sub-workflow.
     * Sub-blocks use this name in their `inputs` array to access the element.
     * In nested FOREACH, each level defines its own itemRef, and inner sub-workflows
     * can reference any ancestor FOREACH's itemRef.
     *
     * e.g., itemRef: "equipment" → sub-blocks use "equipment" in their inputs
     */
    itemRef?: string;

    /**
     * For FOREACH / FILTER blocks only: how the iteration elements are dispatched.
     * Independent of the analysis-level `concurrency` (which spreads across work nodes).
     * Defaults to `SEQUENTIAL` (one element at a time — the historical behavior) when omitted,
     * so a FOREACH only runs in parallel when it explicitly opts in. Use `BOUNDED` (with a
     * `limit`) to cap in-flight iterations, or `FULL` for all at once. Results stay in input
     * order regardless of mode.
     */
    concurrency?: IConcurrencyConfig;

    /**
     * Deprecated since 3.11.0 (refused at save): registers the output as a named variable, read
     * with FETCH_INPUT_REGISTER. An analysis saved before still runs with it.
     */
    registerAs?: string;

    /** Optional display name (defaults to algorithmName) */
    name?: string;

    /**
     * For MACRO blocks only: the name of the macro the block calls (see IMacroConfigJSON). The
     * macro is defined once in the BOS; the block runs it as it is when the analysis runs.
     */
    macro?: string;

    /**
     * For MACRO blocks only: what feeds the macro's inputs, by input name → ref (a block, '$node'
     * or an itemRef, as in `inputs`). By name and not by position, so that a macro whose inputs are
     * reordered, or that gains an optional one, changes nothing for the blocks that call it. A
     * MACRO block has no `inputs`; the macro's parameters go in `parameters` / `parameterInputs`.
     */
    macroInputs?: Record<string, string>;

    /**
     * For FOREACH / FILTER blocks: defines the sub-workflow to execute per element.
     * Sub-blocks can reference the iteration element using the `itemRef` name.
     * For FILTER, the `outputRef` block must produce the boolean predicate that decides
     * whether the element is kept.
     */
    subWorkflow?: {
        blocks: IBlockConfigJSON[];
        /** The ref of the block whose output is the sub-workflow result */
        outputRef: string;
    };

    /**
     * For IF blocks: sub-workflow executed when predicate (inputs[0]) is true.
     * IF branches inherit the parent context, including all FOREACH itemRefs.
     */
    thenWorkflow?: {
        blocks: IBlockConfigJSON[];
        /** The ref of the block whose output becomes the IF block's output */
        outputRef: string;
    };

    /**
     * For IF blocks: sub-workflow executed when predicate (inputs[0]) is false.
     * If omitted and predicate is false, the IF block output is undefined.
     */
    elseWorkflow?: {
        blocks: IBlockConfigJSON[];
        /** The ref of the block whose output becomes the IF block's output */
        outputRef: string;
    };
}
