/* eslint-disable @typescript-eslint/no-explicit-any */
import {
    AlgorithmDefinition,
    AlgorithmRunResult,
    createAlgorithm,
} from './core';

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
export const REGISTER_ALGORITHMS: AlgorithmDefinition[] = [
    createAlgorithm({
        name: 'CURRENT_NODE',
        category: 'NODE',
        description:
            'Returns the current work node from the execution context. ' +
            'Used as a root/source block in workflows to inject the work node into the DAG.',
        inputs: [],
        outputType: 'SpinalNode',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            if (!context?.selfNode) {
                throw new Error('CURRENT_NODE: no work node available in execution context');
            }
            return context.selfNode;
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_REFERENCE_TIME',
        description:
            'Returns the execution reference time (epoch ms) from execution context. ' +
            'Useful for deterministic timeseries push/fetch operations.',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            return context?.execution?.referenceTime ?? Date.now();
        },
    }),

    createAlgorithm({
        name: 'GET_CURRENT_DATE',
        replay: 'present',
        description:
            'Returns the current date and time (epoch ms).',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: async (): AlgorithmRunResult => {
            return Date.now();
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_TRIGGER_TYPE',
        description:
            'Returns the trigger type that initiated this execution (e.g., INTERVAL_TIME, CRON, COV).',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            return context?.execution?.trigger?.type;
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_TRIGGER_ID',
        description:
            'Returns the optional trigger identifier (e.g., Trigger1) that initiated this execution.',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            return context?.execution?.trigger?.id;
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_TRIGGER_BLOCK',
        description:
            'For COV executions, returns the ref of the block whose value changed (the trigger\'s blockRef, ' +
            'or "$node" for the work node). Several COV triggers can tell which one fired this way, or by their id.',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            const trigger = context?.execution?.trigger;
            return trigger?.blockRef ?? trigger?.inputRegister;
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_TRIGGER_INPUT_REGISTER',
        deprecated:
            'COV triggers name a block now (blockRef), not a register: use GET_EXECUTION_TRIGGER_BLOCK, ' +
            'or GET_EXECUTION_TRIGGER_ID.',
        description:
            'For COV executions of an analysis saved before 3.11.0, returns the input register name that was bound (e.g., I0).',
        inputs: [],
        outputType: 'string',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            return context?.execution?.trigger?.inputRegister;
        },
    }),

    createAlgorithm({
        name: 'GET_EXECUTION_TRIGGER_THRESHOLD',
        description:
            'For COV executions with deadband, returns the threshold value.',
        inputs: [],
        outputType: 'number',
        parameters: [],
        run: async (_input, _params, context): AlgorithmRunResult => {
            return context?.execution?.trigger?.threshold;
        },
    }),

    createAlgorithm({
        name: 'SET_INPUT_REGISTER',
        deprecated:
            'registers are gone: link the block that gives the value straight to the blocks that use it, and ' +
            'make a COV trigger name that block (blockRef).',
        description:
            'Passes through the input value unchanged. The DAG executor uses the block\'s ' +
            'registerAs property to store this value as a named variable (e.g., I0, I1) ' +
            'for later use in the execution workflow.',
        inputs: [
            { name: 'value', types: ['any'], description: 'The value to register under the block\'s registerAs name.', required: true },
        ],
        outputType: 'any',
        parameters: [],
        run: async (input): AlgorithmRunResult => {
            // Pass through unchanged — the executor handles registration via block.registerAs
            return input as any;
        },
    }),

    createAlgorithm({
        name: 'FETCH_INPUT_REGISTER',
        deprecated:
            'registers are gone: link the block that gives the value straight to the blocks that use it.',
        description:
            'Fetches a named input variable (e.g., I0, I1) that was set during the input workflow. ' +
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
        run: async (): AlgorithmRunResult => {
            throw new Error(
                'FETCH_INPUT_REGISTER is handled by the DAG executor, not called directly'
            );
        },
    }),

    createAlgorithm({
        name: 'ELEMENT',
        description:
            'Source block for FOREACH sub-workflows. Injects the current array element. ' +
            'The DAG executor provides the value — this run() is never called directly.',
        inputs: [],
        outputType: 'any',
        parameters: [],
        run: async (): AlgorithmRunResult => {
            throw new Error(
                'ELEMENT block is handled by the DAG executor, not called directly'
            );
        },
    }),

    createAlgorithm({
        name: 'FOREACH',
        description:
            'Higher-order block that takes an array input and runs its sub-workflow once per ' +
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
        run: async (): AlgorithmRunResult => {
            throw new Error(
                'FOREACH is handled by the DAG executor, not called directly'
            );
        },
    }),
    createAlgorithm({
        name: 'FILTER',
        description:
            'Keeps the elements of an array input for which a predicate sub-workflow returns true. ' +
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
        run: async (): AlgorithmRunResult => {
            throw new Error(
                'FILTER is handled by the DAG executor, not called directly'
            );
        },
    }),
];
