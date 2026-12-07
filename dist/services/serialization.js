"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeExecutionResult = exports.compactValue = exports.serializeExecutionValue = void 0;
/**
 * Serialization for analysis execution results.
 *
 * Block outputs can be values that are NOT safe to hand to JSON.stringify: SpinalNodes and
 * spinal-core Models carry `_parents` back-references (cycles), and some blocks emit opaque
 * runtime handles (e.g. the Excel workbook from LOAD_EXCEL, which wraps a live
 * ExcelJS workbook + a Buffer). This module owns the block-output shapes, so it owns how they
 * serialize — both the api-server (execute route) and spinal-organ-analysis import these
 * instead of re-implementing the knowledge of what a "block output" can be.
 *
 * The result is a plain, JSON-safe structure. Non-primitive values become compact descriptors:
 *   - SpinalNode          → { id, name, type, server_id }
 *   - spinal Model        → its primitive value, or { _model: "<ClassName>" }
 *   - Excel workbook       → { _excelWorkbook: { source, variables } }
 *   - Buffer               → { _buffer: { bytes } }
 *   - cyclic reference     → { _circular: true }
 */
/** Duck-typed SpinalNode check (robust across package copies — avoids instanceof pitfalls). */
function isSpinalNode(value) {
    return (Boolean(value) &&
        typeof value === 'object' &&
        typeof value.getId === 'function' &&
        typeof value.getName === 'function' &&
        typeof value.getType === 'function');
}
function serializeNode(node) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    return {
        id: (_c = (_b = (_a = node === null || node === void 0 ? void 0 : node.getId) === null || _a === void 0 ? void 0 : _a.call(node)) === null || _b === void 0 ? void 0 : _b.get) === null || _c === void 0 ? void 0 : _c.call(_b),
        name: (_f = (_e = (_d = node === null || node === void 0 ? void 0 : node.getName) === null || _d === void 0 ? void 0 : _d.call(node)) === null || _e === void 0 ? void 0 : _e.get) === null || _f === void 0 ? void 0 : _f.call(_e),
        type: (_j = (_h = (_g = node === null || node === void 0 ? void 0 : node.getType) === null || _g === void 0 ? void 0 : _g.call(node)) === null || _h === void 0 ? void 0 : _h.get) === null || _j === void 0 ? void 0 : _j.call(_h),
        server_id: node === null || node === void 0 ? void 0 : node._server_id,
    };
}
/** The workbook handle produced by the Excel blocks (see excel.algorithms.ts). */
function isExcelHandle(value) {
    return Boolean(value) && typeof value === 'object' && value.__excelHandle === true;
}
function serializeExcelHandle(handle) {
    var _a;
    let variables = [];
    try {
        if ((handle === null || handle === void 0 ? void 0 : handle.filler) && typeof handle.filler.getVariables === 'function') {
            variables = handle.filler.getVariables();
        }
    }
    catch (_b) {
        /* ignore — descriptor stays best-effort */
    }
    return {
        _excelWorkbook: {
            source: (_a = handle === null || handle === void 0 ? void 0 : handle.sourceName) !== null && _a !== void 0 ? _a : null,
            variables,
        },
    };
}
/**
 * Converts a single block-output value into a JSON-safe form. Recurses into arrays and plain
 * objects (cycle-guarded) so nested nodes/models/handles are handled wherever they appear.
 */
function serializeExecutionValue(value, seen) {
    var _a, _b;
    if (value === null || value === undefined)
        return value;
    if (typeof value !== 'object')
        return value; // string | number | boolean | bigint | symbol → as-is
    if (isSpinalNode(value))
        return serializeNode(value);
    if (isExcelHandle(value))
        return serializeExcelHandle(value);
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
        return { _buffer: { bytes: value.length } };
    }
    const visited = seen !== null && seen !== void 0 ? seen : new WeakSet();
    if (visited.has(value))
        return { _circular: true };
    visited.add(value);
    if (Array.isArray(value))
        return value.map((v) => serializeExecutionValue(v, visited));
    // spinal-core Model (Val / Str / Bool / SpinalBmsEndpoint / …): never emit the raw model —
    // its _parents form a cycle. Expose its primitive value, else a safe type descriptor.
    if (typeof value.get === 'function') {
        try {
            const got = value.get();
            const gt = typeof got;
            if (got === null || gt === 'string' || gt === 'number' || gt === 'boolean')
                return got;
        }
        catch (_c) {
            /* fall through to the descriptor */
        }
        return { _model: (_b = (_a = value.constructor) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : 'Model' };
    }
    // Plain object — rebuild it with serialized values (cycle-guarded).
    const out = {};
    for (const key of Object.keys(value)) {
        out[key] = serializeExecutionValue(value[key], visited);
    }
    return out;
}
exports.serializeExecutionValue = serializeExecutionValue;
/**
 * A value made JSON-safe and small: texts and arrays shortened, deep objects cut. An array
 * shortened is given as `{ _truncatedArray: { length, items } }`, so a reader can still say how
 * long it was. `flags.values` turns true when anything was shortened.
 */
function compactValue(value, limits, depth = 0, flags = { values: false }) {
    const plain = depth === 0 ? serializeExecutionValue(value) : value;
    if (plain === null || plain === undefined)
        return plain;
    if (typeof plain === 'string') {
        if (plain.length <= limits.maxStringChars)
            return plain;
        flags.values = true;
        return `${plain.slice(0, limits.maxStringChars)}…`;
    }
    if (typeof plain !== 'object')
        return plain;
    if (depth >= limits.maxDepth) {
        flags.values = true;
        return '…';
    }
    if (Array.isArray(plain)) {
        const items = plain.slice(0, limits.maxArrayItems).map((item) => compactValue(item, limits, depth + 1, flags));
        if (plain.length <= limits.maxArrayItems)
            return items;
        flags.values = true;
        return { _truncatedArray: { length: plain.length, items } };
    }
    const out = {};
    for (const [key, item] of Object.entries(plain)) {
        out[key] = compactValue(item, limits, depth + 1, flags);
    }
    return out;
}
exports.compactValue = compactValue;
function serializeRecord(record) {
    if (!record)
        return record;
    const out = {};
    for (const key of Object.keys(record)) {
        out[key] = serializeExecutionValue(record[key]);
    }
    return out;
}
/** A FOREACH / FILTER / IF trace, its elements and its blocks' outputs made JSON-safe, nested ones too. */
function serializeTrace(trace) {
    return Object.assign(Object.assign({}, trace), { runs: trace.runs.map((run) => (Object.assign(Object.assign(Object.assign(Object.assign({}, run), (run.item !== undefined ? { item: serializeExecutionValue(run.item) } : {})), { outputs: serializeRecord(run.outputs) }), (run.subWorkflows ? { subWorkflows: run.subWorkflows.map(serializeTrace) } : {})))) });
}
/**
 * Serializes a full AnalysisExecutionResult into a JSON-safe object, ready for res.json().
 * Per work node, its inputRegisters and executionOutputs are passed through
 * serializeExecutionValue — and, traced, the elements and outputs of its sub-workflows.
 */
function serializeExecutionResult(result) {
    return Object.assign(Object.assign({}, result), { results: result.results.map((r) => (Object.assign(Object.assign(Object.assign({}, r), { inputRegisters: serializeRecord(r.inputRegisters), executionOutputs: serializeRecord(r.executionOutputs) }), (r.subWorkflows ? { subWorkflows: r.subWorkflows.map(serializeTrace) } : {})))) });
}
exports.serializeExecutionResult = serializeExecutionResult;
//# sourceMappingURL=serialization.js.map