/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode, SpinalContext } from 'spinal-env-viewer-graph-service';
import { runWithConcurrency } from '../../services/concurrency';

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

const parseRegex = (source: string, flags: string, where: string): RegExp => {
  try {
    return new RegExp(source, flags);
  } catch (error) {
    throw new Error(`${where}: invalid regex /${source}/${flags}: ${error instanceof Error ? error.message : String(error)}`);
  }
};

/** Splits `rest` into its bracketed filters, balancing nested brackets (a regex's `[0-9]`) and skipping `\]`. */
function splitFilters(rest: string, where: string): string[] {
  const filters: string[] = [];
  let i = 0;
  while (i < rest.length) {
    if (/\s/.test(rest[i])) { i++; continue; }
    if (rest[i] !== '[') throw new Error(`${where}: expected a filter in brackets, e.g. [name ~ ^Bureau], at "${rest.slice(i)}"`);
    let depth = 0;
    let j = i;
    for (; j < rest.length; j++) {
      const c = rest[j];
      if (c === '\\') { j++; continue; }
      if (c === '[') depth++;
      else if (c === ']' && --depth === 0) break;
    }
    if (depth !== 0) throw new Error(`${where}: a filter's "[" is never closed`);
    filters.push(rest.slice(i + 1, j).trim());
    i = j + 1;
  }
  return filters;
}

function parseFilter(text: string, where: string): PathFilter | 'first' {
  if (text.toLowerCase() === 'first') return 'first';
  const match = /^([^\s=!~]+)\s*(!=|!~|=|~)\s*(.*)$/.exec(text);
  if (!match) {
    throw new Error(`${where}: cannot read the filter [${text}] — write [key = value], [key ~ regex], [key != value], [key !~ regex] or [first]`);
  }
  const [, key, op, value] = match;
  const filter: PathFilter = { key, op: op as PathFilter['op'], value: value.trim() };
  if (op === '~' || op === '!~') filter.regex = parseRegex(filter.value, '', where);
  return filter;
}

/** Reads a path (see PathStep). Throws an error naming the line for anything it cannot read. */
export function parseNodePath(path: string): PathStep[] {
  const steps: PathStep[] = [];
  String(path ?? '').split(/\r?\n/).forEach((raw, index) => {
    const text = raw.trim();
    if (!text || text.startsWith('#')) return;
    const where = `path line ${index + 1} "${text}"`;
    let rest = text;
    const up = rest.startsWith('^');
    if (up) rest = rest.slice(1).trimStart();

    let relation: string | RegExp | undefined;
    if (rest.startsWith('/')) {
      const close = (() => {
        for (let i = 1; i < rest.length; i++) {
          if (rest[i] === '\\') { i++; continue; }
          if (rest[i] === '/') return i;
        }
        return -1;
      })();
      if (close < 0) throw new Error(`${where}: the relation regex has no closing "/"`);
      const flags = /^[a-z]*/.exec(rest.slice(close + 1))![0];
      relation = parseRegex(rest.slice(1, close), flags, where);
      rest = rest.slice(close + 1 + flags.length);
    } else {
      const name = /^[^\s[]+/.exec(rest)?.[0];
      if (!name) throw new Error(`${where}: a step starts with the relation to follow`);
      relation = name === '*' ? undefined : name;
      rest = rest.slice(name.length);
    }

    const filters: PathFilter[] = [];
    let first = false;
    for (const filterText of splitFilters(rest, where)) {
      const filter = parseFilter(filterText, where);
      if (filter === 'first') first = true;
      else filters.push(filter);
    }
    steps.push({ line: index + 1, text, up, relation, filters, first });
  });
  if (steps.length === 0) throw new Error('the path has no step: write one relation per line, e.g. "hasGeographicFloor"');
  return steps;
}

/** The value a filter tests: the node type, or an info property as text (undefined when absent). */
function filterValue(node: SpinalNode<any>, key: string): string | undefined {
  if (key === 'type') return node.getType?.().get?.();
  const raw = (node.info as any)?.[key];
  const value = typeof raw?.get === 'function' ? raw.get() : raw;
  return value === undefined || value === null ? undefined : String(value);
}

export function passesFilters(node: SpinalNode<any>, filters: PathFilter[]): boolean {
  return filters.every((filter) => {
    const value = filterValue(node, filter.key);
    switch (filter.op) {
      case '=': return value === filter.value;
      case '!=': return value !== filter.value;
      case '~': return value !== undefined && filter.regex!.test(value);
      case '!~': return value === undefined || !filter.regex!.test(value);
    }
  });
}

/**
 * The names of the relations a step follows from a node, read from the node itself (no load):
 * its children's relations, or its parents' going up.
 */
function relationNamesOf(node: SpinalNode<any>, step: PathStep): string[] {
  const names: string[] = step.up ? Array.from((node as any).parents?.keys?.() ?? []) : node.getRelationNames();
  const relation = step.relation;
  if (relation === undefined) return names;
  if (typeof relation === 'string') return names.includes(relation) ? [relation] : [];
  return names.filter((name) => {
    relation.lastIndex = 0;
    return relation.test(name);
  });
}

/**
 * The nodes one step reaches from one node: only through the relations it names, matched here
 * so that a regex means the same with or without a context (the graph library anchors it in a
 * context and drops its flags), and a node without such a relation loads nothing.
 */
function follow(node: SpinalNode<any>, step: PathStep, context?: SpinalContext<any>): Promise<SpinalNode<any>[]> {
  const names = relationNamesOf(node, step);
  if (names.length === 0) return Promise.resolve([]);
  if (context) {
    return step.up ? (node as any).getParentsInContext(context, names) : node.getChildrenInContext(context, names);
  }
  return step.up ? node.getParents(names) : node.getChildren(names);
}

/** How many nodes of a level load their relations at once. */
export const PATH_LOAD_CONCURRENCY = 20;

/**
 * Follows the path from the start nodes, level by level: at each step only the relations it names
 * are loaded, only from the nodes kept at the step before, and the step's filters apply before the
 * next step goes on. A node reached twice at a level is kept once. Stops early when a level is
 * empty; a `[first]` step goes through its nodes one at a time and stops at the first match.
 *
 * Returns the nodes of the last step, and how many each step kept (for messages).
 */
export async function followNodePath(
  starts: SpinalNode<any>[],
  steps: PathStep[],
  context?: SpinalContext<any>
): Promise<{ nodes: SpinalNode<any>[]; counts: number[] }> {
  let current = starts;
  const counts: number[] = [];
  for (const step of steps) {
    if (current.length === 0) {
      counts.push(0);
      continue;
    }
    const seen = new Set<string>();
    const keep = (nodes: SpinalNode<any>[], into: SpinalNode<any>[]): void => {
      for (const node of nodes) {
        if (!node) continue;
        const id = node.getId().get();
        if (seen.has(id) || !passesFilters(node, step.filters)) continue;
        seen.add(id);
        into.push(node);
      }
    };

    const next: SpinalNode<any>[] = [];
    if (step.first) {
      for (const node of current) {
        keep(await follow(node, step, context), next);
        if (next.length > 0) break;
      }
      next.splice(1);
    } else {
      const reached = await runWithConcurrency(current, { mode: 'BOUNDED', limit: PATH_LOAD_CONCURRENCY }, (node) =>
        follow(node, step, context)
      );
      for (const nodes of reached) keep(nodes, next);
    }
    counts.push(next.length);
    current = next;
  }
  return { nodes: current, counts };
}
