/* eslint-disable @typescript-eslint/no-explicit-any */
import { IAnalysisConfigJSON, IBlockConfigJSON } from '../interfaces/IAnalysisConfigJSON';
import { COV_WORK_NODE_REF } from './covTarget';

/**
 * The migration of an analysis saved with an input workflow and registers (before 3.11.0) to one
 * execution workflow with direct links, its COV triggers naming a block (`blockRef`):
 *
 * - the input workflow's blocks go first in the execution workflow — the run takes the blocks in
 *   that order, so they still run before the others (a ref the execution workflow already has is
 *   renamed);
 * - a FETCH_INPUT_REGISTER is replaced by a link from what the register held: the block with
 *   `registerAs`, or the value a SET_INPUT_REGISTER passed on;
 * - a SET_INPUT_REGISTER (it passes its input on) is replaced by its input, and `registerAs` goes;
 * - a COV trigger on a register names the block that gave it (`blockRef`);
 * - GET_EXECUTION_TRIGGER_INPUT_REGISTER becomes GET_EXECUTION_TRIGGER_BLOCK.
 *
 * What cannot be moved this way is left as it is (a register set inside a FOREACH / FILTER / IF and
 * read after it, one set in several places, a read of a register nothing sets): the save keeps
 * refusing it, and a person decides.
 */

export type RegisterFixKind =
    | 'mergeInputWorkflow'
    | 'renameRef'
    | 'registerToLink'
    | 'removeRegister'
    | 'covBlockRef'
    | 'triggerBlockAlgorithm';

export type RegisterFix = (
    path: string,
    kind: RegisterFixKind,
    effect: 'none' | 'check',
    text: { en: string; fr: string }
) => void;

const TEXTS = {
    merge: (count: number) => ({
        en: `the input workflow's ${count} block(s) go first in the execution workflow: they still run before the others`,
        fr: `les ${count} bloc(s) du workflow d'entrée passent en tête du workflow d'exécution : ils tournent toujours avant les autres`,
    }),
    renameRef: (from: string, to: string) => ({
        en: `block "${from}" renamed "${to}": the execution workflow already has a block "${from}"`,
        fr: `bloc « ${from} » renommé « ${to} » : le workflow d'exécution a déjà un bloc « ${from} »`,
    }),
    fetchToLink: (ref: string, register: string, source: string) => ({
        en: `"${ref}" (reads register ${register}) removed: the blocks that used it are linked to "${source}"`,
        fr: `« ${ref} » (lecture du registre ${register}) retiré : les blocs qui s'en servaient sont reliés à « ${source} »`,
    }),
    setRemoved: (ref: string, register: string, source: string) => ({
        en: `"${ref}" (sets register ${register}) removed: it passed "${source}" on, the blocks that used it are linked to "${source}"`,
        fr: `« ${ref} » (affectation du registre ${register}) retiré : il transmettait « ${source} », les blocs qui s'en servaient sont reliés à « ${source} »`,
    }),
    registerAsRemoved: (ref: string, register: string) => ({
        en: `"registerAs": "${register}" removed from "${ref}": nothing reads registers any more`,
        fr: `« registerAs » ${register} retiré de « ${ref} » : plus rien ne lit de registre`,
    }),
    covBlockRef: (register: string, block: string) => ({
        en: block === COV_WORK_NODE_REF
            ? `the COV trigger watches the work node itself ("blockRef": "$node") instead of register ${register}`
            : `the COV trigger watches block "${block}" ("blockRef") instead of register ${register}: the same value`,
        fr: block === COV_WORK_NODE_REF
            ? `le déclencheur COV surveille le nœud de travail lui-même (« blockRef » : « $node ») au lieu du registre ${register}`
            : `le déclencheur COV surveille le bloc « ${block} » (« blockRef ») au lieu du registre ${register} : la même valeur`,
    }),
    triggerBlock: (ref: string) => ({
        en: `"${ref}": GET_EXECUTION_TRIGGER_INPUT_REGISTER becomes GET_EXECUTION_TRIGGER_BLOCK, which gives the watched block's ref ` +
            'instead of the register name: check what it is compared with',
        fr: `« ${ref} » : GET_EXECUTION_TRIGGER_INPUT_REGISTER devient GET_EXECUTION_TRIGGER_BLOCK, qui renvoie la ref du bloc surveillé ` +
            'au lieu du nom du registre : vérifier à quoi il est comparé',
    }),
};

