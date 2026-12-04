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
exports.describeValue = exports.foreachItemVirtualId = exports.FOREACH_ITEM_SUFFIX = exports.FOREACH_ITEM_PREFIX = exports.WORK_NODE_RESERVED_ID = void 0;
const core_1 = require("../algorithms/definitions/core");
const concurrency_1 = require("./concurrency");
const analysisWorkflowBlock_1 = require("../constants/analysisWorkflowBlock");
/**
 * Reserved block ID that is always pre-seeded in blockOutputs with the context work node.
 * Blocks that need the work node can reference this in their inputBlockIds.
 * In JSON configs, use the special ref '$node' which maps to this ID.
 */
exports.WORK_NODE_RESERVED_ID = '__WORK_NODE__';
/**
 * Prefix for virtual block IDs representing FOREACH iteration elements.
 * Each FOREACH's element is stored as `__ITEM_<itemRef>__` in blockOutputs.
 */
exports.FOREACH_ITEM_PREFIX = '__ITEM_';
exports.FOREACH_ITEM_SUFFIX = '__';
/**
 * Generates the virtual block ID for a FOREACH item ref.
 * Used in both the factory (to store in inputBlockIds) and the executor (to inject the element).
 */
function foreachItemVirtualId(itemRef) {
    return `${exports.FOREACH_ITEM_PREFIX}${itemRef}${exports.FOREACH_ITEM_SUFFIX}`;
}
exports.foreachItemVirtualId = foreachItemVirtualId;
/**
 * Produces a short, bounded description of a runtime value for error messages —
 * enough to diagnose type mismatches (e.g. a register holding a model instead of
 * a node) without dumping large objects.
 */
function describeValue(value) {
    var _a;
    if (value === null)
        return 'null';
    if (value === undefined)
        return 'undefined';
    if (Array.isArray(value))
        return `array(length=${value.length})`;
    const t = typeof value;
    if (t !== 'object')
        return `${t} ${JSON.stringify(value)}`;
    const ctor = (_a = value.constructor) === null || _a === void 0 ? void 0 : _a.name;
    return ctor ? `object<${ctor}>` : 'object';
}
exports.describeValue = describeValue;
/** Marks an Error as already carrying block context, so it isn't wrapped again as it bubbles up. */
const BLOCK_TAGGED = Symbol('blockTagged');
/**
 * DAG execution engine for workflow blocks.
 *
 * Before execution, the work node is pre-seeded in blockOutputs under
 * WORK_NODE_RESERVED_ID ('__WORK_NODE__'). Blocks that need the work node
 * reference this ID in their inputBlockIds (via '$node' in JSON configs).
 *
 * Executes blocks in topological order, resolving dependencies by reading
 * upstream block outputs. Handles special block types:
 * - FETCH_INPUT_REGISTER: reads a named variable from inputRegisters
 * - SET_INPUT_REGISTER: passes through and registers (via block.registerAs)
 * - FOREACH: iterates over an array, executing a sub-workflow per element.
 *   The element is injected under a virtual ID derived from the block's foreachItemRef.
 *   Nested FOREACH blocks propagate parent item refs to inner sub-contexts.
 * - IF: conditional branching, executes thenWorkflow or elseWorkflow based on predicate
 */
