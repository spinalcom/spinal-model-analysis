"use strict";
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inDeclaredOrder = exports.macroParameterOf = exports.macroParameterChoices = exports.macroInputOf = void 0;
const analysisMacro_1 = require("../constants/analysisMacro");
/**
 * A macro's interface, read from the parameters of its MACRO_INPUT and MACRO_PARAMETER blocks —
 * by the save (the signature a MACRO block is checked against), by the load (what the run binds)
 * and by the two blocks themselves when they run. One reading, so the three agree.
 */
const text = (value) => (value === undefined || value === null ? '' : String(value).trim());
const isTrue = (value) => value === true || text(value).toLowerCase() === 'true';
/** A whole or decimal number given as a number or as text; undefined for anything else. */
function numberOf(value) {
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : undefined;
    const raw = text(value);
    if (!raw)
        return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
}
/** `type` as one of `allowed` (whatever its case), or `fallback`. */
function typeAmong(value, allowed, fallback) {
    var _a;
    const raw = text(value).toLowerCase();
    return (_a = allowed.find((candidate) => candidate.toLowerCase() === raw)) !== null && _a !== void 0 ? _a : fallback;
}
/** The input a MACRO_INPUT block declares. */
function macroInputOf(parameters) {
    const given = parameters !== null && parameters !== void 0 ? parameters : {};
    const position = numberOf(given.position);
    return Object.assign({ name: text(given.name), type: typeAmong(given.type, analysisMacro_1.MACRO_INPUT_TYPES, 'any'), description: text(given.description), required: !isTrue(given.optional) }, (position !== undefined ? { position } : {}));
}
exports.macroInputOf = macroInputOf;
/** The choices of a MACRO_PARAMETER: "a, b, c" → ["a", "b", "c"]; none when blank. */
function macroParameterChoices(value) {
    return text(value).split(',').map((choice) => choice.trim()).filter(Boolean);
}
exports.macroParameterChoices = macroParameterChoices;
/** The parameter a MACRO_PARAMETER block declares, as a block's parameter is declared. */
function macroParameterOf(parameters) {
    var _a;
    const given = parameters !== null && parameters !== void 0 ? parameters : {};
    const type = typeAmong(given.type, analysisMacro_1.MACRO_PARAMETER_TYPES, 'string');
    const choices = macroParameterChoices(given.choices);
    const position = numberOf(given.position);
    const rawDefault = given.default;
    let fallback;
    if (rawDefault !== undefined && rawDefault !== null && text(rawDefault) !== '') {
        if (type === 'number')
            fallback = (_a = numberOf(rawDefault)) !== null && _a !== void 0 ? _a : text(rawDefault);
        else if (type === 'boolean')
            fallback = /^(true|false)$/i.test(text(rawDefault)) ? text(rawDefault).toLowerCase() === 'true' : text(rawDefault);
        else
            fallback = text(rawDefault);
    }
    return Object.assign(Object.assign(Object.assign({ name: text(given.name), type, description: text(given.description), required: isTrue(given.required) }, (choices.length ? { options: type === 'number' ? choices.map((choice) => { var _a; return (_a = numberOf(choice)) !== null && _a !== void 0 ? _a : choice; }) : choices } : {})), (fallback !== undefined ? { default: fallback } : {})), (position !== undefined ? { position } : {}));
}
exports.macroParameterOf = macroParameterOf;
/**
 * In the order a builder lists them: those with a `position` first, by it, then the others as
 * declared. The `position` is dropped: it is the order now.
 */
function inDeclaredOrder(items) {
    return items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => {
        var _a, _b;
        const pa = (_a = a.item.position) !== null && _a !== void 0 ? _a : Number.POSITIVE_INFINITY;
        const pb = (_b = b.item.position) !== null && _b !== void 0 ? _b : Number.POSITIVE_INFINITY;
        return pa !== pb ? pa - pb : a.index - b.index;
    })
        .map(({ item }) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { position } = item, rest = __rest(item, ["position"]);
        return rest;
    });
}
exports.inDeclaredOrder = inDeclaredOrder;
//# sourceMappingURL=macroInterface.js.map