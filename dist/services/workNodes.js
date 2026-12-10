"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toWorkNodes = exports.resolverOutputBlock = void 0;
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
const IWorkflowBlock_1 = require("../interfaces/IWorkflowBlock");
/**
 * The block of a worknode resolver whose output is the list of work nodes:
 * - the one its config names (`outputRef`, stored as the DAG's outputBlockId);
 * - else the block no other block depends on (as an input, an `after` or a parameter). A
 *   resolver saved with several such blocks and no `outputRef` (before 3.5.0, which refuses it)
 *   keeps running on the last of them in the order the analysis's config lists its blocks
 *   (getAnalyticDetails) — the order the graph holds them in, the same at every run.
 */
function resolverOutputBlock(dag) {
    if (dag.outputBlockId) {
        const named = dag.blocks.find((block) => block.id === dag.outputBlockId);
        if (!named) {
            throw new Error(`The work node resolver's output block (${dag.outputBlockId}) is not one of its blocks`);
        }
        return named;
    }
    const dependedOn = new Set();
    for (const block of dag.blocks) {
        for (const id of (0, IWorkflowBlock_1.blockDependencyIds)(block))
            dependedOn.add(id);
    }
    const leaves = dag.blocks.filter((block) => !dependedOn.has(block.id));
    if (leaves.length === 0) {
        throw new Error('No leaf block found in the work node resolver — all blocks are depended on (possible cycle?)');
    }
    return leaves[leaves.length - 1];
}
exports.resolverOutputBlock = resolverOutputBlock;
/**
 * The work nodes a work node resolver produced, from the output of its last block.
 *
 * - Lists are flattened: a FOREACH returns one result per element, so a resolver ending with a
 *   FOREACH over steps that reads their tickets gives a list of lists.
 * - A node appearing several times is kept once — otherwise it would run (and be bound) twice.
 * - Nothing (null / undefined, or null entries such as an IF without an "else" inside a FOREACH)
 *   means no work node — never the anchor node instead.
 * - Anything else that isn't a node is an error: every block that reads $node would fail on it.
 */
function toWorkNodes(output) {
    if (output === null || output === undefined)
        return [];
    const items = Array.isArray(output) ? output.flat(Infinity) : [output];
    const seen = new Set();
    const workNodes = [];
    for (const item of items) {
        if (item === null || item === undefined)
            continue;
        if (!item || typeof item.getId !== 'function') {
            throw new Error(`The work node resolver must output nodes (a node or a list of nodes), got ${(0, WorkflowExecutionService_1.describeValue)(item)}` +
                `${Array.isArray(output) ? ' in its list' : ''}`);
        }
        const id = item.getId().get();
        if (seen.has(id))
            continue;
        seen.add(id);
        workNodes.push(item);
    }
    return workNodes;
}
exports.toWorkNodes = toWorkNodes;
//# sourceMappingURL=workNodes.js.map