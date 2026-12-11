"use strict";
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runDurations = exports.decodeRunStats = exports.encodeRunStats = exports.addRunToStats = exports.emptyRunStats = exports.RUN_STATS_ERROR_CHARS = exports.RUN_STATS_RECENT = void 0;
const core_1 = require("../algorithms/definitions/core");
/**
 * The run statistics an analysis keeps beside its execution reports (AnalysisReportService): one
 * small record, updated at every run — by the organ on its triggers, or through the API — whether
 * the report of that run is kept or not. The reports are the last few runs in detail; this is
 * what stays true over months: when the analysis last ran, last succeeded, last failed and why,
 * last wrote something, how long its runs take. The run health (AnalysisHealthService) reads it.
 *
 * Pure functions: the record in, the record out. Stored as one JSON text, overwritten in place.
 */
/** Runs kept in `recent`: enough for durations and a trend, small enough to rewrite at every run. */
exports.RUN_STATS_RECENT = 60;
/** Characters kept of the last failure's message. */
exports.RUN_STATS_ERROR_CHARS = 400;
const STREAK_CAP = 1000000;
function emptyRunStats(since) {
    return {
        version: 1,
        since,
        totals: { runs: 0, success: 0, partial: 0, error: 0, skipped: 0 },
        streaks: { failed: 0, empty: 0, writingBefore: 0 },
        pendingSkips: 0,
        recent: [],
    };
}
exports.emptyRunStats = emptyRunStats;
/**
 * The statistics with one more run: the report's summary is all it reads. A skipped run only
 * counts as such — it is no run. Returns a new record.
 */
