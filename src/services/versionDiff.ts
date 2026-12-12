import type { IAnalysisConfigJSON, IBlockConfigJSON, ITriggerConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import type {
    AnalysisVersionDiff,
    BlockChange,
    BlockFieldChange,
    SettingChange,
    TriggerChange,
    VersionChangeCounts,
} from '../interfaces/IAnalysisVersion';

/**
 * What changed between two definitions of an analysis: a pure function of two configs, as
 * getAnalyticDetails gives them. It says it the way a person reads a workflow — by block:
 *
 * - blocks are matched by ref, scope by scope (a workflow, the sub-workflow of a FOREACH / FILTER,
 *   the "then" and the "else" of an IF);
 * - a block whose ref alone changed is one `renamed` change, and the blocks that read it do not
 *   show as changed for naming it by its new ref;
 * - the order of the blocks is not a change: a workflow is a graph, run in dependency order;
 * - a block moved into (or out of) a container is a removal and an addition.
 *
 * Not compared: `status` (Active / Inactive is not part of a definition), `analysisId`,
 * `contextName`, and `anchorNodeId` — the anchor is compared by AnalysisVersionService, which
 * knows the nodes.
 */

const WORKFLOWS = ['worknodeResolver', 'inputWorkflow', 'executionWorkflow'] as const;
const SUB_WORKFLOWS = [
    { key: 'subWorkflow', step: undefined, outputField: 'outputRef' },
    { key: 'thenWorkflow', step: 'then', outputField: 'thenWorkflow.outputRef' },
    { key: 'elseWorkflow', step: 'else', outputField: 'elseWorkflow.outputRef' },
] as const;

/** The settings told first, in this order; any other top-level key of a config follows, by name. */
const SETTING_ORDER = ['analysisName', 'description', 'errorPolicy', 'concurrency', 'reports'];
const NOT_SETTINGS = new Set<string>(['analysisId', 'status', 'contextName', 'anchorNodeId', 'triggers', ...WORKFLOWS]);

/** The keys of a block compared one by one below; any other key is compared as a whole. */
const KNOWN_BLOCK_KEYS = new Set<string>([
    'ref', 'algorithmName', 'inputs', 'after', 'parameters', 'parameterInputs',
    'subWorkflow', 'thenWorkflow', 'elseWorkflow',
]);

type Renames = ReadonlyMap<string, string>;

/** Whether two JSON values hold the same thing — the keys of an object in any order. */
export function isSameValue(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((item, index) => isSameValue(item, b[index]));
    }
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left).filter((key) => left[key] !== undefined);
    const otherKeys = Object.keys(right).filter((key) => right[key] !== undefined);
    return keys.length === otherKeys.length && keys.every((key) => isSameValue(left[key], right[key]));
}

/** `{ field, before, after }` without the side that has no value. */
function change<T extends { field: string }>(field: string, before: unknown, after: unknown): T {
    return {
        field,
        ...(before !== undefined ? { before } : {}),
        ...(after !== undefined ? { after } : {}),
    } as unknown as T;
}

const renamed = (ref: string, renames: Renames): string => renames.get(ref) ?? ref;

/** The block without the blocks of its sub-workflows: those are listed on their own. */
function withoutInnerBlocks(block: IBlockConfigJSON): IBlockConfigJSON {
    const copy: any = { ...block };
    for (const { key } of SUB_WORKFLOWS) {
        const sub = (block as any)[key];
        if (sub) copy[key] = sub.outputRef !== undefined ? { outputRef: sub.outputRef } : {};
    }
    return copy;
}

/**
 * Compares the blocks of one scope, and what is inside them. `renames` are the blocks renamed in
 * the scopes around (old ref → new ref). Returns the renames of this scope added to those.
 */
