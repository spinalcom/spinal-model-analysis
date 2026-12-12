import { AlgorithmDefinition, AlgorithmRunResult, createAlgorithm } from './core';
import {
  MACRO_BLOCK_NAME,
  MACRO_INPUT_BLOCK_NAME,
  MACRO_INPUT_TYPES,
  MACRO_PARAMETER_BLOCK_NAME,
  MACRO_PARAMETER_TYPES,
} from '../../constants/analysisMacro';
import { macroInputOf, macroParameterOf } from '../../services/macroInterface';
import { coerceParameterValue } from '../../services/parameterValues';

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * Macros: a workflow defined once in the BOS (AnalysisMacroService) and called by MACRO blocks.
 * MACRO is run by the DAG executor, which loads the macro with the workflow that calls it;
 * MACRO_INPUT and MACRO_PARAMETER, inside a macro, give what the caller wired and set.
 */
export const MACRO_ALGORITHMS: AlgorithmDefinition[] = [
  createAlgorithm({
    name: MACRO_BLOCK_NAME,
    description:
      'Calls a macro: a workflow defined once in the BOS and shared by every analysis. The block names the ' +
      'macro ("macro"), wires its inputs by name ("macroInputs": input name → ref) and sets its parameters ' +
      '("parameters", or "parameterInputs" for one a block gives); its output is the output of the macro\'s ' +
      'output block. The macro runs as it is when the analysis runs: changing it changes every block that ' +
      'calls it. Its blocks run in a scope of their own — they read the macro\'s inputs and parameters and ' +
      'the work node ("$node"), not the blocks around the MACRO block. Handled by the DAG executor — this ' +
      'run() is never called directly.',
    inputs: [],
    outputType: 'any',
    parameters: [],
    category: 'MACRO',
    run: async (): AlgorithmRunResult => {
      throw new Error('MACRO is handled by the DAG executor, not called directly');
    },
  }),
  createAlgorithm({
    name: MACRO_INPUT_BLOCK_NAME,
    description:
      'Inside a macro only: declares an input of the macro, and gives what the block that calls the macro ' +
      'wired to it. "name" is what the caller wires it by; "type" is what it takes (the caller\'s link is ' +
      'checked against it, and the blocks it feeds here too). An "optional" input may be left unwired: it ' +
      'then gives nothing. "position" orders the inputs on the MACRO block (1, 2, 3…).',
    inputs: [],
    outputType: 'any',
    category: 'MACRO',
    parameters: [
      { name: 'name', type: 'string', description: 'The input\'s name, unique in the macro: what a MACRO block wires it by.', required: true, dynamic: false },
      { name: 'type', type: 'string', description: 'The type it takes (default "any").', required: false, options: [...MACRO_INPUT_TYPES], default: 'any', dynamic: false },
      { name: 'description', type: 'string', description: 'What to wire to it, shown on the MACRO block.', required: false, dynamic: false },
      { name: 'optional', type: 'boolean', description: 'True when the macro runs without it (default false: a MACRO block must wire it).', required: false, default: false, dynamic: false },
      { name: 'position', type: 'number', description: 'Its place among the inputs of the MACRO block (1 first). Inputs without one come after, as declared.', required: false, dynamic: false },
    ],
    run: async (_input, params, context): AlgorithmRunResult => {
      const call = context?.macro;
      if (!call) throw new Error('MACRO_INPUT only runs inside a macro: it gives what the block that calls the macro wired');
      const declared = macroInputOf(params);
      if (!declared.name) throw new Error('MACRO_INPUT requires a "name"');
      if (call.inputs.has(declared.name)) return call.inputs.get(declared.name) as any;
      if (!declared.required) return undefined;
      throw new Error(
        `macro "${call.macro}": its input "${declared.name}" is not wired by "${call.caller}" — ` +
        'the macro gained this input after the block was saved: wire it, or make the input optional'
      );
    },
  }),
  createAlgorithm({
    name: MACRO_PARAMETER_BLOCK_NAME,
    description:
      'Inside a macro only: declares a parameter of the macro, and gives the value the block that calls the ' +
      'macro set for it (or had a block give) — its "default" when the caller left it empty. Wire it to the ' +
      'parameter of a block of the macro ("parameterInputs"), or to an input. "choices" limits the values ' +
      '("a, b, c"); "required" refuses a caller that leaves it empty when there is no default.',
    inputs: [],
    outputType: 'any',
    category: 'MACRO',
    parameters: [
      { name: 'name', type: 'string', description: 'The parameter\'s name, unique in the macro: what a MACRO block sets it by.', required: true, dynamic: false },
      { name: 'type', type: 'string', description: 'A text, a number or true / false (default "string").', required: false, options: [...MACRO_PARAMETER_TYPES], default: 'string', dynamic: false },
      { name: 'default', type: 'string', description: 'The value when the caller leaves it empty.', required: false, dynamic: false },
      { name: 'description', type: 'string', description: 'What it sets, shown on the MACRO block.', required: false, dynamic: false },
      { name: 'choices', type: 'string', description: 'The allowed values, separated by commas ("a, b, c"). Empty: any value.', required: false, dynamic: false },
      { name: 'required', type: 'boolean', description: 'True when the caller must set it (default false).', required: false, default: false, dynamic: false },
      { name: 'position', type: 'number', description: 'Its place among the parameters of the MACRO block (1 first).', required: false, dynamic: false },
    ],
    run: async (_input, params, context): AlgorithmRunResult => {
      const call = context?.macro;
      if (!call) throw new Error('MACRO_PARAMETER only runs inside a macro: it gives what the block that calls the macro set');
      const declared = macroParameterOf(params);
      if (!declared.name) throw new Error('MACRO_PARAMETER requires a "name"');
      const given = call.parameters[declared.name];
      const raw = isBlank(given) ? declared.default : given;
      if (isBlank(raw)) {
        if (!declared.required) return undefined;
        throw new Error(`macro "${call.macro}": its parameter "${declared.name}" is not set by "${call.caller}"`);
      }
      try {
        return coerceParameterValue(raw, declared, declared.name);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`macro "${call.macro}": ${message.replace(' given by a block', '')}`);
      }
    },
  }),
];
