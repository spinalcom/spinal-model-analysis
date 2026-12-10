/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Regular expressions written by a user — a block's parameter — compiled so that a mistake says
 * which parameter of which block is wrong, at run time and when an analytic is saved
 * (AnalysisFactoryService.validateConfig, for the parameters declared with `format: 'regex'`).
 */

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Compiles `source` with `flags`, or throws `<label> /<source>/<flags>: <why>` — e.g.
 * `FIND_IN_CONTEXT: invalid "regexFilter" /(/: Invalid regular expression: /(/: Unterminated group`.
 */
export function compileRegex(source: string, flags: string | undefined, label: string): RegExp {
  try {
    return new RegExp(source, flags || undefined);
  } catch (error) {
    throw new Error(`${label} /${source}/${flags ?? ''}: ${reasonOf(error)}`);
  }
}

/** Checks regex flags ("i", "gi", …), or throws `<label> "<flags>": <why>`. */
export function checkRegexFlags(flags: string, label: string): void {
  try {
    new RegExp('', flags);
  } catch (error) {
    throw new Error(`${label} "${flags}": ${reasonOf(error)}`);
  }
}

/**
 * The regex of a block's parameter. An invalid one fails the block with a message naming the
 * parameter: `GET_NODE_CHILDREN: invalid "regex" /(/: …`. With `flags` (MATCHES_REGEX), bad flags
 * name their own parameter.
 */
export function parameterRegex(
  blockName: string,
  parameter: string,
  source: string,
  flags?: { parameter: string; value: string }
): RegExp {
  if (flags?.value) checkRegexFlags(flags.value, `${blockName}: invalid "${flags.parameter}"`);
  return compileRegex(source, flags?.value, `${blockName}: invalid "${parameter}"`);
}

/** The optional regex of a parameter: undefined when the parameter is empty. */
export function optionalParameterRegex(blockName: string, parameter: string, raw: unknown): RegExp | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  return parameterRegex(blockName, parameter, String(raw));
}

/**
 * The text a regex filter tests on a node: its info property, a number or a boolean as its text.
 * Undefined when the node has no such property, or it holds no plain value (an object, a list).
 */
export function infoText(node: any, property: string): string | undefined {
  const raw = node?.info?.[property];
  const value = typeof raw?.get === 'function' ? raw.get() : raw;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/** Whether the node's info property, as text (see infoText), matches the regex. */
export function infoMatches(node: any, property: string, regex: RegExp): boolean {
  const text = infoText(node, property);
  if (text === undefined) return false;
  regex.lastIndex = 0;
  return regex.test(text);
}
