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
exports.bindableModelOf = exports.allBlocks = exports.upstreamRefs = exports.upstreamBlocks = exports.COV_WORK_NODE_REF = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const IWorkflowBlock_1 = require("../interfaces/IWorkflowBlock");
/**
 * What a COV trigger watches (since 3.11.0): a block of the execution workflow, named by its ref
 * (`blockRef`), or the work node itself. To bind, the organ runs only that block and the blocks it
 * depends on, writing nothing, then binds the value it gives (see bindableModelOf).
 */
/** The `blockRef` that names the work node itself. */
exports.COV_WORK_NODE_REF = '$node';
const subWorkflowsOf = (block) => [block.subWorkflow, block.thenWorkflow, block.elseWorkflow].filter(Boolean).map((sub) => { var _a; return (_a = sub.blocks) !== null && _a !== void 0 ? _a : []; });
/**
 * The top-level blocks a block needs to run, itself included, in the order of `blocks` (the order
 * the run follows): its inputs, `after`s and parameter inputs, theirs, and so on — and, for a
 * container among them, the top-level blocks its sub-workflows read.
 */
function upstreamBlocks(blocks, targetId) {
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const needed = new Set();
    const visit = (id) => {
        const block = byId.get(id);
        if (!block || needed.has(id))
            return;
        needed.add(id);
        const read = (inner) => {
            for (const dependency of (0, IWorkflowBlock_1.blockDependencyIds)(inner))
                visit(dependency);
            for (const sub of subWorkflowsOf(inner))
                sub.forEach(read);
        };
        read(block);
    };
    visit(targetId);
    return blocks.filter((block) => needed.has(block.id));
}
exports.upstreamBlocks = upstreamBlocks;
/** The same, on a saved config's blocks (refs instead of ids): the refs of the blocks it needs, itself included. */
function upstreamRefs(blocks, targetRef) {
    const byRef = new Map(blocks.map((block) => [block.ref, block]));
    const needed = new Set();
    const dependencies = (block) => {
        var _a;
        return [
            ...(Array.isArray(block.inputs) ? block.inputs : []),
            // A MACRO block's inputs, wired by name.
            ...(block.macroInputs && typeof block.macroInputs === 'object'
                ? Object.values(block.macroInputs).filter((ref) => typeof ref === 'string')
                : []),
            ...(Array.isArray(block.after) ? block.after : []),
            ...Object.values((_a = block.parameterInputs) !== null && _a !== void 0 ? _a : {}).filter((ref) => typeof ref === 'string'),
        ];
    };
    const visit = (ref) => {
        const block = byRef.get(ref);
        if (!block || needed.has(ref))
            return;
        needed.add(ref);
        const read = (inner) => {
            for (const dependency of dependencies(inner))
                visit(dependency);
            for (const sub of subWorkflowsOf(inner))
                sub.forEach(read);
        };
        read(block);
    };
    visit(targetRef);
    return blocks.filter((block) => needed.has(block.ref));
}
exports.upstreamRefs = upstreamRefs;
/** Every block of a list, those inside FOREACH / FILTER / IF included. */
function allBlocks(blocks) {
    const out = [];
    const walk = (list) => {
        for (const block of list !== null && list !== void 0 ? list : []) {
            out.push(block);
            for (const sub of subWorkflowsOf(block))
                walk(sub);
        }
    };
    walk(blocks);
    return out;
}
exports.allBlocks = allBlocks;
const isNode = (value) => !!value && typeof value === 'object' && typeof value.getId === 'function' && 'info' in value;
const isBindable = (value) => !!value && typeof value === 'object' && typeof value.bind === 'function';
/**
 * The model a COV binds for what its block gave: an endpoint node's current value; a model given
 * as it is (ENDPOINT_NODE_CURRENT_VALUE_MODEL, GET_ATTRIBUTE_MODEL). Anything else gives the reason
 * it cannot be watched.
 */
function bindableModelOf(value) {
    var _a, _b;
    return __awaiter(this, void 0, void 0, function* () {
        if (value === undefined || value === null)
            return { reason: 'the block gave nothing' };
        if (isNode(value)) {
            const element = yield ((_b = (_a = value.element) === null || _a === void 0 ? void 0 : _a.load) === null || _b === void 0 ? void 0 : _b.call(_a));
            const currentValue = element === null || element === void 0 ? void 0 : element.currentValue;
            if (isBindable(currentValue))
                return { model: currentValue };
            return {
                reason: 'the block gives a node that is not an endpoint (no current value): name the block that gives the ' +
                    'endpoint, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL',
            };
        }
        if (isBindable(value))
            return { model: value };
        return {
            reason: `the block gives ${Array.isArray(value) ? 'a list' : `a ${typeof value}`}, not a value that can be watched: ` +
                'name the block that gives the endpoint node, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL',
        };
    });
}
exports.bindableModelOf = bindableModelOf;
//# sourceMappingURL=covTarget.js.map