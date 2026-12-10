"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.coerceParameterValue = void 0;
const utils_1 = require("./utils");
/** A block's output that stands for "no value": the parameter keeps its static value. */
const isNoValue = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const isPrimitive = (value) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
/** A short description of a value for an error message. */
function describe(value) {
    var _a;
    if (Array.isArray(value))
        return `a list of ${value.length}`;
    if (isPrimitive(value))
        return JSON.stringify(value);
    if (value instanceof Date)
        return `the date ${(0, utils_1.toAttributeText)(value)}`;
    const ctor = (_a = value === null || value === void 0 ? void 0 : value.constructor) === null || _a === void 0 ? void 0 : _a.name;
    return ctor ? `an object<${ctor}>` : typeof value;
}
/** A graph node, which no parameter can hold. */
const isNode = (value) => Boolean(value) && typeof value === 'object' && typeof value.getId === 'function';
/**
 * A spinal model holding one value (an attribute's or an endpoint's value model, a Str, a Val):
 * its value. Anything else is returned unchanged.
 */
function unwrapModel(value) {
    if (!value || typeof value !== 'object' || isNode(value) || Array.isArray(value) || value instanceof Date)
        return value;
    const get = value.get;
    if (typeof get !== 'function')
        return value;
    try {
        const inner = get.call(value);
        return isPrimitive(inner) || inner === null || inner === undefined ? inner : value;
    }
    catch (_a) {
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
function coerceParameterValue(raw, parameter, name) {
    const value = unwrapModel(raw);
    if (isNoValue(value))
        return undefined;
    const fail = (expected) => new Error(`parameter "${name}" given by a block: expected ${expected}, got ${describe(value)}`);
    if (isNode(value)) {
        throw new Error(`parameter "${name}" given by a block: got a node — read the field you need from it first (e.g. GET_NODE_INFO)`);
    }
    let converted;
    switch (parameter === null || parameter === void 0 ? void 0 : parameter.type) {
        case 'number': {
            const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
            if (!Number.isFinite(number))
                throw fail('a number');
            converted = number;
            break;
        }
        case 'boolean': {
            if (typeof value === 'boolean')
                converted = value;
            else if (value === 1 || value === 0)
                converted = value === 1;
            else if (typeof value === 'string' && /^(true|false)$/i.test(value.trim()))
                converted = value.trim().toLowerCase() === 'true';
            else
                throw fail('true or false');
            break;
        }
        case 'string': {
            if (isPrimitive(value) || value instanceof Date)
                converted = (0, utils_1.toAttributeText)(value);
            else if (Array.isArray(value) && value.every((item) => isPrimitive(item) || item instanceof Date)) {
                converted = value.map((item) => (0, utils_1.toAttributeText)(item)).join(', ');
            }
            else if (Array.isArray(value) && value.some(isNode)) {
                throw fail('a text');
            }
            else {
                try {
                    converted = JSON.stringify(value);
                }
                catch (_a) {
                    throw fail('a text');
                }
            }
            break;
        }
        default:
            // A type the catalog does not use (or an undeclared parameter): passed on as it comes.
            if (!isPrimitive(value))
                throw fail('a text, a number or true / false');
            converted = value;
    }
    if (parameter === null || parameter === void 0 ? void 0 : parameter.options) {
        const option = parameter.options.find((candidate) => String(candidate).toLowerCase() === String(converted).trim().toLowerCase());
        if (option === undefined) {
            throw new Error(`parameter "${name}" given by a block must be one of ` +
                `${parameter.options.map((candidate) => JSON.stringify(candidate)).join(', ')}, got ${JSON.stringify(converted)}`);
        }
        converted = option;
    }
    return converted;
}
exports.coerceParameterValue = coerceParameterValue;
//# sourceMappingURL=parameterValues.js.map