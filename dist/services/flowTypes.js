"use strict";
/**
 * The types that flow along a wire, compared the way the builder compares them when a link is
 * drawn (areFlowTypesCompatible in its algoCatalog), so that saving refuses what drawing refuses.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNodeFlowType = exports.areFlowTypesCompatible = exports.flowTypeKey = void 0;
/** A type as compared: lower case, no spaces; "Array<X>" → "x[]"; "*", "unknown", "mixed" → "any"; "array" → "any[]". */
function flowTypeKey(type) {
    const normalized = (String(type !== null && type !== void 0 ? type : 'any').trim() || 'any').toLowerCase().replace(/\s+/g, '');
    const arrayOf = /^array<(.+)>$/.exec(normalized);
    if (arrayOf)
        return `${arrayOf[1]}[]`;
    if (normalized === '*' || normalized === 'unknown' || normalized === 'mixed')
        return 'any';
    if (normalized === 'array')
        return 'any[]';
    return normalized;
}
exports.flowTypeKey = flowTypeKey;
/**
 * Whether an output of type `source` can feed an input that takes `target`: the same type, "any"
 * on either side, or a list into "any[]" (and "any[]" into a list).
 */
function areFlowTypesCompatible(source, target) {
    const from = flowTypeKey(source);
    const to = flowTypeKey(target);
    if (from === to || from === 'any' || to === 'any')
        return true;
    if (from.endsWith('[]') && to === 'any[]')
        return true;
    if (to.endsWith('[]') && from === 'any[]')
        return true;
    return false;
}
exports.areFlowTypesCompatible = areFlowTypesCompatible;
/** A node or a list of nodes: what feeds a block's inputs, never one of its parameters. */
function isNodeFlowType(type) {
    const key = flowTypeKey(type);
    return key === 'spinalnode' || key === 'spinalnode[]';
}
exports.isNodeFlowType = isNodeFlowType;
//# sourceMappingURL=flowTypes.js.map