/** A list of blocks and where it is: the top level of a workflow, or a container's sub-workflow. */
interface BlockList {
    blocks: IBlockConfigJSON[];
    /** The sub-workflow that holds it (absent at the top level). */
    owner?: { outputRef?: string };
    topLevel: boolean;
}

const SUBS = ['subWorkflow', 'thenWorkflow', 'elseWorkflow'] as const;

function listsOf(blocks: IBlockConfigJSON[], topLevel = true, owner?: { outputRef?: string }): BlockList[] {
    const lists: BlockList[] = [{ blocks, owner, topLevel }];
    for (const block of blocks) {
        for (const name of SUBS) {
            const sub = (block as any)[name];
            if (sub && Array.isArray(sub.blocks)) lists.push(...listsOf(sub.blocks, false, sub));
        }
    }
    return lists;
}

/** Replaces a ref wherever blocks name it: inputs, after, parameter inputs, sub-workflow outputs. */
function replaceRef(lists: BlockList[], from: string, to: string): void {
    const swap = (refs?: string[]) => refs?.map((ref) => (ref === from ? to : ref));
    for (const list of lists) {
        if (list.owner && list.owner.outputRef === from) list.owner.outputRef = to;
        for (const block of list.blocks) {
            if (Array.isArray(block.inputs)) block.inputs = swap(block.inputs);
            if (Array.isArray(block.after)) {
                // An "after" on what is now also an input, or twice the same: once is enough.
                const after = [...new Set(swap(block.after))].filter((ref) => !(block.inputs ?? []).includes(ref));
                if (after.length > 0) block.after = after;
                else delete block.after;
            }
            if (block.parameterInputs && typeof block.parameterInputs === 'object') {
                for (const [name, ref] of Object.entries(block.parameterInputs)) {
                    if (ref === from) block.parameterInputs[name] = to;
                }
            }
        }
    }
}

/** Every ref and item ref of a block tree. */
function refsOf(blocks: IBlockConfigJSON[]): Set<string> {
    const refs = new Set<string>();
    for (const list of listsOf(blocks)) {
        for (const block of list.blocks) {
            if (typeof block.ref === 'string') refs.add(block.ref);
            if (typeof block.itemRef === 'string') refs.add(block.itemRef);
        }
    }
    return refs;
}

/** Whether the config still uses what 3.11.0 refuses: an input workflow, registers, a COV on a register. */
export function usesRegisters(config: IAnalysisConfigJSON): boolean {
    const blocks = [...(config.inputWorkflow?.blocks ?? []), ...(config.executionWorkflow?.blocks ?? [])];
    if ((config.inputWorkflow?.blocks ?? []).length > 0) return true;
    if ((config.triggers ?? []).some((t) => t?.type === 'COV' && t.blockRef === undefined && t.inputRegister)) return true;
    return listsOf(blocks).some((list) =>
        list.blocks.some((block) =>
            block.registerAs !== undefined ||
            ['SET_INPUT_REGISTER', 'FETCH_INPUT_REGISTER', 'GET_EXECUTION_TRIGGER_INPUT_REGISTER'].includes(block.algorithmName)
        )
    );
}

/**
 * Moves `config` (changed in place) off the input workflow and registers, as far as it can be done
 * without changing what the analysis computes; reports each change through `fix`.
 */
