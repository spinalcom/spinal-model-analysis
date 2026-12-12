"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.countChanges = exports.diffAnalysisConfigs = exports.isSameValue = void 0;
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
const WORKFLOWS = ['worknodeResolver', 'inputWorkflow', 'executionWorkflow'];
const SUB_WORKFLOWS = [
    { key: 'subWorkflow', step: undefined, outputField: 'outputRef' },
    { key: 'thenWorkflow', step: 'then', outputField: 'thenWorkflow.outputRef' },
    { key: 'elseWorkflow', step: 'else', outputField: 'elseWorkflow.outputRef' },
];
/** The settings told first, in this order; any other top-level key of a config follows, by name. */
const SETTING_ORDER = ['analysisName', 'description', 'errorPolicy', 'concurrency', 'reports'];
const NOT_SETTINGS = new Set(['analysisId', 'status', 'contextName', 'anchorNodeId', 'triggers', ...WORKFLOWS]);
/** The keys of a block compared one by one below; any other key is compared as a whole. */
const KNOWN_BLOCK_KEYS = new Set([
    'ref', 'algorithmName', 'inputs', 'after', 'parameters', 'parameterInputs',
    'subWorkflow', 'thenWorkflow', 'elseWorkflow',
]);
/** Whether two JSON values hold the same thing — the keys of an object in any order. */
function isSameValue(a, b) {
    if (a === b)
        return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
        return false;
    if (Array.isArray(a) !== Array.isArray(b))
        return false;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((item, index) => isSameValue(item, b[index]));
    }
    const left = a;
    const right = b;
    const keys = Object.keys(left).filter((key) => left[key] !== undefined);
    const otherKeys = Object.keys(right).filter((key) => right[key] !== undefined);
    return keys.length === otherKeys.length && keys.every((key) => isSameValue(left[key], right[key]));
}
exports.isSameValue = isSameValue;
/** `{ field, before, after }` without the side that has no value. */
function change(field, before, after) {
    return Object.assign(Object.assign({ field }, (before !== undefined ? { before } : {})), (after !== undefined ? { after } : {}));
}
const renamed = (ref, renames) => { var _a; return (_a = renames.get(ref)) !== null && _a !== void 0 ? _a : ref; };
/** The block without the blocks of its sub-workflows: those are listed on their own. */
function withoutInnerBlocks(block) {
    const copy = Object.assign({}, block);
    for (const { key } of SUB_WORKFLOWS) {
        const sub = block[key];
        if (sub)
            copy[key] = sub.outputRef !== undefined ? { outputRef: sub.outputRef } : {};
    }
    return copy;
}
/**
 * Compares the blocks of one scope, and what is inside them. `renames` are the blocks renamed in
 * the scopes around (old ref → new ref). Returns the renames of this scope added to those.
 */
