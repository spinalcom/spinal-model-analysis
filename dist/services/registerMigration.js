"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrateRegisters = exports.usesRegisters = void 0;
const covTarget_1 = require("./covTarget");
const TEXTS = {
    merge: (count) => ({
        en: `the input workflow's ${count} block(s) go first in the execution workflow: they still run before the others`,
        fr: `les ${count} bloc(s) du workflow d'entrée passent en tête du workflow d'exécution : ils tournent toujours avant les autres`,
    }),
    renameRef: (from, to) => ({
        en: `block "${from}" renamed "${to}": the execution workflow already has a block "${from}"`,
        fr: `bloc « ${from} » renommé « ${to} » : le workflow d'exécution a déjà un bloc « ${from} »`,
    }),
    fetchToLink: (ref, register, source) => ({
        en: `"${ref}" (reads register ${register}) removed: the blocks that used it are linked to "${source}"`,
        fr: `« ${ref} » (lecture du registre ${register}) retiré : les blocs qui s'en servaient sont reliés à « ${source} »`,
    }),
    setRemoved: (ref, register, source) => ({
        en: `"${ref}" (sets register ${register}) removed: it passed "${source}" on, the blocks that used it are linked to "${source}"`,
        fr: `« ${ref} » (affectation du registre ${register}) retiré : il transmettait « ${source} », les blocs qui s'en servaient sont reliés à « ${source} »`,
    }),
    registerAsRemoved: (ref, register) => ({
        en: `"registerAs": "${register}" removed from "${ref}": nothing reads registers any more`,
        fr: `« registerAs » ${register} retiré de « ${ref} » : plus rien ne lit de registre`,
    }),
    covBlockRef: (register, block) => ({
        en: block === covTarget_1.COV_WORK_NODE_REF
            ? `the COV trigger watches the work node itself ("blockRef": "$node") instead of register ${register}`
            : `the COV trigger watches block "${block}" ("blockRef") instead of register ${register}: the same value`,
        fr: block === covTarget_1.COV_WORK_NODE_REF
            ? `le déclencheur COV surveille le nœud de travail lui-même (« blockRef » : « $node ») au lieu du registre ${register}`
            : `le déclencheur COV surveille le bloc « ${block} » (« blockRef ») au lieu du registre ${register} : la même valeur`,
    }),
    triggerBlock: (ref) => ({
        en: `"${ref}": GET_EXECUTION_TRIGGER_INPUT_REGISTER becomes GET_EXECUTION_TRIGGER_BLOCK, which gives the watched block's ref ` +
            'instead of the register name: check what it is compared with',
        fr: `« ${ref} » : GET_EXECUTION_TRIGGER_INPUT_REGISTER devient GET_EXECUTION_TRIGGER_BLOCK, qui renvoie la ref du bloc surveillé ` +
            'au lieu du nom du registre : vérifier à quoi il est comparé',
    }),
};
const SUBS = ['subWorkflow', 'thenWorkflow', 'elseWorkflow'];
function listsOf(blocks, topLevel = true, owner) {
    const lists = [{ blocks, owner, topLevel }];
    for (const block of blocks) {
        for (const name of SUBS) {
            const sub = block[name];
            if (sub && Array.isArray(sub.blocks))
                lists.push(...listsOf(sub.blocks, false, sub));
        }
    }
    return lists;
}
/** Replaces a ref wherever blocks name it: inputs, after, parameter inputs, sub-workflow outputs. */
function replaceRef(lists, from, to) {
    const swap = (refs) => refs === null || refs === void 0 ? void 0 : refs.map((ref) => (ref === from ? to : ref));
    for (const list of lists) {
        if (list.owner && list.owner.outputRef === from)
            list.owner.outputRef = to;
        for (const block of list.blocks) {
            if (Array.isArray(block.inputs))
                block.inputs = swap(block.inputs);
            if (Array.isArray(block.after)) {
                // An "after" on what is now also an input, or twice the same: once is enough.
                const after = [...new Set(swap(block.after))].filter((ref) => { var _a; return !((_a = block.inputs) !== null && _a !== void 0 ? _a : []).includes(ref); });
                if (after.length > 0)
                    block.after = after;
                else
                    delete block.after;
            }
            if (block.parameterInputs && typeof block.parameterInputs === 'object') {
                for (const [name, ref] of Object.entries(block.parameterInputs)) {
                    if (ref === from)
                        block.parameterInputs[name] = to;
                }
            }
        }
    }
}
/** Every ref and item ref of a block tree. */
function refsOf(blocks) {
    const refs = new Set();
    for (const list of listsOf(blocks)) {
        for (const block of list.blocks) {
            if (typeof block.ref === 'string')
                refs.add(block.ref);
            if (typeof block.itemRef === 'string')
                refs.add(block.itemRef);
        }
    }
    return refs;
}
/** Whether the config still uses what 3.11.0 refuses: an input workflow, registers, a COV on a register. */
function usesRegisters(config) {
    var _a, _b, _c, _d, _e, _f, _g;
    const blocks = [...((_b = (_a = config.inputWorkflow) === null || _a === void 0 ? void 0 : _a.blocks) !== null && _b !== void 0 ? _b : []), ...((_d = (_c = config.executionWorkflow) === null || _c === void 0 ? void 0 : _c.blocks) !== null && _d !== void 0 ? _d : [])];
    if (((_f = (_e = config.inputWorkflow) === null || _e === void 0 ? void 0 : _e.blocks) !== null && _f !== void 0 ? _f : []).length > 0)
        return true;
    if (((_g = config.triggers) !== null && _g !== void 0 ? _g : []).some((t) => (t === null || t === void 0 ? void 0 : t.type) === 'COV' && t.blockRef === undefined && t.inputRegister))
        return true;
    return listsOf(blocks).some((list) => list.blocks.some((block) => block.registerAs !== undefined ||
        ['SET_INPUT_REGISTER', 'FETCH_INPUT_REGISTER', 'GET_EXECUTION_TRIGGER_INPUT_REGISTER'].includes(block.algorithmName)));
}
exports.usesRegisters = usesRegisters;
/**
 * Moves `config` (changed in place) off the input workflow and registers, as far as it can be done
 * without changing what the analysis computes; reports each change through `fix`.
 */
