import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { IWorkflowBlock, IWorkflowDAG } from '../interfaces/IWorkflowBlock';
/**
 * The block of a worknode resolver whose output is the list of work nodes:
 * - the one its config names (`outputRef`, stored as the DAG's outputBlockId);
 * - else the block no other block depends on (as an input, an `after` or a parameter). A
 *   resolver saved with several such blocks and no `outputRef` (before 3.5.0, which refuses it)
 *   keeps running on the last of them in the order the analysis's config lists its blocks
 *   (getAnalyticDetails) — the order the graph holds them in, the same at every run.
 */
export declare function resolverOutputBlock(dag: IWorkflowDAG): IWorkflowBlock;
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
export declare function toWorkNodes(output: unknown): SpinalNode<any>[];
