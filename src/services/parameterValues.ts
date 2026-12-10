/* eslint-disable @typescript-eslint/no-explicit-any */
import { IAlgorithmParameter } from '../interfaces/IAlgorithmParameter';
import { AlgorithmParamValue } from '../algorithms/definitions/core';
import { toAttributeText } from './utils';

/** A block's output that stands for "no value": the parameter keeps its static value. */
const isNoValue = (value: unknown): boolean =>
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const isPrimitive = (value: unknown): value is string | number | boolean =>
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/** A short description of a value for an error message. */
function describe(value: unknown): string {
    if (Array.isArray(value)) return `a list of ${value.length}`;
    if (isPrimitive(value)) return JSON.stringify(value);
    if (value instanceof Date) return `the date ${toAttributeText(value)}`;
    const ctor = (value as any)?.constructor?.name;
    return ctor ? `an object<${ctor}>` : typeof value;
}

/** A graph node, which no parameter can hold. */
const isNode = (value: unknown): boolean =>
    Boolean(value) && typeof value === 'object' && typeof (value as any).getId === 'function';

/**
 * A spinal model holding one value (an attribute's or an endpoint's value model, a Str, a Val):
 * its value. Anything else is returned unchanged.
 */
function unwrapModel(value: unknown): unknown {
    if (!value || typeof value !== 'object' || isNode(value) || Array.isArray(value) || value instanceof Date) return value;
    const get = (value as any).get;
    if (typeof get !== 'function') return value;
    try {
        const inner = get.call(value);
        return isPrimitive(inner) || inner === null || inner === undefined ? inner : value;
    } catch {
        return value;
    }
}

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
export function coerceParameterValue(
    raw: unknown,
    parameter: IAlgorithmParameter | undefined,
    name: string
): AlgorithmParamValue | undefined {
    const value = unwrapModel(raw);
    if (isNoValue(value)) return undefined;
    const fail = (expected: string): Error =>
        new Error(`parameter "${name}" given by a block: expected ${expected}, got ${describe(value)}`);

    if (isNode(value)) {
        throw new Error(
            `parameter "${name}" given by a block: got a node — read the field you need from it first (e.g. GET_NODE_INFO)`
        );
    }

    let converted: AlgorithmParamValue;
    switch (parameter?.type) {
        case 'number': {
            const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
            if (!Number.isFinite(number)) throw fail('a number');
            converted = number;
            break;
        }
        case 'boolean': {
            if (typeof value === 'boolean') converted = value;
            else if (value === 1 || value === 0) converted = value === 1;
            else if (typeof value === 'string' && /^(true|false)$/i.test(value.trim())) converted = value.trim().toLowerCase() === 'true';
            else throw fail('true or false');
            break;
        }
        case 'string': {
            if (isPrimitive(value) || value instanceof Date) converted = toAttributeText(value);
            else if (Array.isArray(value) && value.every((item) => isPrimitive(item) || item instanceof Date)) {
                converted = value.map((item) => toAttributeText(item)).join(', ');
            } else if (Array.isArray(value) && value.some(isNode)) {
                throw fail('a text');
            } else {
                try {
                    converted = JSON.stringify(value);
                } catch {
                    throw fail('a text');
                }
            }
            break;
        }
        default:
            // A type the catalog does not use (or an undeclared parameter): passed on as it comes.
            if (!isPrimitive(value)) throw fail('a text, a number or true / false');
            converted = value;
    }

    if (parameter?.options) {
        const option = parameter.options.find(
            (candidate) => String(candidate).toLowerCase() === String(converted).trim().toLowerCase()
        );
        if (option === undefined) {
            throw new Error(
                `parameter "${name}" given by a block must be one of ` +
                `${parameter.options.map((candidate) => JSON.stringify(candidate)).join(', ')}, got ${JSON.stringify(converted)}`
            );
        }
        converted = option;
    }
    return converted;
}
