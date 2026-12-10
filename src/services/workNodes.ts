/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { describeValue } from './WorkflowExecutionService';
import { IWorkflowBlock, IWorkflowDAG, blockDependencyIds } from '../interfaces/IWorkflowBlock';

/**
 * The block of a worknode resolver whose output is the list of work nodes:
 * - the one its config names (`outputRef`, stored as the DAG's outputBlockId);
 * - else the block no other block depends on (as an input, an `after` or a parameter). A
 *   resolver saved with several such blocks and no `outputRef` (before 3.5.0, which refuses it)
 *   keeps running on the last of them in the order the analysis's config lists its blocks
 *   (getAnalyticDetails) — the order the graph holds them in, the same at every run.
 */
export function resolverOutputBlock(dag: IWorkflowDAG): IWorkflowBlock {
  if (dag.outputBlockId) {
    const named = dag.blocks.find((block) => block.id === dag.outputBlockId);
    if (!named) {
      throw new Error(`The work node resolver's output block (${dag.outputBlockId}) is not one of its blocks`);
    }
    return named;
  }
  const dependedOn = new Set<string>();
  for (const block of dag.blocks) {
    for (const id of blockDependencyIds(block)) dependedOn.add(id);
  }
  const leaves = dag.blocks.filter((block) => !dependedOn.has(block.id));
  if (leaves.length === 0) {
    throw new Error('No leaf block found in the work node resolver — all blocks are depended on (possible cycle?)');
  }
  return leaves[leaves.length - 1];
}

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
export function toWorkNodes(output: unknown): SpinalNode<any>[] {
  if (output === null || output === undefined) return [];
  const items: unknown[] = Array.isArray(output) ? (output as unknown[]).flat(Infinity) : [output];

  const seen = new Set<string>();
  const workNodes: SpinalNode<any>[] = [];
  for (const item of items) {
    if (item === null || item === undefined) continue;
    if (!item || typeof (item as any).getId !== 'function') {
      throw new Error(
        `The work node resolver must output nodes (a node or a list of nodes), got ${describeValue(item)}` +
        `${Array.isArray(output) ? ' in its list' : ''}`
      );
    }
    const id: string = (item as SpinalNode<any>).getId().get();
    if (seen.has(id)) continue;
    seen.add(id);
    workNodes.push(item as SpinalNode<any>);
  }
  return workNodes;
}
