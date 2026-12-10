/**
 * Regular expressions written by a user — a block's parameter — compiled so that a mistake says
 * which parameter of which block is wrong, at run time and when an analytic is saved
 * (AnalysisFactoryService.validateConfig, for the parameters declared with `format: 'regex'`).
 */
/**
 * Compiles `source` with `flags`, or throws `<label> /<source>/<flags>: <why>` — e.g.
 * `FIND_IN_CONTEXT: invalid "regexFilter" /(/: Invalid regular expression: /(/: Unterminated group`.
 */
export declare function compileRegex(source: string, flags: string | undefined, label: string): RegExp;
/** Checks regex flags ("i", "gi", …), or throws `<label> "<flags>": <why>`. */
export declare function checkRegexFlags(flags: string, label: string): void;
/**
 * The regex of a block's parameter. An invalid one fails the block with a message naming the
 * parameter: `GET_NODE_CHILDREN: invalid "regex" /(/: …`. With `flags` (MATCHES_REGEX), bad flags
 * name their own parameter.
 */
export declare function parameterRegex(blockName: string, parameter: string, source: string, flags?: {
    parameter: string;
    value: string;
}): RegExp;
/** The optional regex of a parameter: undefined when the parameter is empty. */
export declare function optionalParameterRegex(blockName: string, parameter: string, raw: unknown): RegExp | undefined;
/**
 * The text a regex filter tests on a node: its info property, a number or a boolean as its text.
 * Undefined when the node has no such property, or it holds no plain value (an object, a list).
 */
export declare function infoText(node: any, property: string): string | undefined;
/** Whether the node's info property, as text (see infoText), matches the regex. */
export declare function infoMatches(node: any, property: string, regex: RegExp): boolean;