class WorkflowExecutionService {
    constructor(registry) {
        this.registry = registry;
    }
    // ─────────────────────────────────────────────────────
    //  PUBLIC API
    // ─────────────────────────────────────────────────────
    /**
     * Executes a workflow DAG within the given context.
     * Blocks are executed in topological order (dependencies first).
     *
     * The work node is automatically pre-seeded in blockOutputs under
     * WORK_NODE_RESERVED_ID, so any block can reference it as an input
     * without needing an explicit CURRENT_NODE block.
     *
     * @param dag - The in-memory workflow DAG
     * @param context - The execution context (workNode, registers, outputs)
     */
    executeDAG(dag, context) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            // Pre-seed the work node so blocks can reference it directly
            context.blockOutputs.set(exports.WORK_NODE_RESERVED_ID, context.workNode);
            const sorted = this.topologicalSort(dag.blocks);
            // 'stop' → fail-fast (abort on first error). 'continue' (default) → fault-isolated:
            // a failed block and its downstream cone are skipped, independent branches keep going.
            const stopOnError = ((_a = context.execution) === null || _a === void 0 ? void 0 : _a.errorPolicy) === 'stop';
            // Block ids that produced nothing in THIS dag — failed, skipped, or held back by a
            // replay — used to skip their dependents. Under 'stop' only replay hold-backs land here
            // (an error throws), so their dependents are skipped under either policy.
            const unavailableIds = new Set();
            for (const block of sorted) {
                // Skip a block whose input/order dependency (within this dag) produced nothing:
                // running it would just error on a missing input.
                const blockedBy = [...block.inputBlockIds, ...block.orderBlockIds]
                    .find((depId) => unavailableIds.has(depId));
                if (blockedBy !== undefined) {
                    unavailableIds.add(block.id);
                    this.recordFailure(context, block, { reason: 'skipped', blockedBy });
                    continue;
                }
                try {
                    const heldBack = yield this.executeBlock(block, context);
                    if (heldBack) {
                        unavailableIds.add(block.id);
                        this.recordFailure(context, block, { reason: 'replay', replay: heldBack });
                    }
                }
                catch (error) {
                    if (stopOnError)
                        throw error; // fail-fast (opt-in)
                    unavailableIds.add(block.id);
                    const message = error instanceof Error ? error.message : String(error);
                    this.recordFailure(context, block, { reason: 'error', error: message });
                    // A replay reports its errors in its result; 72 runs would flood the log.
                    if (!((_b = context.execution) === null || _b === void 0 ? void 0 : _b.replay)) {
                        console.error(`[Execution] ${message} — isolated; independent branches continue.`);
                    }
                }
            }
        });
    }
    /** Records a block failure/skip into the shared context sink (continue policy only). */
    recordFailure(context, block, detail) {
        if (!context.failures)
            return;
        context.failures.push(Object.assign({ blockId: block.id, blockName: block.name, algorithmName: block.algorithmName }, detail));
    }
    /**
     * Executes a DAG and returns the output of a specific block.
     * Useful for workflows that produce a single result (e.g., worknode resolver).
     */
    executeDAGAndGetOutput(dag, context, outputBlockId) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.executeDAG(dag, context);
            return context.blockOutputs.get(outputBlockId);
        });
    }
    // ─────────────────────────────────────────────────────
    //  BLOCK EXECUTION
    // ─────────────────────────────────────────────────────
    /** Runs one block. Returns what it does when a replay held it back (it did not run). */
    executeBlock(block, context) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                // Gather ordered inputs from upstream blocks
                const inputs = this.resolveInputs(block, context);
                // ── FETCH_INPUT_REGISTER (reads from inputRegisters) ──
                if (block.algorithmName === 'FETCH_INPUT_REGISTER') {
                    this.executeFetchInputRegister(block, context);
                    return;
                }
                // ── FOREACH / FILTER (iterate a sub-workflow over an array) ──
                if ((0, analysisWorkflowBlock_1.isIterationBlock)(block.algorithmName) && block.subWorkflow) {
                    yield this.executeIteration(block, inputs, context);
                    return;
                }
                // ── IF (conditional branching) ──
                if (block.algorithmName === 'IF' && (block.thenWorkflow || block.elseWorkflow)) {
                    yield this.executeIf(block, inputs, context);
                    return;
                }
                // ── Normal algorithm execution ──
                return yield this.executeNormalBlock(block, inputs, context);
            }
            catch (error) {
                // Already tagged by a nested block (FOREACH/IF sub-workflow) — let it bubble
                // up unchanged so the message points at the innermost failing block.
                if (error && error[BLOCK_TAGGED])
                    throw error;
                const baseMessage = error instanceof Error ? error.message : String(error);
                const tagged = new Error(`Block "${block.name}" (${block.algorithmName}): ${baseMessage}`);
                tagged[BLOCK_TAGGED] = true;
                throw tagged;
            }
        });
    }
    /**
     * Handles FETCH_INPUT_REGISTER: reads a named variable from inputRegisters.
     */
    executeFetchInputRegister(block, context) {
        const registerName = block.parameters['registerName'];
        if (!registerName) {
            throw new Error(`FETCH_INPUT_REGISTER block "${block.name}" is missing the registerName parameter`);
        }
        if (!context.inputRegisters.has(registerName)) {
            throw new Error(`Input register "${registerName}" not found (block: "${block.name}"). Available registers: ` +
                `[${[...context.inputRegisters.keys()].join(', ')}]`);
        }
        context.blockOutputs.set(block.id, context.inputRegisters.get(registerName));
    }
    /**
     * Handles FOREACH and FILTER: runs the sub-workflow once per element of the array input,
     * each time with the element injected under the virtual ID derived from foreachItemRef.
     * Ancestor item refs are propagated into the sub-context so nested sub-workflows can read
     * any enclosing element.
     *
     * - FOREACH collects each iteration's designated output into an array (index-aligned with
     *   the input).
     * - FILTER reads each iteration's output as a boolean predicate and outputs the subset of
     *   input elements for which it was `true`, in input order. A predicate that never got a
     *   value (its block failed under the `continue` policy — already recorded in the
     *   failures sink) drops the element; any other non-boolean is a wiring error.
     */
    executeIteration(block, inputs, context) {
        return __awaiter(this, void 0, void 0, function* () {
            const kind = block.algorithmName;
            if (!block.subWorkflow) {
                throw new Error(`${kind} block "${block.name}" has no subWorkflow defined`);
            }
            if (!block.foreachItemRef) {
                throw new Error(`${kind} block "${block.name}" is missing foreachItemRef`);
            }
            const inputArray = inputs[0];
            if (!Array.isArray(inputArray)) {
                throw new Error(`${kind} block "${block.name}" expects an array as its first input, ` +
                    `got ${typeof inputArray}`);
            }
            const itemVirtualId = foreachItemVirtualId(block.foreachItemRef);
            const subWorkflow = block.subWorkflow;
            const concurrency = (0, concurrency_1.normalizeForeachConcurrency)(block.foreachConcurrency);
            // Dispatch the iterations per the block's concurrency (default SEQUENTIAL). Each
            // iteration runs in its own sub-context — a COPY of the parent block outputs plus the
            // current element — so a sub-block can read blocks computed before this block (outer
            // refs) and any ancestor item (the same inheritance IF branches get), while iterations
            // stay isolated from each other and from the parent. Results come back in input order
            // regardless of mode.
            const results = yield (0, concurrency_1.runWithConcurrency)(inputArray, concurrency, (element) => __awaiter(this, void 0, void 0, function* () {
                const subContext = this.createSubContext(context);
                subContext.blockOutputs.set(itemVirtualId, element);
                yield this.executeDAG({ blocks: subWorkflow.blocks }, subContext);
                return subContext.blockOutputs.get(subWorkflow.outputBlockId);
            }));
            if (kind === 'FILTER') {
                const kept = [];
                results.forEach((predicate, index) => {
                    if (predicate === true) {
                        kept.push(inputArray[index]);
                    }
                    else if (predicate !== false && predicate !== undefined) {
                        throw new Error(`FILTER block "${block.name}" expects its sub-workflow output to be a boolean ` +
                            `predicate, got ${describeValue(predicate)} for element ${index}`);
                    }
                });
                context.blockOutputs.set(block.id, kept);
                return;
            }
            context.blockOutputs.set(block.id, results);
        });
    }
    /**
     * A child execution context for a sub-workflow: same work node and execution metadata,
     * a copy of the registers and block outputs (so the child reads everything computed so
     * far without leaking its own outputs upward), and the shared failures sink.
     */
    createSubContext(context) {
        return {
            workNode: context.workNode,
            inputRegisters: new Map(context.inputRegisters),
            blockOutputs: new Map(context.blockOutputs),
            execution: context.execution,
            failures: context.failures,
        };
    }
    /**
     * Handles IF: conditional branching with sub-workflows.
     *
     * inputs[0] = boolean predicate
     *
     * If predicate is true → executes thenWorkflow
     * If predicate is false → executes elseWorkflow (if defined, else output = undefined)
     *
     * IF sub-workflows inherit all parent block outputs (including FOREACH item refs),
     * so branches can reference any block computed before the IF block and any
     * ancestor FOREACH element.
     */
    executeIf(block, inputs, context) {
        return __awaiter(this, void 0, void 0, function* () {
            const predicate = inputs[0];
            if (typeof predicate !== 'boolean') {
                throw new Error(`IF block "${block.name}" expects a boolean as its first input, ` +
                    `got ${typeof predicate}`);
            }
            // Pick the branch to execute
            const branch = predicate ? block.thenWorkflow : block.elseWorkflow;
            if (!branch) {
                // No branch for this condition — output is undefined
                context.blockOutputs.set(block.id, undefined);
                return;
            }
            // Branches run once but usually need the surrounding context
            const subContext = this.createSubContext(context);
            // Execute the branch sub-workflow
            yield this.executeDAG({ blocks: branch.blocks }, subContext);
            // Collect the branch output
            const result = subContext.blockOutputs.get(branch.outputBlockId);
            context.blockOutputs.set(block.id, result);
        });
    }
    /**
     * Executes a normal (non-special) block by calling its algorithm from the registry.
     */
    executeNormalBlock(block, inputs, context) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const algorithm = this.registry.get(block.algorithmName);
            // Build the algorithm input:
            // - No inputs → empty array
            // - Single input → pass directly (algorithms expect single value or array)
            // - Multiple inputs → pass as array (algorithms like IF expect [payload, predicate])
            let algInput;
            if (inputs.length === 0) {
                algInput = [];
            }
            else if (inputs.length === 1) {
                algInput = inputs[0];
            }
            else {
                algInput = inputs;
            }
            // A replay never runs a block that changes the present or acts outside: decided here,
            // with the block's actual input (an HTTP command can be wired: a GET reads, a POST acts).
            if ((_a = context.execution) === null || _a === void 0 ? void 0 : _a.replay) {
                const behaviour = (0, core_1.replayBehaviourOf)(algorithm, block.parameters, algInput);
                if ((0, core_1.isHeldBackInReplay)(behaviour))
                    return behaviour;
            }
            // Build algorithm run context
            const algContext = {
                selfNode: context.workNode,
                execution: context.execution,
                inputCount: inputs.length,
                blockName: block.name,
            };
            let output;
            try {
                output = yield algorithm.run(algInput, block.parameters, algContext);
            }
            catch (error) {
                const baseMessage = error instanceof Error ? error.message : String(error);
                const tagged = new Error(`Block "${block.name}" (${block.algorithmName}): ${baseMessage} ` +
                    `[received input: ${describeValue(algInput)}]`);
                tagged[BLOCK_TAGGED] = true;
                throw tagged;
            }
            context.blockOutputs.set(block.id, output);
            // If the block registers its output as a named variable
            if (block.registerAs) {
                context.inputRegisters.set(block.registerAs, output);
            }
            return undefined;
        });
    }
    // ─────────────────────────────────────────────────────
    //  INPUT RESOLUTION
    // ─────────────────────────────────────────────────────
    /**
     * Resolves the ordered inputs for a block from previously computed block outputs.
     */
    resolveInputs(block, context) {
        return block.inputBlockIds.map((depId) => {
            if (!context.blockOutputs.has(depId)) {
                throw new Error(`Block "${block.name}" (${block.algorithmName}) depends on block "${depId}" ` +
                    'which has not been executed yet. Check for missing dependencies or cycles.');
            }
            return context.blockOutputs.get(depId);
        });
    }
    // ─────────────────────────────────────────────────────
    //  TOPOLOGICAL SORT
    // ─────────────────────────────────────────────────────
    /**
     * Topological sort of DAG blocks based on inputBlockIds dependencies.
     * Ensures that every block is executed after all of its dependencies.
     *
     * Uses iterative DFS with cycle detection.
     */
    topologicalSort(blocks) {
        const blockMap = new Map(blocks.map((b) => [b.id, b]));
        const visited = new Set();
        const inProgress = new Set(); // for cycle detection
        const sorted = [];
        const visit = (block) => {
            if (visited.has(block.id))
                return;
            if (inProgress.has(block.id)) {
                throw new Error(`Cycle detected in workflow DAG at block "${block.name}" (${block.algorithmName})`);
            }
            inProgress.add(block.id);
            // Visit all predecessors first: data inputs AND order-only deps (`after`).
            // Both constrain ordering; only inputBlockIds carry data (see resolveInputs).
            const predecessors = [...block.inputBlockIds, ...block.orderBlockIds];
            for (const depId of predecessors) {
                const dep = blockMap.get(depId);
                if (dep) {
                    visit(dep);
                }
                // If dep is not in blockMap, it may be from an outer scope (e.g., parent workflow)
                // or a virtual id ($node, FOREACH item) — both are already available, so skip.
            }
            inProgress.delete(block.id);
            visited.add(block.id);
            sorted.push(block);
        };
        for (const block of blocks) {
            visit(block);
        }
        return sorted;
    }
}
exports.default = WorkflowExecutionService;
//# sourceMappingURL=WorkflowExecutionService.js.map