function diffScope(before, after, path, outerRenames, out) {
    const beforeByRef = new Map(before.map((block) => [block.ref, block]));
    const afterRefs = new Set(after.map((block) => block.ref));
    const gone = before.filter((block) => !afterRefs.has(block.ref));
    // A block that left and one that came, alike but for their ref, are one block renamed.
    const renamedFrom = new Map();
    const paired = new Set();
    for (const block of after) {
        if (beforeByRef.has(block.ref))
            continue;
        const previous = gone.find((candidate) => {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            return !paired.has(candidate) &&
                candidate.algorithmName === block.algorithmName &&
                isSameValue((_a = candidate.parameters) !== null && _a !== void 0 ? _a : {}, (_b = block.parameters) !== null && _b !== void 0 ? _b : {}) &&
                isSameValue((_c = candidate.parameterInputs) !== null && _c !== void 0 ? _c : {}, (_d = block.parameterInputs) !== null && _d !== void 0 ? _d : {}) &&
                ((_f = (_e = candidate.inputs) === null || _e === void 0 ? void 0 : _e.length) !== null && _f !== void 0 ? _f : 0) === ((_h = (_g = block.inputs) === null || _g === void 0 ? void 0 : _g.length) !== null && _h !== void 0 ? _h : 0);
        });
        if (previous) {
            paired.add(previous);
            renamedFrom.set(block, previous);
        }
    }
    const renames = new Map(outerRenames);
    for (const [block, previous] of renamedFrom)
        renames.set(previous.ref, block.ref);
    for (const block of after) {
        const same = beforeByRef.get(block.ref);
        const previous = same !== null && same !== void 0 ? same : renamedFrom.get(block);
        if (!previous) {
            out.push({ kind: 'added', path, ref: block.ref, algorithmName: block.algorithmName, block: withoutInnerBlocks(block) });
            diffInside(undefined, block, path, renames, out, undefined);
            continue;
        }
        const fields = [];
        const entry = same
            ? { kind: 'changed', path, ref: block.ref, algorithmName: block.algorithmName, fields }
            : { kind: 'renamed', path, ref: block.ref, previousRef: previous.ref, algorithmName: block.algorithmName, fields };
        compareBlock(previous, block, renames, fields);
        // Listed before what is inside it; its sub-workflows' outputRef come once those are compared.
        out.push(entry);
        diffInside(previous, block, path, renames, out, fields);
    }
    for (const block of gone) {
        if (paired.has(block))
            continue;
        out.push({ kind: 'removed', path, ref: block.ref, algorithmName: block.algorithmName, block: withoutInnerBlocks(block) });
        diffInside(block, undefined, path, renames, out, undefined);
    }
    return renames;
}
/** The fields of a block that differ, its sub-workflows apart. */
function compareBlock(before, after, renames, fields) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    if (before.algorithmName !== after.algorithmName)
        fields.push(change('algorithmName', before.algorithmName, after.algorithmName));
    const inputsBefore = ((_a = before.inputs) !== null && _a !== void 0 ? _a : []).map((ref) => renamed(ref, renames));
    const inputsAfter = (_b = after.inputs) !== null && _b !== void 0 ? _b : [];
    if (!isSameValue(inputsBefore, inputsAfter))
        fields.push(change('inputs', (_c = before.inputs) !== null && _c !== void 0 ? _c : [], inputsAfter));
    // "Runs after" is a set: its order says nothing.
    const afterBefore = [...((_d = before.after) !== null && _d !== void 0 ? _d : [])].map((ref) => renamed(ref, renames)).sort();
    const afterAfter = [...((_e = after.after) !== null && _e !== void 0 ? _e : [])].sort();
    if (!isSameValue(afterBefore, afterAfter))
        fields.push(change('after', (_f = before.after) !== null && _f !== void 0 ? _f : [], (_g = after.after) !== null && _g !== void 0 ? _g : []));
    for (const name of unionOfKeys(before.parameters, after.parameters)) {
        const was = (_h = before.parameters) === null || _h === void 0 ? void 0 : _h[name];
        const is = (_j = after.parameters) === null || _j === void 0 ? void 0 : _j[name];
        if (!isSameValue(was, is))
            fields.push(change(`parameters.${name}`, was, is));
    }
    for (const name of unionOfKeys(before.parameterInputs, after.parameterInputs)) {
        const was = (_k = before.parameterInputs) === null || _k === void 0 ? void 0 : _k[name];
        const is = (_l = after.parameterInputs) === null || _l === void 0 ? void 0 : _l[name];
        if ((was === undefined ? undefined : renamed(was, renames)) !== is)
            fields.push(change(`parameterInputs.${name}`, was, is));
    }
    for (const key of unionOfKeys(before, after)) {
        if (KNOWN_BLOCK_KEYS.has(key))
            continue;
        const was = before[key];
        const is = after[key];
        if (!isSameValue(was, is))
            fields.push(change(key, was, is));
    }
}
/** Compares what is inside a block: its sub-workflow, or its "then" and "else". */
function diffInside(before, after, path, renames, out, fields) {
    var _a, _b;
    const ref = (after !== null && after !== void 0 ? after : before).ref;
    for (const { key, step, outputField } of SUB_WORKFLOWS) {
        const was = before === null || before === void 0 ? void 0 : before[key];
        const is = after === null || after === void 0 ? void 0 : after[key];
        if (!was && !is)
            continue;
        const inner = diffScope((_a = was === null || was === void 0 ? void 0 : was.blocks) !== null && _a !== void 0 ? _a : [], (_b = is === null || is === void 0 ? void 0 : is.blocks) !== null && _b !== void 0 ? _b : [], step ? [...path, ref, step] : [...path, ref], renames, out);
        if (!fields)
            continue;
        const outputBefore = (was === null || was === void 0 ? void 0 : was.outputRef) === undefined ? undefined : renamed(was.outputRef, inner);
        if (outputBefore !== (is === null || is === void 0 ? void 0 : is.outputRef))
            fields.push(change(outputField, was === null || was === void 0 ? void 0 : was.outputRef, is === null || is === void 0 ? void 0 : is.outputRef));
    }
}
function unionOfKeys(a, b) {
    const keys = [...Object.keys(a !== null && a !== void 0 ? a : {})];
    for (const key of Object.keys(b !== null && b !== void 0 ? b : {}))
        if (!keys.includes(key))
            keys.push(key);
    return keys;
}
/** The triggers that differ: matched by id when they have one, else by their place among those without. */
function diffTriggers(before, after, executionRenames) {
    // A COV trigger names the block it watches: renamed with it, it did not change.
    const carried = (trigger) => (Object.assign(Object.assign(Object.assign({}, trigger), (trigger.blockRef !== undefined ? { blockRef: renamed(trigger.blockRef, executionRenames) } : {})), (trigger.inputRegister !== undefined ? { inputRegister: renamed(trigger.inputRegister, executionRenames) } : {})));
    const changes = [];
    const hasId = (trigger) => trigger.id !== undefined && trigger.id !== '';
    const beforeById = new Map(before.filter(hasId).map((trigger) => [trigger.id, trigger]));
    const anonymousBefore = before.filter((trigger) => !hasId(trigger));
    const anonymousAfter = after.filter((trigger) => !hasId(trigger));
    const seen = new Set();
    let anonymous = 0;
    for (const trigger of after) {
        const previous = hasId(trigger) ? beforeById.get(trigger.id) : anonymousBefore[anonymous++];
        if (hasId(trigger))
            seen.add(trigger.id);
        if (!previous) {
            changes.push(Object.assign(Object.assign({ kind: 'added' }, (hasId(trigger) ? { id: trigger.id } : {})), { after: trigger }));
        }
        else if (!isSameValue(carried(previous), trigger)) {
            changes.push(Object.assign(Object.assign({ kind: 'changed' }, (hasId(trigger) ? { id: trigger.id } : {})), { before: previous, after: trigger }));
        }
    }
    for (const trigger of before) {
        if (hasId(trigger) ? !seen.has(trigger.id) : false)
            changes.push({ kind: 'removed', id: trigger.id, before: trigger });
    }
    for (const trigger of anonymousBefore.slice(anonymousAfter.length))
        changes.push({ kind: 'removed', before: trigger });
    return changes;
}
/** What changed from one definition of an analysis to another (see the file's header). */
function diffAnalysisConfigs(before, after) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const blocks = [];
    const topRenames = {};
    for (const workflow of WORKFLOWS) {
        topRenames[workflow] = diffScope((_b = (_a = before[workflow]) === null || _a === void 0 ? void 0 : _a.blocks) !== null && _b !== void 0 ? _b : [], (_d = (_c = after[workflow]) === null || _c === void 0 ? void 0 : _c.blocks) !== null && _d !== void 0 ? _d : [], [workflow], new Map(), blocks);
    }
    // A block that only kept its place in the list of what was compared, with nothing to tell.
    const told = blocks.filter((entry) => { var _a, _b; return entry.kind !== 'changed' || ((_b = (_a = entry.fields) === null || _a === void 0 ? void 0 : _a.length) !== null && _b !== void 0 ? _b : 0) > 0; });
    for (const entry of told)
        if (entry.fields && entry.fields.length === 0)
            delete entry.fields;
    const settings = [];
    const left = before;
    const right = after;
    const others = unionOfKeys(left, right).filter((key) => !NOT_SETTINGS.has(key) && !SETTING_ORDER.includes(key)).sort();
    for (const field of [...SETTING_ORDER, ...others]) {
        if (!isSameValue(left[field], right[field]))
            settings.push(change(field, left[field], right[field]));
    }
    // The resolver's output block: the same block under a new name is no change.
    const outputBefore = (_e = before.worknodeResolver) === null || _e === void 0 ? void 0 : _e.outputRef;
    const outputAfter = (_f = after.worknodeResolver) === null || _f === void 0 ? void 0 : _f.outputRef;
    if ((outputBefore === undefined ? undefined : renamed(outputBefore, topRenames.worknodeResolver)) !== outputAfter) {
        settings.push(change('worknodeResolver.outputRef', outputBefore, outputAfter));
    }
    const triggers = diffTriggers((_g = before.triggers) !== null && _g !== void 0 ? _g : [], (_h = after.triggers) !== null && _h !== void 0 ? _h : [], topRenames.executionWorkflow);
    const counts = countChanges(settings, triggers, told);
    return { identical: settings.length + triggers.length + told.length === 0, counts, settings, triggers, blocks: told };
}
exports.diffAnalysisConfigs = diffAnalysisConfigs;
function countChanges(settings, triggers, blocks) {
    const count = (kind) => blocks.filter((entry) => entry.kind === kind).length;
    return {
        settings: settings.length,
        triggers: triggers.length,
        blocksAdded: count('added'),
        blocksRemoved: count('removed'),
        blocksChanged: count('changed'),
        blocksRenamed: count('renamed'),
    };
}
exports.countChanges = countChanges;
//# sourceMappingURL=versionDiff.js.map