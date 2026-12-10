import { IConcurrencyConfig } from '../interfaces/IAnalysisConfigJSON';
/**
 * Shared concurrency primitives, used both for dispatching an analysis across its work
 * nodes and for dispatching a FOREACH block across its iteration elements.
 */
/**
 * Dispatches a task over a list of items according to the resolved concurrency strategy,
 * preserving input order in the returned results array (results are index-aligned with
 * `items`, regardless of completion order).
 *
 * - `SEQUENTIAL` — one at a time (awaits each before starting the next). A rejecting task
 *   aborts immediately, exactly like a plain `for … await` loop.
 * - `FULL`       — all at once (`limit` effectively = item count).
 * - `BOUNDED`    — a worker pool of at most `limit` in flight at any time.
 *
 * In the parallel modes a rejecting task propagates (the batch fails), but tasks already
 * in flight are not cancelled — inherent to running them concurrently.
 */
export declare function runWithConcurrency<T, R>(items: T[], concurrency: Required<IConcurrencyConfig>, task: (item: T, index: number) => Promise<R>): Promise<R[]>;
/**
 * How many nodes of a list load from the hub at once, in a block given a list of nodes
 * (GET_NODE_CHILDREN, GET_NODE_PARENTS, FIND_IN_CONTEXT, each level of GET_NODES_BY_PATH). A list of
 * 2 000 equipments would otherwise send 2 000 loads to the hub in the same instant.
 */
export declare const NODE_LOAD_CONCURRENCY = 20;
/**
 * Runs `load` on every node of a list, NODE_LOAD_CONCURRENCY at a time, and returns the results
 * in the order of the list.
 */
export declare function loadForEachNode<T, R>(nodes: T[], load: (node: T, index: number) => Promise<R>): Promise<R[]>;
/**
 * Runs `task` once every earlier task with the same `key` has settled (in this process), so
 * tasks sharing a key never interleave. Needed wherever a check-then-write must be atomic while
 * FOREACH iterations run in parallel — e.g. get-or-create a node: two iterations could otherwise
 * both see "missing" and both create it. Tasks with different keys still run concurrently.
 */
export declare function withKeyLock<T>(key: string, task: () => Promise<T>): Promise<T>;
/**
 * Normalizes a FOREACH block's (possibly absent / partial) concurrency config into a
 * complete `{ mode, limit }`. Unlike the analysis-level default (BOUNDED), a FOREACH with
 * no config runs **SEQUENTIAL** — preserving the historical one-at-a-time behavior, so a
 * FOREACH only parallelizes when its config explicitly opts in.
 */
export declare function normalizeForeachConcurrency(concurrency?: IConcurrencyConfig): Required<IConcurrencyConfig>;
