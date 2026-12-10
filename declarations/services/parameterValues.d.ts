import { IAlgorithmParameter } from '../interfaces/IAlgorithmParameter';
import { AlgorithmParamValue } from '../algorithms/definitions/core';
/**
 * Converts the output of the block that gives a parameter (`parameterInputs`) to the
 * parameter's declared type, and checks it against the parameter's choices. Returns undefined
 * when the output is no value (null, undefined, blank text): the static value then applies.
 * Throws an error that names the parameter when the output cannot be one.
 *
 * - number: a number, or a numeric text ("42", " 3.5 ").
 * - boolean: true / false, "true" / "false" (any case), 1 / 0.
 * - string: a text; a number or a boolean as text; a date as an attribute shows it; a list of
 *   plain values joined by ", "; any other object as JSON.
 */
export declare function coerceParameterValue(raw: unknown, parameter: IAlgorithmParameter | undefined, name: string): AlgorithmParamValue | undefined;
