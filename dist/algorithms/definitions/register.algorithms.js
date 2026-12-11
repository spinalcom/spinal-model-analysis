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
exports.REGISTER_ALGORITHMS = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const core_1 = require("./core");
/**
 * Algorithms used by the DAG execution engine for:
 * - Bridging the execution context into the DAG (CURRENT_NODE)
 * - Registers (SET_INPUT_REGISTER / FETCH_INPUT_REGISTER): deprecated since 3.11.0, kept so that
 *   the analyses saved with an input workflow still run until they are migrated
 * - Source block for FOREACH sub-workflows (ELEMENT)
 * - Higher-order iteration block (FOREACH)
 *
 * Some of these (ELEMENT, FOREACH, FETCH_INPUT_REGISTER) are handled specially
 * by the DAG executor and their run() is never called directly.
 */
exports.REGISTER_ALGORITHMS = [
    (0, core_1.createAlgorithm)({
        name: 'CURRENT_NODE',
        category: 'NODE',
        description: 'Returns the current work node from the execution context. ' +
            'Used as a root/source block in workflows to inject the work node into the DAG.',
        inputs: [],
        outputType: 'SpinalNode',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            if (!(context === null || context === void 0 ? void 0 : context.selfNode)) {
                throw new Error('CURRENT_NODE: no work node available in execution context');
            }
            return context.selfNode;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_REFERENCE_TIME',
        description: 'Returns the execution reference time (epoch ms) from execution context. ' +
            'Useful for deterministic timeseries push/fetch operations.',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _a, _b;
            return (_b = (_a = context === null || context === void 0 ? void 0 : context.execution) === null || _a === void 0 ? void 0 : _a.referenceTime) !== null && _b !== void 0 ? _b : Date.now();
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_CURRENT_DATE',
        replay: 'present',
        description: 'Returns the current date and time (epoch ms).',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: () => __awaiter(void 0, void 0, void 0, function* () {
            return Date.now();
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_TRIGGER_TYPE',
        description: 'Returns the trigger type that initiated this execution (e.g., INTERVAL_TIME, CRON, COV).',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _c, _d;
            return (_d = (_c = context === null || context === void 0 ? void 0 : context.execution) === null || _c === void 0 ? void 0 : _c.trigger) === null || _d === void 0 ? void 0 : _d.type;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_TRIGGER_ID',
        description: 'Returns the optional trigger identifier (e.g., Trigger1) that initiated this execution.',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _e, _f;
            return (_f = (_e = context === null || context === void 0 ? void 0 : context.execution) === null || _e === void 0 ? void 0 : _e.trigger) === null || _f === void 0 ? void 0 : _f.id;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_TRIGGER_BLOCK',
        description: 'For COV executions, returns the ref of the block whose value changed (the trigger\'s blockRef, ' +
            'or "$node" for the work node). Several COV triggers can tell which one fired this way, or by their id.',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _g, _h;
            const trigger = (_g = context === null || context === void 0 ? void 0 : context.execution) === null || _g === void 0 ? void 0 : _g.trigger;
            return (_h = trigger === null || trigger === void 0 ? void 0 : trigger.blockRef) !== null && _h !== void 0 ? _h : trigger === null || trigger === void 0 ? void 0 : trigger.inputRegister;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_TRIGGER_INPUT_REGISTER',
        deprecated: 'COV triggers name a block now (blockRef), not a register: use GET_EXECUTION_TRIGGER_BLOCK, ' +
            'or GET_EXECUTION_TRIGGER_ID.',
        description: 'For COV executions of an analysis saved before 3.11.0, returns the input register name that was bound (e.g., I0).',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _j, _k;
            return (_k = (_j = context === null || context === void 0 ? void 0 : context.execution) === null || _j === void 0 ? void 0 : _j.trigger) === null || _k === void 0 ? void 0 : _k.inputRegister;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'GET_EXECUTION_TRIGGER_THRESHOLD',
        description: 'For COV executions with deadband, returns the threshold value.',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: (_input, _params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _l, _m;
            return (_m = (_l = context === null || context === void 0 ? void 0 : context.execution) === null || _l === void 0 ? void 0 : _l.trigger) === null || _m === void 0 ? void 0 : _m.threshold;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'SET_INPUT_REGISTER',
        deprecated: 'registers are gone: link the block that gives the value straight to the blocks that use it, and ' +
            'make a COV trigger name that block (blockRef).',
        description: 'Passes through the input value unchanged. The DAG executor uses the block\'s ' +
            'registerAs property to store this value as a named variable (e.g., I0, I1) ' +
            'for later use in the execution workflow.',
        inputs: [
            { name: 'value', types: ['any'], description: 'The value to register under the block\'s registerAs name.', required: true },
        ],
        outputType: 'any',
        parameters: [],
        run: (input) => __awaiter(void 0, void 0, void 0, function* () {
            // Pass through unchanged — the executor handles registration via block.registerAs
            return input;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'FETCH_INPUT_REGISTER',
        deprecated: 'registers are gone: link the block that gives the value straight to the blocks that use it.',
        description: 'Fetches a named input variable (e.g., I0, I1) that was set during the input workflow. ' +
            'Handled by the DAG executor — the run() function is never called directly.',
        inputs: [],
        outputType: 'any',
        parameters: [
            {
                name: 'registerName',
                type: 'string',
                description: 'Name of the register to fetch (e.g., I0)',
                required: true,
                // Read before the run (what a COV trigger binds on), so it cannot come from a block.
                dynamic: false,
            },
        ],
        run: () => __awaiter(void 0, void 0, void 0, function* () {
            throw new Error('FETCH_INPUT_REGISTER is handled by the DAG executor, not called directly');
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'ELEMENT',
        description: 'Source block for FOREACH sub-workflows. Injects the current array element. ' +
            'The DAG executor provides the value — this run() is never called directly.',
        inputs: [],
        outputType: 'any',
        parameters: [],
        run: () => __awaiter(void 0, void 0, void 0, function* () {
            throw new Error('ELEMENT block is handled by the DAG executor, not called directly');
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'FOREACH',
        description: 'Higher-order block that takes an array input and runs its sub-workflow once per ' +
            'element, with the current element available to sub-blocks under the block\'s ' +
            '"itemRef" name. The sub-workflow\'s "outputRef" result for each element is collected ' +
            'into the output array (same length and order as the input). Iterations run one at a ' +
            'time unless the block\'s "concurrency" opts into BOUNDED / FULL. ' +
            'Handled by the DAG executor — this run() is never called directly.',
        inputs: [
            { name: 'items', types: ['any[]'], description: 'The array to iterate over.', required: true },
        ],
        outputType: 'any[]',
        parameters: [],
        run: () => __awaiter(void 0, void 0, void 0, function* () {
            throw new Error('FOREACH is handled by the DAG executor, not called directly');
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'FILTER',
        description: 'Keeps the elements of an array input for which a predicate sub-workflow returns true. ' +
            'Like FOREACH, the sub-workflow runs once per element (available under the block\'s ' +
            '"itemRef" name), but its "outputRef" block must produce a boolean: the output is the ' +
            'subset of INPUT elements — not the predicate results — in input order. Any test can ' +
            'be the predicate (a comparison on a fetched value, an attribute check, …), which is ' +
            'what FILTER_NODE\'s property regex cannot express. Supports the same "concurrency" as ' +
            'FOREACH. Handled by the DAG executor — this run() is never called directly.',
        inputs: [
            { name: 'items', types: ['any[]'], description: 'The array to filter.', required: true },
        ],
        outputType: 'any[]',
        parameters: [],
        run: () => __awaiter(void 0, void 0, void 0, function* () {
            throw new Error('FILTER is handled by the DAG executor, not called directly');
        }),
    }),
];
//# sourceMappingURL=register.algorithms.js.map