function migrateRegisters(config, fix) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
    if (!usesRegisters(config))
        return;
    const input = Array.isArray((_a = config.inputWorkflow) === null || _a === void 0 ? void 0 : _a.blocks) ? config.inputWorkflow.blocks : [];
    const execution = Array.isArray((_b = config.executionWorkflow) === null || _b === void 0 ? void 0 : _b.blocks) ? config.executionWorkflow.blocks : [];
    // 1. The input workflow's blocks first, renamed where the execution workflow has the same ref.
    if (input.length > 0) {
        // A read of a register named after the very block that gave its value is that block once
        // merged: it does not take the name.
        const inputSource = new Map();
        for (const block of input) {
            if (typeof block.registerAs !== 'string' || !block.registerAs)
                continue;
            const source = block.algorithmName === 'SET_INPUT_REGISTER'
                ? (Array.isArray(block.inputs) && block.inputs.length === 1 ? block.inputs[0] : undefined)
                : block.ref;
            if (source !== undefined)
                inputSource.set(block.registerAs, inputSource.has(block.registerAs) ? '' : source);
        }
        // The same for a read named after the SET_INPUT_REGISTER that sets its register: both go.
        const setterNamed = (ref, register) => input.some((block) => block.ref === ref && block.algorithmName === 'SET_INPUT_REGISTER' && block.registerAs === register);
        const sameName = new Set(execution
            .filter((block) => {
            var _a, _b;
            if (block.algorithmName !== 'FETCH_INPUT_REGISTER')
                return false;
            const register = String((_b = (_a = block.parameters) === null || _a === void 0 ? void 0 : _a.registerName) !== null && _b !== void 0 ? _b : '');
            return inputSource.get(register) === block.ref || setterNamed(block.ref, register);
        })
            .map((block) => block.ref));
        const taken = new Set([...refsOf(execution)].filter((ref) => !sameName.has(ref)));
        const inputLists = listsOf(input);
        for (const ref of [...refsOf(input)]) {
            if (!taken.has(ref))
                continue;
            let renamed = `${ref}_in`;
            for (let n = 2; taken.has(renamed) || refsOf(input).has(renamed); n++)
                renamed = `${ref}_in${n}`;
            for (const list of inputLists) {
                for (const block of list.blocks) {
                    if (block.ref === ref)
                        block.ref = renamed;
                    if (block.itemRef === ref)
                        block.itemRef = renamed;
                }
            }
            replaceRef(inputLists, ref, renamed);
            taken.add(renamed);
            fix(`inputWorkflow.${ref}`, 'renameRef', 'none', TEXTS.renameRef(ref, renamed));
        }
        fix('inputWorkflow', 'mergeInputWorkflow', 'none', TEXTS.merge(input.length));
    }
    const blocks = [...input, ...execution];
    config.executionWorkflow = Object.assign(Object.assign({}, ((_c = config.executionWorkflow) !== null && _c !== void 0 ? _c : {})), { blocks });
    delete config.inputWorkflow;
    const lists = listsOf(blocks);
    const pathOf = (ref) => `executionWorkflow.${ref}`;
    // 2. What each register holds: the blocks that set it, and where.
    const setters = new Map();
    for (const list of lists) {
        for (const block of list.blocks) {
            if (typeof block.registerAs !== 'string' || !block.registerAs)
                continue;
            setters.set(block.registerAs, [...((_d = setters.get(block.registerAs)) !== null && _d !== void 0 ? _d : []), { block, list }]);
        }
    }
    /** The ref that gives a register's value, when one top-level block sets it. */
    const valueRefOf = (register) => {
        var _a;
        const set = (_a = setters.get(register)) !== null && _a !== void 0 ? _a : [];
        if (set.length !== 1 || !set[0].list.topLevel)
            return undefined;
        const { block } = set[0];
        if (block.algorithmName === 'SET_INPUT_REGISTER') {
            return Array.isArray(block.inputs) && block.inputs.length === 1 ? block.inputs[0] : undefined;
        }
        return block.ref;
    };
    // 3. COV triggers on a register name the block that gave it.
    ((_e = config.triggers) !== null && _e !== void 0 ? _e : []).forEach((trigger, index) => {
        if (!trigger || trigger.type !== 'COV' || trigger.blockRef !== undefined || !trigger.inputRegister)
            return;
        const source = valueRefOf(trigger.inputRegister);
        if (source === undefined)
            return;
        fix(`triggers[${index}]`, 'covBlockRef', 'none', TEXTS.covBlockRef(trigger.inputRegister, source));
        trigger.blockRef = source;
        delete trigger.inputRegister;
    });
    // 4. Each read of a register becomes a link from what it held.
    for (const list of lists) {
        for (const block of [...list.blocks]) {
            if (block.algorithmName !== 'FETCH_INPUT_REGISTER')
                continue;
            const register = String((_g = (_f = block.parameters) === null || _f === void 0 ? void 0 : _f.registerName) !== null && _g !== void 0 ? _g : '');
            const source = valueRefOf(register);
            // A read that is the output of its sub-workflow needs a block of that sub-workflow.
            if (source === undefined || (((_h = list.owner) === null || _h === void 0 ? void 0 : _h.outputRef) === block.ref && !list.blocks.some((b) => b.ref === source)))
                continue;
            list.blocks.splice(list.blocks.indexOf(block), 1);
            if (source !== block.ref)
                replaceRef(lists, block.ref, source);
            fix(pathOf(block.ref), 'registerToLink', 'none', TEXTS.fetchToLink(block.ref, register, source));
        }
    }
    // 5. A SET_INPUT_REGISTER passed its input on: its readers read that input.
    for (const list of lists) {
        for (const block of [...list.blocks]) {
            if (block.algorithmName !== 'SET_INPUT_REGISTER')
                continue;
            if (!Array.isArray(block.inputs) || block.inputs.length !== 1)
                continue;
            const source = block.inputs[0];
            const register = typeof block.registerAs === 'string' ? block.registerAs : '';
            // Read after it by a FETCH that could not be replaced: it stays, and so does its register.
            if (register && lists.some((l) => l.blocks.some((b) => {
                var _a, _b;
                return b.algorithmName === 'FETCH_INPUT_REGISTER' &&
                    String((_b = (_a = b.parameters) === null || _a === void 0 ? void 0 : _a.registerName) !== null && _b !== void 0 ? _b : '') === register;
            })))
                continue;
            if (((_j = list.owner) === null || _j === void 0 ? void 0 : _j.outputRef) === block.ref && !list.blocks.some((b) => b.ref === source))
                continue;
            // What waited for it waits for what it waited for.
            const waitedFor = ((_k = block.after) !== null && _k !== void 0 ? _k : []).filter((ref) => ref !== source);
            if (waitedFor.length > 0) {
                for (const other of lists.flatMap((l) => l.blocks)) {
                    const names = [...((_l = other.inputs) !== null && _l !== void 0 ? _l : []), ...((_m = other.after) !== null && _m !== void 0 ? _m : []), ...Object.values((_o = other.parameterInputs) !== null && _o !== void 0 ? _o : {})];
                    if (other !== block && names.includes(block.ref))
                        other.after = [...new Set([...((_p = other.after) !== null && _p !== void 0 ? _p : []), ...waitedFor])];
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
        .map((b) => { var _a, _b; return String((_b = (_a = b.parameters) === null || _a === void 0 ? void 0 : _a.registerName) !== null && _b !== void 0 ? _b : ''); }));
    const covRegisters = new Set(((_q = config.triggers) !== null && _q !== void 0 ? _q : [])
        .filter((t) => (t === null || t === void 0 ? void 0 : t.type) === 'COV' && t.blockRef === undefined && t.inputRegister)
        .map((t) => t.inputRegister));
    for (const list of lists) {
        for (const block of list.blocks) {
            if (typeof block.registerAs !== 'string')
                continue;
            if (stillRead.has(block.registerAs) || covRegisters.has(block.registerAs))
                continue;
            fix(pathOf(block.ref), 'removeRegister', 'none', TEXTS.registerAsRemoved(block.ref, block.registerAs));
            delete block.registerAs;
        }
    }
    // 7. The block that told which register a COV fired on tells which block.
    for (const list of lists) {
        for (const block of list.blocks) {
            if (block.algorithmName !== 'GET_EXECUTION_TRIGGER_INPUT_REGISTER')
                continue;
            block.algorithmName = 'GET_EXECUTION_TRIGGER_BLOCK';
            fix(pathOf(block.ref), 'triggerBlockAlgorithm', 'check', TEXTS.triggerBlock(block.ref));
        }
    }
}
exports.migrateRegisters = migrateRegisters;
//# sourceMappingURL=registerMigration.js.map