function diffScope(
    before: IBlockConfigJSON[],
    after: IBlockConfigJSON[],
    path: string[],
    outerRenames: Renames,
    out: BlockChange[]
): Renames {
    const beforeByRef = new Map(before.map((block) => [block.ref, block]));
    const afterRefs = new Set(after.map((block) => block.ref));
    const gone = before.filter((block) => !afterRefs.has(block.ref));

    // A block that left and one that came, alike but for their ref, are one block renamed.
    const renamedFrom = new Map<IBlockConfigJSON, IBlockConfigJSON>();
    const paired = new Set<IBlockConfigJSON>();
    for (const block of after) {
        if (beforeByRef.has(block.ref)) continue;
        const previous = gone.find(
            (candidate) =>
                !paired.has(candidate) &&
                candidate.algorithmName === block.algorithmName &&
                isSameValue(candidate.parameters ?? {}, block.parameters ?? {}) &&
                isSameValue(candidate.parameterInputs ?? {}, block.parameterInputs ?? {}) &&
                (candidate.inputs?.length ?? 0) === (block.inputs?.length ?? 0)
        );
        if (previous) {
            paired.add(previous);
            renamedFrom.set(block, previous);
        }
    }
    const renames = new Map(outerRenames);
    for (const [block, previous] of renamedFrom) renames.set(previous.ref, block.ref);

    for (const block of after) {
        const same = beforeByRef.get(block.ref);
        const previous = same ?? renamedFrom.get(block);
        if (!previous) {
            out.push({ kind: 'added', path, ref: block.ref, algorithmName: block.algorithmName, block: withoutInnerBlocks(block) });
            diffInside(undefined, block, path, renames, out, undefined);
            continue;
        }
        const fields: BlockFieldChange[] = [];
        const entry: BlockChange = same
            ? { kind: 'changed', path, ref: block.ref, algorithmName: block.algorithmName, fields }
            : { kind: 'renamed', path, ref: block.ref, previousRef: previous.ref, algorithmName: block.algorithmName, fields };
        compareBlock(previous, block, renames, fields);
        // Listed before what is inside it; its sub-workflows' outputRef come once those are compared.
        out.push(entry);
        diffInside(previous, block, path, renames, out, fields);
    }
    for (const block of gone) {
        if (paired.has(block)) continue;
        out.push({ kind: 'removed', path, ref: block.ref, algorithmName: block.algorithmName, block: withoutInnerBlocks(block) });
        diffInside(block, undefined, path, renames, out, undefined);
    }
    return renames;
}

/** The fields of a block that differ, its sub-workflows apart. */
function compareBlock(before: IBlockConfigJSON, after: IBlockConfigJSON, renames: Renames, fields: BlockFieldChange[]): void {
    if (before.algorithmName !== after.algorithmName) fields.push(change('algorithmName', before.algorithmName, after.algorithmName));

    const inputsBefore = (before.inputs ?? []).map((ref) => renamed(ref, renames));
    const inputsAfter = after.inputs ?? [];
    if (!isSameValue(inputsBefore, inputsAfter)) fields.push(change('inputs', before.inputs ?? [], inputsAfter));

    // "Runs after" is a set: its order says nothing.
    const afterBefore = [...(before.after ?? [])].map((ref) => renamed(ref, renames)).sort();
    const afterAfter = [...(after.after ?? [])].sort();
    if (!isSameValue(afterBefore, afterAfter)) fields.push(change('after', before.after ?? [], after.after ?? []));

    for (const name of unionOfKeys(before.parameters, after.parameters)) {
        const was = before.parameters?.[name];
        const is = after.parameters?.[name];
        if (!isSameValue(was, is)) fields.push(change(`parameters.${name}`, was, is));
    }
    for (const name of unionOfKeys(before.parameterInputs, after.parameterInputs)) {
        const was = before.parameterInputs?.[name];
        const is = after.parameterInputs?.[name];
        if ((was === undefined ? undefined : renamed(was, renames)) !== is) fields.push(change(`parameterInputs.${name}`, was, is));
    }
    for (const key of unionOfKeys(before as any, after as any)) {
        if (KNOWN_BLOCK_KEYS.has(key)) continue;
        const was = (before as any)[key];
        const is = (after as any)[key];
        if (!isSameValue(was, is)) fields.push(change(key, was, is));
    }
}

/** Compares what is inside a block: its sub-workflow, or its "then" and "else". */
function diffInside(
    before: IBlockConfigJSON | undefined,
    after: IBlockConfigJSON | undefined,
    path: string[],
    renames: Renames,
    out: BlockChange[],
    fields: BlockFieldChange[] | undefined
): void {
    const ref = (after ?? before)!.ref;
    for (const { key, step, outputField } of SUB_WORKFLOWS) {
        const was = (before as any)?.[key] as { blocks?: IBlockConfigJSON[]; outputRef?: string } | undefined;
        const is = (after as any)?.[key] as { blocks?: IBlockConfigJSON[]; outputRef?: string } | undefined;
        if (!was && !is) continue;
        const inner = diffScope(was?.blocks ?? [], is?.blocks ?? [], step ? [...path, ref, step] : [...path, ref], renames, out);
        if (!fields) continue;
        const outputBefore = was?.outputRef === undefined ? undefined : renamed(was.outputRef, inner);
        if (outputBefore !== is?.outputRef) fields.push(change(outputField, was?.outputRef, is?.outputRef));
    }
}