function addRunToStats(previous, report) {
    var _a, _b, _c;
    const base = previous !== null && previous !== void 0 ? previous : emptyRunStats(report.startedAt);
    const stats = Object.assign(Object.assign({}, base), { totals: Object.assign({}, base.totals), streaks: Object.assign({}, base.streaks), recent: [...base.recent] });
    if (report.status === 'skipped') {
        stats.totals.skipped++;
        stats.lastSkippedAt = report.finishedAt;
        stats.pendingSkips++;
        return stats;
    }
    const writes = (0, core_1.countRunEffects)(report.effects);
    const sample = Object.assign(Object.assign({ at: report.finishedAt, durationMs: report.durationMs, status: report.status, workNodes: report.counts.workNodes, writes, source: (_b = (_a = report.source) === null || _a === void 0 ? void 0 : _a.kind) !== null && _b !== void 0 ? _b : 'other' }, (report.workNode ? { single: true } : {})), (stats.pendingSkips > 0 ? { skips: stats.pendingSkips } : {}));
    stats.pendingSkips = 0;
    stats.totals.runs++;
    stats.totals[sample.status]++;
    stats.lastRun = sample;
    if (sample.status === 'success') {
        stats.lastSuccessAt = sample.at;
    }
    else {
        const error = (_c = report.error) !== null && _c !== void 0 ? _c : report.firstFailure;
        stats.lastFailure = Object.assign({ at: sample.at, status: sample.status }, (error ? { error: error.length > exports.RUN_STATS_ERROR_CHARS ? `${error.slice(0, exports.RUN_STATS_ERROR_CHARS)}…` : error } : {}));
    }
    stats.streaks.failed = sample.status === 'error' ? Math.min(stats.streaks.failed + 1, STREAK_CAP) : 0;
    if (writes > 0) {
        stats.lastWriteAt = sample.at;
        // The first run that writes again closes the streak of empty runs, and the count before it.
        if (stats.streaks.empty > 0)
            stats.streaks = Object.assign(Object.assign({}, stats.streaks), { empty: 0, writingBefore: 0 });
        stats.streaks.writingBefore = Math.min(stats.streaks.writingBefore + 1, STREAK_CAP);
    }
    else if (sample.status !== 'error') {
        // A run in error wrote nothing because it failed: that is the failure's story, not this one's.
        stats.streaks.empty = Math.min(stats.streaks.empty + 1, STREAK_CAP);
    }
    stats.recent.push(sample);
    if (stats.recent.length > exports.RUN_STATS_RECENT)
        stats.recent = stats.recent.slice(-exports.RUN_STATS_RECENT);
    return stats;
}
exports.addRunToStats = addRunToStats;
// ─────────────────────────────────────────────────────
//  STORAGE FORM
// ─────────────────────────────────────────────────────
const STATUS_CODES = { success: 0, partial: 1, error: 2 };
const STATUS_BY_CODE = ['success', 'partial', 'error'];
const SOURCE_CODES = { organ: 0, api: 1, other: 2 };
const SOURCE_BY_CODE = ['organ', 'api', 'other'];
const storeSample = (sample) => {
    var _a, _b;
    return [
        sample.at,
        sample.durationMs,
        STATUS_CODES[sample.status],
        sample.workNodes,
        sample.writes,
        (_a = SOURCE_CODES[sample.source]) !== null && _a !== void 0 ? _a : 2,
        sample.single ? 1 : 0,
        (_b = sample.skips) !== null && _b !== void 0 ? _b : 0,
    ];
};
function readSample(stored) {
    var _a;
    if (!Array.isArray(stored) || stored.length < 5)
        return undefined;
    const [at, durationMs, status, workNodes, writes, source, single, skips] = stored.map(Number);
    if (!Number.isFinite(at) || !STATUS_BY_CODE[status])
        return undefined;
    return Object.assign(Object.assign({ at, durationMs: Number.isFinite(durationMs) ? durationMs : 0, status: STATUS_BY_CODE[status], workNodes: Number.isFinite(workNodes) ? workNodes : 0, writes: Number.isFinite(writes) ? writes : 0, source: (_a = SOURCE_BY_CODE[source]) !== null && _a !== void 0 ? _a : 'other' }, (single ? { single: true } : {})), (skips > 0 ? { skips } : {}));
}
/** The statistics as the text kept in the graph: the runs as short arrays. */
function encodeRunStats(stats) {
    const { recent, lastRun } = stats, rest = __rest(stats, ["recent", "lastRun"]);
    return JSON.stringify(Object.assign(Object.assign(Object.assign({}, rest), (lastRun ? { lastRun: storeSample(lastRun) } : {})), { recent: recent.map(storeSample) }));
}
exports.encodeRunStats = encodeRunStats;
/** The statistics from the text kept in the graph; undefined when there is none, or it cannot be read. */
function decodeRunStats(text) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    if (typeof text !== 'string' || !text)
        return undefined;
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch (_j) {
        return undefined;
    }
    if (!raw || typeof raw !== 'object' || raw.version !== 1 || typeof raw.since !== 'number')
        return undefined;
    const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
    const optional = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    const lastRun = readSample(raw.lastRun);
    const lastFailure = raw.lastFailure && typeof raw.lastFailure === 'object' && typeof raw.lastFailure.at === 'number'
        ? Object.assign({ at: raw.lastFailure.at, status: (raw.lastFailure.status === 'partial' ? 'partial' : 'error') }, (typeof raw.lastFailure.error === 'string' ? { error: raw.lastFailure.error } : {})) : undefined;
    return Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ version: 1, since: raw.since, totals: {
            runs: number((_a = raw.totals) === null || _a === void 0 ? void 0 : _a.runs),
            success: number((_b = raw.totals) === null || _b === void 0 ? void 0 : _b.success),
            partial: number((_c = raw.totals) === null || _c === void 0 ? void 0 : _c.partial),
            error: number((_d = raw.totals) === null || _d === void 0 ? void 0 : _d.error),
            skipped: number((_e = raw.totals) === null || _e === void 0 ? void 0 : _e.skipped),
        } }, (lastRun ? { lastRun } : {})), (optional(raw.lastSuccessAt) !== undefined ? { lastSuccessAt: raw.lastSuccessAt } : {})), (lastFailure ? { lastFailure } : {})), (optional(raw.lastSkippedAt) !== undefined ? { lastSkippedAt: raw.lastSkippedAt } : {})), (optional(raw.lastWriteAt) !== undefined ? { lastWriteAt: raw.lastWriteAt } : {})), { streaks: {
            failed: number((_f = raw.streaks) === null || _f === void 0 ? void 0 : _f.failed),
            empty: number((_g = raw.streaks) === null || _g === void 0 ? void 0 : _g.empty),
            writingBefore: number((_h = raw.streaks) === null || _h === void 0 ? void 0 : _h.writingBefore),
        }, pendingSkips: number(raw.pendingSkips), recent: (Array.isArray(raw.recent) ? raw.recent : []).map(readSample).filter((sample) => !!sample) });
}
exports.decodeRunStats = decodeRunStats;
/** How long the recent runs took; undefined when there is none. */
function runDurations(stats) {
    var _a;
    const durations = ((_a = stats === null || stats === void 0 ? void 0 : stats.recent) !== null && _a !== void 0 ? _a : []).map((sample) => sample.durationMs);
    if (durations.length === 0)
        return undefined;
    const sorted = [...durations].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
    return {
        count: durations.length,
        lastMs: durations[durations.length - 1],
        averageMs: Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length),
        p95Ms: p95,
        maxMs: sorted[sorted.length - 1],
    };
}
exports.runDurations = runDurations;
//# sourceMappingURL=runStats.js.map