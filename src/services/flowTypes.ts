/**
 * The types that flow along a wire, compared the way the builder compares them when a link is
 * drawn (areFlowTypesCompatible in its algoCatalog), so that saving refuses what drawing refuses.
 */

/** A type as compared: lower case, no spaces; "Array<X>" → "x[]"; "*", "unknown", "mixed" → "any"; "array" → "any[]". */
export function flowTypeKey(type: unknown): string {
  const normalized = (String(type ?? 'any').trim() || 'any').toLowerCase().replace(/\s+/g, '');
  const arrayOf = /^array<(.+)>$/.exec(normalized);
  if (arrayOf) return `${arrayOf[1]}[]`;
  if (normalized === '*' || normalized === 'unknown' || normalized === 'mixed') return 'any';
  if (normalized === 'array') return 'any[]';
  return normalized;
}

/**
 * Whether an output of type `source` can feed an input that takes `target`: the same type, "any"
 * on either side, or a list into "any[]" (and "any[]" into a list).
 */
export function areFlowTypesCompatible(source: unknown, target: unknown): boolean {
  const from = flowTypeKey(source);
  const to = flowTypeKey(target);
  if (from === to || from === 'any' || to === 'any') return true;
  if (from.endsWith('[]') && to === 'any[]') return true;
  if (to.endsWith('[]') && from === 'any[]') return true;
  return false;
}

/** A node or a list of nodes: what feeds a block's inputs, never one of its parameters. */
export function isNodeFlowType(type: unknown): boolean {
  const key = flowTypeKey(type);
  return key === 'spinalnode' || key === 'spinalnode[]';
}
