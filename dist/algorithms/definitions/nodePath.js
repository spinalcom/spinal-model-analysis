"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.followNodePath = exports.PATH_LOAD_CONCURRENCY = exports.passesFilters = exports.parseNodePath = void 0;
const concurrency_1 = require("../../services/concurrency");
const parseRegex = (source, flags, where) => {
    try {
        return new RegExp(source, flags);
    }
    catch (error) {
        throw new Error(`${where}: invalid regex /${source}/${flags}: ${error instanceof Error ? error.message : String(error)}`);
    }
};
/** Splits `rest` into its bracketed filters, balancing nested brackets (a regex's `[0-9]`) and skipping `\]`. */
function splitFilters(rest, where) {
    const filters = [];
    let i = 0;
    while (i < rest.length) {
        if (/\s/.test(rest[i])) {
            i++;
            continue;
        }
        if (rest[i] !== '[')
            throw new Error(`${where}: expected a filter in brackets, e.g. [name ~ ^Bureau], at "${rest.slice(i)}"`);
        let depth = 0;
        let j = i;
        for (; j < rest.length; j++) {
            const c = rest[j];
            if (c === '\\') {
                j++;
                continue;
            }
            if (c === '[')
                depth++;
            else if (c === ']' && --depth === 0)
                break;
        }
        if (depth !== 0)
            throw new Error(`${where}: a filter's "[" is never closed`);
        filters.push(rest.slice(i + 1, j).trim());
        i = j + 1;
    }
    return filters;
}
function parseFilter(text, where) {
    if (text.toLowerCase() === 'first')
        return 'first';
    const match = /^([^\s=!~]+)\s*(!=|!~|=|~)\s*(.*)$/.exec(text);
    if (!match) {
        throw new Error(`${where}: cannot read the filter [${text}] — write [key = value], [key ~ regex], [key != value], [key !~ regex] or [first]`);
    }
    const [, key, op, value] = match;
    const filter = { key, op: op, value: value.trim() };
    if (op === '~' || op === '!~')
        filter.regex = parseRegex(filter.value, '', where);
    return filter;
}
/** Reads a path (see PathStep). Throws an error naming the line for anything it cannot read. */
function parseNodePath(path) {
    const steps = [];
    String(path !== null && path !== void 0 ? path : '').split(/\r?\n/).forEach((raw, index) => {
        var _a;
        const text = raw.trim();
        if (!text || text.startsWith('#'))
            return;
        const where = `path line ${index + 1} "${text}"`;
        let rest = text;
        const up = rest.startsWith('^');
        if (up)
            rest = rest.slice(1).trimStart();
        let relation;
        if (rest.startsWith('/')) {
            const close = (() => {
                for (let i = 1; i < rest.length; i++) {
                    if (rest[i] === '\\') {
                        i++;
                        continue;
                    }
                    if (rest[i] === '/')
                        return i;
                }
                return -1;
            })();
            if (close < 0)
                throw new Error(`${where}: the relation regex has no closing "/"`);
            const flags = /^[a-z]*/.exec(rest.slice(close + 1))[0];
            relation = parseRegex(rest.slice(1, close), flags, where);
            rest = rest.slice(close + 1 + flags.length);
        }
        else {
            const name = (_a = /^[^\s[]+/.exec(rest)) === null || _a === void 0 ? void 0 : _a[0];
            if (!name)
                throw new Error(`${where}: a step starts with the relation to follow`);
            relation = name === '*' ? undefined : name;
            rest = rest.slice(name.length);
        }
        const filters = [];
        let first = false;
        for (const filterText of splitFilters(rest, where)) {
            const filter = parseFilter(filterText, where);
            if (filter === 'first')
                first = true;
            else
                filters.push(filter);
        }
        steps.push({ line: index + 1, text, up, relation, filters, first });
    });
    if (steps.length === 0)
        throw new Error('the path has no step: write one relation per line, e.g. "hasGeographicFloor"');
    return steps;
}
exports.parseNodePath = parseNodePath;
/** The value a filter tests: the node type, or an info property as text (undefined when absent). */
function filterValue(node, key) {
    var _a, _b, _c, _d;
    if (key === 'type')
        return (_c = (_a = node.getType) === null || _a === void 0 ? void 0 : (_b = _a.call(node)).get) === null || _c === void 0 ? void 0 : _c.call(_b);
    const raw = (_d = node.info) === null || _d === void 0 ? void 0 : _d[key];
    const value = typeof (raw === null || raw === void 0 ? void 0 : raw.get) === 'function' ? raw.get() : raw;
    return value === undefined || value === null ? undefined : String(value);
}
function passesFilters(node, filters) {
    return filters.every((filter) => {
        const value = filterValue(node, filter.key);
        switch (filter.op) {
            case '=': return value === filter.value;
            case '!=': return value !== filter.value;
            case '~': return value !== undefined && filter.regex.test(value);
            case '!~': return value === undefined || !filter.regex.test(value);
        }
    });
}
exports.passesFilters = passesFilters;
/**
 * The names of the relations a step follows from a node, read from the node itself (no load):
 * its children's relations, or its parents' going up.
 */
function relationNamesOf(node, step) {
    var _a, _b, _c;
    const names = step.up ? Array.from((_c = (_b = (_a = node.parents) === null || _a === void 0 ? void 0 : _a.keys) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : []) : node.getRelationNames();
    const relation = step.relation;
    if (relation === undefined)
        return names;
    if (typeof relation === 'string')
        return names.includes(relation) ? [relation] : [];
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
function follow(node, step, context) {
    const names = relationNamesOf(node, step);
    if (names.length === 0)
        return Promise.resolve([]);
    if (context) {
        return step.up ? node.getParentsInContext(context, names) : node.getChildrenInContext(context, names);
    }
    return step.up ? node.getParents(names) : node.getChildren(names);
}
/** How many nodes of a level load their relations at once. */
exports.PATH_LOAD_CONCURRENCY = 20;
/**
 * Follows the path from the start nodes, level by level: at each step only the relations it names
 * are loaded, only from the nodes kept at the step before, and the step's filters apply before the
 * next step goes on. A node reached twice at a level is kept once. Stops early when a level is
 * empty; a `[first]` step goes through its nodes one at a time and stops at the first match.
 *
 * Returns the nodes of the last step, and how many each step kept (for messages).
 */
function followNodePath(starts, steps, context) {
    return __awaiter(this, void 0, void 0, function* () {
        let current = starts;
        const counts = [];
        for (const step of steps) {
            if (current.length === 0) {
                counts.push(0);
                continue;
            }
            const seen = new Set();
            const keep = (nodes, into) => {
                for (const node of nodes) {
                    if (!node)
                        continue;
                    const id = node.getId().get();
                    if (seen.has(id) || !passesFilters(node, step.filters))
                        continue;
                    seen.add(id);
                    into.push(node);
                }
            };
            const next = [];
            if (step.first) {
                for (const node of current) {
                    keep(yield follow(node, step, context), next);
                    if (next.length > 0)
                        break;
                }
                next.splice(1);
            }
            else {
                const reached = yield (0, concurrency_1.runWithConcurrency)(current, { mode: 'BOUNDED', limit: exports.PATH_LOAD_CONCURRENCY }, (node) => follow(node, step, context));
                for (const nodes of reached)
                    keep(nodes, next);
            }
            counts.push(next.length);
            current = next;
        }
        return { nodes: current, counts };
    });
}
exports.followNodePath = followNodePath;
//# sourceMappingURL=nodePath.js.map