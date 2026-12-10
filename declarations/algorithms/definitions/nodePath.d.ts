import { SpinalNode, SpinalContext } from 'spinal-env-viewer-graph-service';
/**
 * A path through the graph for GET_NODES_BY_PATH: one step per line, each step one relation to
 * follow and the filters the nodes it reaches must pass.
 *
 *   hasGeographicBuilding
 *   hasGeographicFloor [name ~ ^Étage 2$]
 *   hasGeographicRoom [type = geographicRoom] [first]
 *   ^hasBimObject
 *
 * - The relation: its exact name, `/regex/` (matched anywhere in the name, like GET_NODE_CHILDREN's
 *   "regex"; flags after the closing slash), or `*` for every relation (loads them all).
 * - `^` in front follows the relation up, to the parents.
 * - Filters, all to pass: `[type = X]` on the node type; `[<info key> = value]`, `!=`, `~ regex`,
 *   `!~ regex` on an info property (name, id, …); `[first]` keeps the first node passing them.
 * - Empty lines and lines starting with `#` are skipped.
 */
export interface PathStep {
    /** The line of the path it was read from, from 1 — for error messages. */
    line: number;
    text: string;
    up: boolean;
    /** Undefined: every relation. */
    relation?: string | RegExp;
    filters: PathFilter[];
    first: boolean;
}
export interface PathFilter {
    key: string;
    op: '=' | '!=' | '~' | '!~';
    value: string;
    regex?: RegExp;
}
/** Reads a path (see PathStep). Throws an error naming the line for anything it cannot read. */
export declare function parseNodePath(path: string): PathStep[];
export declare function passesFilters(node: SpinalNode<any>, filters: PathFilter[]): boolean;
/** How many nodes of a level load their relations at once. */
export declare const PATH_LOAD_CONCURRENCY = 20;
/**
 * Follows the path from the start nodes, level by level: at each step only the relations it names
 * are loaded, only from the nodes kept at the step before, and the step's filters apply before the
 * next step goes on. A node reached twice at a level is kept once. Stops early when a level is
 * empty; a `[first]` step goes through its nodes one at a time and stops at the first match.
 *
 * Returns the nodes of the last step, and how many each step kept (for messages).
 */
export declare function followNodePath(starts: SpinalNode<any>[], steps: PathStep[], context?: SpinalContext<any>): Promise<{
    nodes: SpinalNode<any>[];
    counts: number[];
}>;