export function migrateRegisters(config: IAnalysisConfigJSON, fix: RegisterFix): void {
    if (!usesRegisters(config)) return;
    const input = Array.isArray(config.inputWorkflow?.blocks) ? config.inputWorkflow!.blocks : [];
    const execution = Array.isArray(config.executionWorkflow?.blocks) ? config.executionWorkflow!.blocks : [];

    // 1. The input workflow's blocks first, renamed where the execution workflow has the same ref.
    if (input.length > 0) {
        // A read of a register named after the very block that gave its value is that block once
        // merged: it does not take the name.
        const inputSource = new Map<string, string>();
        for (const block of input) {
            if (typeof block.registerAs !== 'string' || !block.registerAs) continue;
            const source = block.algorithmName === 'SET_INPUT_REGISTER'
                ? (Array.isArray(block.inputs) && block.inputs.length === 1 ? block.inputs[0] : undefined)
                : block.ref;
            if (source !== undefined) inputSource.set(block.registerAs, inputSource.has(block.registerAs) ? '' : source);
        }
        // The same for a read named after the SET_INPUT_REGISTER that sets its register: both go.
        const setterNamed = (ref: string, register: string) => input.some((block) =>
            block.ref === ref && block.algorithmName === 'SET_INPUT_REGISTER' && block.registerAs === register);
        const sameName = new Set(execution
            .filter((block) => {
                if (block.algorithmName !== 'FETCH_INPUT_REGISTER') return false;
                const register = String((block.parameters as any)?.registerName ?? '');
                return inputSource.get(register) === block.ref || setterNamed(block.ref, register);
            })
            .map((block) => block.ref));
        const taken = new Set([...refsOf(execution)].filter((ref) => !sameName.has(ref)));
        const inputLists = listsOf(input);
        for (const ref of [...refsOf(input)]) {
            if (!taken.has(ref)) continue;
            let renamed = `${ref}_in`;
            for (let n = 2; taken.has(renamed) || refsOf(input).has(renamed); n++) renamed = `${ref}_in${n}`;
            for (const list of inputLists) {
                for (const block of list.blocks) {
                    if (block.ref === ref) block.ref = renamed;
                    if (block.itemRef === ref) block.itemRef = renamed;
                }
            }
            replaceRef(inputLists, ref, renamed);
            taken.add(renamed);
            fix(`inputWorkflow.${ref}`, 'renameRef', 'none', TEXTS.renameRef(ref, renamed));
        }
        fix('inputWorkflow', 'mergeInputWorkflow', 'none', TEXTS.merge(input.length));
    }
    const blocks = [...input, ...execution];
    config.executionWorkflow = { ...(config.executionWorkflow ?? {}), blocks };
    delete config.inputWorkflow;
    const lists = listsOf(blocks);
    const pathOf = (ref: string) => `executionWorkflow.${ref}`;

    // 2. What each register holds: the blocks that set it, and where.
    const setters = new Map<string, { block: IBlockConfigJSON; list: BlockList }[]>();
    for (const list of lists) {
        for (const block of list.blocks) {
            if (typeof block.registerAs !== 'string' || !block.registerAs) continue;
            setters.set(block.registerAs, [...(setters.get(block.registerAs) ?? []), { block, list }]);
        }
    }
    /** The ref that gives a register's value, when one top-level block sets it. */
    const valueRefOf = (register: string): string | undefined => {
        const set = setters.get(register) ?? [];
        if (set.length !== 1 || !set[0].list.topLevel) return undefined;
        const { block } = set[0];
        if (block.algorithmName === 'SET_INPUT_REGISTER') {
            return Array.isArray(block.inputs) && block.inputs.length === 1 ? block.inputs[0] : undefined;
        }
        return block.ref;
    };

    // 3. COV triggers on a register name the block that gave it.
    (config.triggers ?? []).forEach((trigger, index) => {
        if (!trigger || trigger.type !== 'COV' || trigger.blockRef !== undefined || !trigger.inputRegister) return;
        const source = valueRefOf(trigger.inputRegister);
        if (source === undefined) return;
        fix(`triggers[${index}]`, 'covBlockRef', 'none', TEXTS.covBlockRef(trigger.inputRegister, source));
        trigger.blockRef = source;
        delete trigger.inputRegister;
    });

    // 4. Each read of a register becomes a link from what it held.
    for (const list of lists) {
        for (const block of [...list.blocks]) {
            if (block.algorithmName !== 'FETCH_INPUT_REGISTER') continue;
            const register = String((block.parameters as any)?.registerName ?? '');
            const source = valueRefOf(register);
            // A read that is the output of its sub-workflow needs a block of that sub-workflow.
            if (source === undefined || (list.owner?.outputRef === block.ref && !list.blocks.some((b) => b.ref === source))) continue;
            list.blocks.splice(list.blocks.indexOf(block), 1);
            if (source !== block.ref) replaceRef(lists, block.ref, source);
            fix(pathOf(block.ref), 'registerToLink', 'none', TEXTS.fetchToLink(block.ref, register, source));
        }
    }

    // 5. A SET_INPUT_REGISTER passed its input on: its readers read that input.
    for (const list of lists) {
        for (const block of [...list.blocks]) {
            if (block.algorithmName !== 'SET_INPUT_REGISTER') continue;
            if (!Array.isArray(block.inputs) || block.inputs.length !== 1) continue;
            const source = block.inputs[0];
            const register = typeof block.registerAs === 'string' ? block.registerAs : '';
            // Read after it by a FETCH that could not be replaced: it stays, and so does its register.
            if (register && lists.some((l) => l.blocks.some((b) => b.algorithmName === 'FETCH_INPUT_REGISTER' &&
                String((b.parameters as any)?.registerName ?? '') === register))) continue;
            if (list.owner?.outputRef === block.ref && !list.blocks.some((b) => b.ref === source)) continue;
            // What waited for it waits for what it waited for.
            const waitedFor = (block.after ?? []).filter((ref) => ref !== source);
            if (waitedFor.length > 0) {
                for (const other of lists.flatMap((l) => l.blocks)) {
                    const names = [...(other.inputs ?? []), ...(other.after ?? []), ...Object.values(other.parameterInputs ?? {})];
                    if (other !== block && names.includes(block.ref)) other.after = [...new Set([...(other.after ?? []), ...waitedFor])];
                }
            }
            replaceRef(lists, block.ref, source);
            list.blocks.splice(list.blocks.indexOf(block), 1);
            fix(pathOf(block.ref), 'removeRegister', 'none', TEXTS.setRemoved(block.ref, register || '?', source));
        }
    }

    // 6. `registerAs` on the other blocks: nothing reads it now (unless a read could not be replaced).
    const stillRead = new Set(lists.flatMap((l) => l.blocks)
        .filter((b) => b.algorithmName === 'FETCH_INPUT_REGISTER')
        .map((b) => String((b.parameters as any)?.registerName ?? '')));
    const covRegisters = new Set((config.triggers ?? [])
        .filter((t) => t?.type === 'COV' && t.blockRef === undefined && t.inputRegister)
        .map((t) => t.inputRegister!));
    for (const list of lists) {
        for (const block of list.blocks) {
            if (typeof block.registerAs !== 'string') continue;
            if (stillRead.has(block.registerAs) || covRegisters.has(block.registerAs)) continue;
            fix(pathOf(block.ref), 'removeRegister', 'none', TEXTS.registerAsRemoved(block.ref, block.registerAs));
            delete block.registerAs;
        }
    }

    // 7. The block that told which register a COV fired on tells which block.
    for (const list of lists) {
        for (const block of list.blocks) {
            if (block.algorithmName !== 'GET_EXECUTION_TRIGGER_INPUT_REGISTER') continue;
            block.algorithmName = 'GET_EXECUTION_TRIGGER_BLOCK';
            fix(pathOf(block.ref), 'triggerBlockAlgorithm', 'check', TEXTS.triggerBlock(block.ref));
        }
    }
}