function unionOfKeys(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined): string[] {
    const keys = [...Object.keys(a ?? {})];
    for (const key of Object.keys(b ?? {})) if (!keys.includes(key)) keys.push(key);
    return keys;
}

/** The triggers that differ: matched by id when they have one, else by their place among those without. */
function diffTriggers(
    before: ITriggerConfigJSON[],
    after: ITriggerConfigJSON[],
    executionRenames: Renames
): TriggerChange[] {
    // A COV trigger names the block it watches: renamed with it, it did not change.
    const carried = (trigger: ITriggerConfigJSON): ITriggerConfigJSON => ({
        ...trigger,
        ...(trigger.blockRef !== undefined ? { blockRef: renamed(trigger.blockRef, executionRenames) } : {}),
        ...(trigger.inputRegister !== undefined ? { inputRegister: renamed(trigger.inputRegister, executionRenames) } : {}),
    });
    const changes: TriggerChange[] = [];
    const hasId = (trigger: ITriggerConfigJSON) => trigger.id !== undefined && trigger.id !== '';
    const beforeById = new Map(before.filter(hasId).map((trigger) => [trigger.id as string, trigger]));
    const anonymousBefore = before.filter((trigger) => !hasId(trigger));
    const anonymousAfter = after.filter((trigger) => !hasId(trigger));
    const seen = new Set<string>();
    let anonymous = 0;
    for (const trigger of after) {
        const previous = hasId(trigger) ? beforeById.get(trigger.id as string) : anonymousBefore[anonymous++];
        if (hasId(trigger)) seen.add(trigger.id as string);
        if (!previous) {
            changes.push({ kind: 'added', ...(hasId(trigger) ? { id: trigger.id } : {}), after: trigger });
        } else if (!isSameValue(carried(previous), trigger)) {
            changes.push({ kind: 'changed', ...(hasId(trigger) ? { id: trigger.id } : {}), before: previous, after: trigger });
        }
    }
    for (const trigger of before) {
        if (hasId(trigger) ? !seen.has(trigger.id as string) : false) changes.push({ kind: 'removed', id: trigger.id, before: trigger });
    }
    for (const trigger of anonymousBefore.slice(anonymousAfter.length)) changes.push({ kind: 'removed', before: trigger });
    return changes;
}

/** What changed from one definition of an analysis to another (see the file's header). */
export function diffAnalysisConfigs(before: IAnalysisConfigJSON, after: IAnalysisConfigJSON): AnalysisVersionDiff {
    const blocks: BlockChange[] = [];
    const topRenames: Record<string, Renames> = {};
    for (const workflow of WORKFLOWS) {
        topRenames[workflow] = diffScope(before[workflow]?.blocks ?? [], after[workflow]?.blocks ?? [], [workflow], new Map(), blocks);
    }
    // A block that only kept its place in the list of what was compared, with nothing to tell.
    const told = blocks.filter((entry) => entry.kind !== 'changed' || (entry.fields?.length ?? 0) > 0);
    for (const entry of told) if (entry.fields && entry.fields.length === 0) delete entry.fields;

    const settings: SettingChange[] = [];
    const left = before as unknown as Record<string, unknown>;
    const right = after as unknown as Record<string, unknown>;
    const others = unionOfKeys(left, right).filter((key) => !NOT_SETTINGS.has(key) && !SETTING_ORDER.includes(key)).sort();
    for (const field of [...SETTING_ORDER, ...others]) {
        if (!isSameValue(left[field], right[field])) settings.push(change(field, left[field], right[field]));
    }
    // The resolver's output block: the same block under a new name is no change.
    const outputBefore = before.worknodeResolver?.outputRef;
    const outputAfter = after.worknodeResolver?.outputRef;
    if ((outputBefore === undefined ? undefined : renamed(outputBefore, topRenames.worknodeResolver)) !== outputAfter) {
        settings.push(change('worknodeResolver.outputRef', outputBefore, outputAfter));
    }

    const triggers = diffTriggers(before.triggers ?? [], after.triggers ?? [], topRenames.executionWorkflow);
    const counts = countChanges(settings, triggers, told);
    return { identical: settings.length + triggers.length + told.length === 0, counts, settings, triggers, blocks: told };
}

export function countChanges(settings: SettingChange[], triggers: TriggerChange[], blocks: BlockChange[]): VersionChangeCounts {
    const count = (kind: BlockChange['kind']) => blocks.filter((entry) => entry.kind === kind).length;
    return {
        settings: settings.length,
        triggers: triggers.length,
        blocksAdded: count('added'),
        blocksRemoved: count('removed'),
        blocksChanged: count('changed'),
        blocksRenamed: count('renamed'),
    };
}
