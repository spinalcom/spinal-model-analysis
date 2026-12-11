import { IWorkflowBlock } from '../interfaces/IWorkflowBlock';
import { IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';
/**
 * What a COV trigger watches (since 3.11.0): a block of the execution workflow, named by its ref
 * (`blockRef`), or the work node itself. To bind, the organ runs only that block and the blocks it
 * depends on, writing nothing, then binds the value it gives (see bindableModelOf).
 */
/** The `blockRef` that names the work node itself. */
export declare const COV_WORK_NODE_REF = "$node";
/**
 * The top-level blocks a block needs to run, itself included, in the order of `blocks` (the order
 * the run follows): its inputs, `after`s and parameter inputs, theirs, and so on — and, for a
 * container among them, the top-level blocks its sub-workflows read.
 */
export declare function upstreamBlocks(blocks: IWorkflowBlock[], targetId: string): IWorkflowBlock[];
/** The same, on a saved config's blocks (refs instead of ids): the refs of the blocks it needs, itself included. */
export declare function upstreamRefs(blocks: IBlockConfigJSON[], targetRef: string): IBlockConfigJSON[];
/** Every block of a list, those inside FOREACH / FILTER / IF included. */
export declare function allBlocks<T>(blocks: T[]): T[];
/**
 * The model a COV binds for what its block gave: an endpoint node's current value; a model given
 * as it is (ENDPOINT_NODE_CURRENT_VALUE_MODEL, GET_ATTRIBUTE_MODEL). Anything else gives the reason
 * it cannot be watched.
 */
export declare function bindableModelOf(value: unknown): Promise<{
    model: unknown;
} | {
    reason: string;
}>;
