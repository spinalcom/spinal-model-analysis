/**
 * The types that flow along a wire, compared the way the builder compares them when a link is
 * drawn (areFlowTypesCompatible in its algoCatalog), so that saving refuses what drawing refuses.
 */
/** A type as compared: lower case, no spaces; "Array<X>" → "x[]"; "*", "unknown", "mixed" → "any"; "array" → "any[]". */
export declare function flowTypeKey(type: unknown): string;
/**
 * Whether an output of type `source` can feed an input that takes `target`: the same type, "any"
 * on either side, or a list into "any[]" (and "any[]" into a list).
 */
export declare function areFlowTypesCompatible(source: unknown, target: unknown): boolean;
/** A node or a list of nodes: what feeds a block's inputs, never one of its parameters. */
export declare function isNodeFlowType(type: unknown): boolean;
