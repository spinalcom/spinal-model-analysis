/* eslint-disable @typescript-eslint/no-explicit-any */
import { IWorkflowBlock, blockDependencyIds } from '../interfaces/IWorkflowBlock';
import { IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';

/**
 * What a COV trigger watches (since 3.11.0): a block of the execution workflow, named by its ref
 * (`blockRef`), or the work node itself. To bind, the organ runs only that block and the blocks it
 * depends on, writing nothing, then binds the value it gives (see bindableModelOf).
 */

/** The `blockRef` that names the work node itself. */
export const COV_WORK_NODE_REF = '$node';

const subWorkflowsOf = <T extends { subWorkflow?: { blocks: T[] }; thenWorkflow?: { blocks: T[] }; elseWorkflow?: { blocks: T[] } }>(
  block: T
): T[][] => [block.subWorkflow, block.thenWorkflow, block.elseWorkflow].filter(Boolean).map((sub) => sub!.blocks ?? []);

/**
 * The top-level blocks a block needs to run, itself included, in the order of `blocks` (the order
 * the run follows): its inputs, `after`s and parameter inputs, theirs, and so on — and, for a
 * container among them, the top-level blocks its sub-workflows read.
 */
export function upstreamBlocks(blocks: IWorkflowBlock[], targetId: string): IWorkflowBlock[] {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const needed = new Set<string>();
  const visit = (id: string) => {
    const block = byId.get(id);
    if (!block || needed.has(id)) return;
    needed.add(id);
    const read = (inner: IWorkflowBlock) => {
      for (const dependency of blockDependencyIds(inner)) visit(dependency);
      for (const sub of subWorkflowsOf(inner)) sub.forEach(read);
    };
    read(block);
  };
  visit(targetId);
  return blocks.filter((block) => needed.has(block.id));
}

/** The same, on a saved config's blocks (refs instead of ids): the refs of the blocks it needs, itself included. */
export function upstreamRefs(blocks: IBlockConfigJSON[], targetRef: string): IBlockConfigJSON[] {
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  const needed = new Set<string>();
  const dependencies = (block: IBlockConfigJSON): string[] => [
    ...(Array.isArray(block.inputs) ? block.inputs : []),
    // A MACRO block's inputs, wired by name.
    ...(block.macroInputs && typeof block.macroInputs === 'object'
      ? Object.values(block.macroInputs).filter((ref): ref is string => typeof ref === 'string')
      : []),
    ...(Array.isArray(block.after) ? block.after : []),
    ...Object.values(block.parameterInputs ?? {}).filter((ref): ref is string => typeof ref === 'string'),
  ];
  const visit = (ref: string) => {
    const block = byRef.get(ref);
    if (!block || needed.has(ref)) return;
    needed.add(ref);
    const read = (inner: IBlockConfigJSON) => {
      for (const dependency of dependencies(inner)) visit(dependency);
      for (const sub of subWorkflowsOf(inner as any) as IBlockConfigJSON[][]) sub.forEach(read);
    };
    read(block);
  };
  visit(targetRef);
  return blocks.filter((block) => needed.has(block.ref));
}

/** Every block of a list, those inside FOREACH / FILTER / IF included. */
export function allBlocks<T>(blocks: T[]): T[] {
  const out: T[] = [];
  const walk = (list: T[]) => {
    for (const block of list ?? []) {
      out.push(block);
      for (const sub of subWorkflowsOf(block as any)) walk(sub as T[]);
    }
  };
  walk(blocks);
  return out;
}

const isNode = (value: unknown): boolean =>
  !!value && typeof value === 'object' && typeof (value as any).getId === 'function' && 'info' in (value as any);

const isBindable = (value: unknown): boolean =>
  !!value && typeof value === 'object' && typeof (value as any).bind === 'function';

/**
 * The model a COV binds for what its block gave: an endpoint node's current value; a model given
 * as it is (ENDPOINT_NODE_CURRENT_VALUE_MODEL, GET_ATTRIBUTE_MODEL). Anything else gives the reason
 * it cannot be watched.
 */
export async function bindableModelOf(value: unknown): Promise<{ model: unknown } | { reason: string }> {
  if (value === undefined || value === null) return { reason: 'the block gave nothing' };
  if (isNode(value)) {
    const element = await (value as any).element?.load?.();
    const currentValue = element?.currentValue;
    if (isBindable(currentValue)) return { model: currentValue };
    return {
      reason: 'the block gives a node that is not an endpoint (no current value): name the block that gives the ' +
        'endpoint, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL',
    };
  }
  if (isBindable(value)) return { model: value };
  return {
    reason: `the block gives ${Array.isArray(value) ? 'a list' : `a ${typeof value}`}, not a value that can be watched: ` +
      'name the block that gives the endpoint node, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL',
  };
}
