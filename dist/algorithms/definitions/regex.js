"use strict";
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Regular expressions written by a user — a block's parameter — compiled so that a mistake says
 * which parameter of which block is wrong, at run time and when an analytic is saved
 * (AnalysisFactoryService.validateConfig, for the parameters declared with `format: 'regex'`).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.infoMatches = exports.infoText = exports.optionalParameterRegex = exports.parameterRegex = exports.checkRegexFlags = exports.compileRegex = void 0;
const reasonOf = (error) => (error instanceof Error ? error.message : String(error));
/**
 * Compiles `source` with `flags`, or throws `<label> /<source>/<flags>: <why>` — e.g.
 * `FIND_IN_CONTEXT: invalid "regexFilter" /(/: Invalid regular expression: /(/: Unterminated group`.
 */
function compileRegex(source, flags, label) {
    try {
        return new RegExp(source, flags || undefined);
    }
    catch (error) {
        throw new Error(`${label} /${source}/${flags !== null && flags !== void 0 ? flags : ''}: ${reasonOf(error)}`);
    }
}
exports.compileRegex = compileRegex;
/** Checks regex flags ("i", "gi", …), or throws `<label> "<flags>": <why>`. */
function checkRegexFlags(flags, label) {
    try {
        new RegExp('', flags);
    }
    catch (error) {
        throw new Error(`${label} "${flags}": ${reasonOf(error)}`);
    }
}
exports.checkRegexFlags = checkRegexFlags;
/**
 * The regex of a block's parameter. An invalid one fails the block with a message naming the
 * parameter: `GET_NODE_CHILDREN: invalid "regex" /(/: …`. With `flags` (MATCHES_REGEX), bad flags
 * name their own parameter.
 */
function parameterRegex(blockName, parameter, source, flags) {
    if (flags === null || flags === void 0 ? void 0 : flags.value)
        checkRegexFlags(flags.value, `${blockName}: invalid "${flags.parameter}"`);
    return compileRegex(source, flags === null || flags === void 0 ? void 0 : flags.value, `${blockName}: invalid "${parameter}"`);
}
exports.parameterRegex = parameterRegex;
/** The optional regex of a parameter: undefined when the parameter is empty. */
function optionalParameterRegex(blockName, parameter, raw) {
    if (raw === undefined || raw === null || raw === '')
        return undefined;
    return parameterRegex(blockName, parameter, String(raw));
}
exports.optionalParameterRegex = optionalParameterRegex;
/**
 * The text a regex filter tests on a node: its info property, a number or a boolean as its text.
 * Undefined when the node has no such property, or it holds no plain value (an object, a list).
 */
function infoText(node, property) {
    var _a;
    const raw = (_a = node === null || node === void 0 ? void 0 : node.info) === null || _a === void 0 ? void 0 : _a[property];
    const value = typeof (raw === null || raw === void 0 ? void 0 : raw.get) === 'function' ? raw.get() : raw;
    if (typeof value === 'string')
        return value;
    if (typeof value === 'number' || typeof value === 'boolean')
        return String(value);
    return undefined;
}
exports.infoText = infoText;
/** Whether the node's info property, as text (see infoText), matches the regex. */
function infoMatches(node, property, regex) {
    const text = infoText(node, property);
    if (text === undefined)
        return false;
    regex.lastIndex = 0;
    return regex.test(text);
}
exports.infoMatches = infoMatches;
//# sourceMappingURL=regex.js.map