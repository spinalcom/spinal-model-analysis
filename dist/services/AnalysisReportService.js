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
exports.DETAILED_REPORT_MAX_RUNS = exports.REPORT_LIMITS = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const crypto_1 = require("crypto");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const analysisReports_1 = require("../constants/analysisReports");
const serialization_1 = require("./serialization");
const concurrency_1 = require("./concurrency");
const version_1 = require("../version");
const runStats_1 = require("./runStats");
/**
 * Execution reports, kept to be read later: what each run of an analysis did — by the organ on
 * its triggers, or through the API (« Simuler ») — whether it ran or failed.
 *
 * An analysis keeps its last `keep` runs and its last `keepFailed` runs in error or partial
 * (IAnalysisConfigJSON.reports, 5 and 5 by default), so an error stays readable after newer
 * runs. They live in the graph, under the analysis node (relation
 * ANALYSIS_NODE_TO_REPORTS_RELATION, not in its context), so the organ and the api-server both
 * read and write them; an update of the analysis keeps them, its deletion drops them.
 *
 * Storage, built for a process that runs for months and a hub that keeps every model it is sent:
 * - a fixed set of slots (at most keep + keepFailed), each overwritten when its report goes —
 *   never a new model per run (the connector keeps every model it loads, the hub every model it
 *   receives);
 * - in each slot, a small summary (what a list shows) and the report behind a pointer, loaded
 *   only when that report is read;
 * - a report is made small before it is stored (REPORT_LIMITS): the failing work nodes first,
 *   long arrays and texts shortened, and parts left out if still too big;
 * - the triggers skipped in a row (a run was still in progress) are one report that counts them,
 *   so a trigger faster than its run does not push the real runs out of the reports kept.
 *
 * Beside the slots, the same model keeps the analysis's run statistics (runStats: one small text,
 * overwritten at every run, whatever the reports kept) and the time its run in progress started,
 * for the run health (AnalysisHealthService).
 */
/** How small a report is made before it is stored. */
exports.REPORT_LIMITS = {
    /** A report's size, in JSON characters, beyond which parts of it are left out. */
    maxChars: 100000,
    /** Work nodes kept in a report: those with a failure first. */
    maxWorkNodes: 50,
    /** Elements kept of an array in an output. */
    maxArrayItems: 50,
    /** Characters kept of a text in an output, or of an error. */
    maxStringChars: 1000,
    /** Depth of nested objects kept in an output. */
    maxDepth: 8,
    /** Failures kept per work node, when the report is still too big without its outputs. */
    maxFailuresPerWorkNode: 20,
};
/** Runs of a FOREACH / FILTER kept in a detailed report of the organ (IReportSettings.detailed). */
exports.DETAILED_REPORT_MAX_RUNS = 20;
const shorten = (text, max = exports.REPORT_LIMITS.maxStringChars) => text.length > max ? `${text.slice(0, max)}…` : text;
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const lockKey = (analysisNode) => `analysis-reports:${analysisNode.getId().get()}`;
class AnalysisReportService {
    constructor(nodeManager) {
        this.nodeManager = nodeManager;
    }
    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────
    /**
     * Builds the report of a run and keeps it, per the analysis's settings. Never throws: a
     * report that cannot be saved must not fail the run — it is logged. Returns the report when
     * it was kept.
     */
    record(analysisNode, input, settings) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const keep = settings !== null && settings !== void 0 ? settings : (yield this.nodeManager.getReportSettings(analysisNode));
                // With no report kept, only the summary is needed — for the statistics.
                const report = this.buildReport(analysisNode, input, keep.keep + keep.keepFailed > 0);
                return yield (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                    const element = yield this.getReportsElement(analysisNode, true);
                    // The statistics count every run, whatever the reports kept.
                    writeStats(element, (0, runStats_1.addRunToStats)(readStats(element), summaryOf(report)));
                    return this.keepReport(element, report, keep);
                }));
            }
            catch (error) {
                console.warn(`[AnalysisReport] The report of "${(_c = (_a = analysisNode.getName) === null || _a === void 0 ? void 0 : (_b = _a.call(analysisNode)).get) === null || _c === void 0 ? void 0 : _c.call(_b)}" could not be saved: ${messageOf(error)}`);
                return undefined;
            }
        });
    }
    /** The report of a run: its summary, and (unless `withResult` is false) its result made small enough to keep. */
    buildReport(analysisNode, input, withResult = true) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
        const finishedAt = (_a = input.finishedAt) !== null && _a !== void 0 ? _a : Date.now();
        const result = input.result;
        const failures = ((_b = result === null || result === void 0 ? void 0 : result.results) !== null && _b !== void 0 ? _b : []).flatMap((r) => { var _a; return (_a = r.blockFailures) !== null && _a !== void 0 ? _a : []; });
        const counts = {
            workNodes: (_c = result === null || result === void 0 ? void 0 : result.results.length) !== null && _c !== void 0 ? _c : 0,
            failedWorkNodes: ((_d = result === null || result === void 0 ? void 0 : result.results) !== null && _d !== void 0 ? _d : []).filter((r) => !r.success).length,
            blockErrors: failures.filter((f) => f.reason === 'error').length,
            skippedBlocks: failures.filter((f) => f.reason === 'skipped').length,
        };
        const error = input.skipped !== undefined
            ? `skipped: ${input.skipped}`
            : input.error !== undefined ? shorten(messageOf(input.error), 2000) : undefined;
        const workNode = typeof input.workNode === 'string' ? input.workNode : (_h = (_f = (_e = input.workNode) === null || _e === void 0 ? void 0 : _e.getName) === null || _f === void 0 ? void 0 : (_g = _f.call(_e)).get) === null || _h === void 0 ? void 0 : _h.call(_g);
        const trigger = (_j = result === null || result === void 0 ? void 0 : result.trigger) !== null && _j !== void 0 ? _j : (_k = input.execution) === null || _k === void 0 ? void 0 : _k.trigger;
        const report = Object.assign(Object.assign(Object.assign(Object.assign({ id: `${finishedAt.toString(36)}${(0, crypto_1.randomBytes)(4).toString('hex')}`, analysisId: analysisNode.getId().get(), analysisName: analysisNode.getName().get(), startedAt: input.startedAt, finishedAt, durationMs: Math.max(0, finishedAt - input.startedAt), referenceTime: (_o = (_l = result === null || result === void 0 ? void 0 : result.referenceTime) !== null && _l !== void 0 ? _l : (_m = input.execution) === null || _m === void 0 ? void 0 : _m.referenceTime) !== null && _o !== void 0 ? _o : input.startedAt, source: input.source }, (trigger && (trigger.id || trigger.type) ? { trigger: { id: trigger.id, type: trigger.type } } : {})), (workNode ? { workNode } : {})), { revision: this.nodeManager.getLastUpdate(analysisNode), moduleVersion: version_1.VERSION, status: input.skipped !== undefined ? 'skipped' : statusOf(counts, error), counts }), (error !== undefined ? { error } : {}));
        const firstFailure = error === undefined && result ? firstFailureOf(result) : undefined;
        if (firstFailure)
            report.firstFailure = firstFailure;
        if ((result === null || result === void 0 ? void 0 : result.effects) && input.skipped === undefined)
            report.effects = Object.assign({}, result.effects);
        if (result && withResult)
            this.attachResult(report, result);
        return report;
    }
    /**
     * Keeps a report: in the slot of a report that is no longer kept, or a new slot. Kept are
     * the last `keep` reports and the last `keepFailed` in error or partial; a report outside both is
     * not saved (returns false).
     */
    saveReport(analysisNode, report, settings) {
        return __awaiter(this, void 0, void 0, function* () {
            const keep = settings !== null && settings !== void 0 ? settings : (yield this.nodeManager.getReportSettings(analysisNode));
            if (keep.keep + keep.keepFailed === 0)
                return false;
            return (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                const element = yield this.getReportsElement(analysisNode, true);
                return (yield this.keepReport(element, report, keep)) !== undefined;
            }));
        });
    }
    /**
     * Keeps a report in the element's slots, per the settings: returns the report as kept, or
     * undefined when it is not. A skipped run that follows another one skipped for the same
     * reason is added to that one's report (skippedCount) instead of taking a slot of its own.
     */
    keepReport(element, report, keep) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            if (keep.keep + keep.keepFailed === 0)
                return undefined;
            const slots = slotsOf(element);
            if (report.status === 'skipped') {
                const newest = slots
                    .filter((slot) => !!slot.summary)
                    .sort((a, b) => newestFirst(a.summary, b.summary))[0];
                if ((newest === null || newest === void 0 ? void 0 : newest.summary.status) === 'skipped' &&
                    newest.summary.error === report.error &&
                    newest.summary.workNode === report.workNode) {
                    const merged = Object.assign(Object.assign(Object.assign(Object.assign({}, newest.summary), { finishedAt: report.finishedAt, referenceTime: report.referenceTime, source: report.source }), (report.trigger ? { trigger: report.trigger } : {})), { revision: report.revision, moduleVersion: report.moduleVersion, skippedCount: ((_a = newest.summary.skippedCount) !== null && _a !== void 0 ? _a : 1) + 1 });
                    const json = JSON.stringify(merged);
                    yield writeSlot(newest.model, json, json);
                    return merged;
                }
            }
            const kept = keptIds([...slots.map((slot) => slot.summary).filter(isSummary), summaryOf(report)], keep);
            if (!kept.has(report.id))
                return undefined;
            // Free: the empty slots, and those of the reports no longer kept.
            const free = slots.filter((slot) => !slot.summary || !kept.has(slot.summary.id));
            const target = free.shift();
            const summaryJson = JSON.stringify(summaryOf(report));
            const reportJson = JSON.stringify(report);
            if (target) {
                yield writeSlot(target.model, summaryJson, reportJson);
            }
            else {
                const slot = new spinal_core_connectorjs_type_1.Model();
                slot.add_attr({
                    summary: new spinal_core_connectorjs_type_1.Str(summaryJson),
                    report: new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str(reportJson)),
                });
                element.slots.push(slot);
            }
            for (const other of free) {
                if (other.summary)
                    yield writeSlot(other.model, '', '');
            }
            return report;
        });
    }
    // ─────────────────────────────────────────────────────
    //  RUN STATISTICS (runStats) AND RUN IN PROGRESS
    // ─────────────────────────────────────────────────────
    /** The analysis's run statistics, and since when a run of it is in progress. Creates nothing. */
    getRunState(analysisNode) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const element = yield this.getReportsElement(analysisNode, false);
            if (!element)
                return {};
            const stats = readStats(element);
            const running = Number((_b = (_a = element.running) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a));
            return Object.assign(Object.assign({}, (stats ? { stats } : {})), (Number.isFinite(running) && running > 0 ? { runningSince: running } : {}));
        });
    }
    /** Forgets the analysis's run statistics: counting starts again at its next run. Returns whether there were any. */
    resetRunStats(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                const element = yield this.getReportsElement(analysisNode, false);
                if (!element || !readStats(element))
                    return false;
                element.stats.set('');
                return true;
            }));
        });
    }
    /**
     * Notes that a run of the analysis starts (`since`, epoch ms) or that none is in progress any
     * more (0), for the run health to tell a run in progress — or one that never ended. Never
     * throws: like a report, it must not fail the run.
     */
    markRunning(analysisNode, since) {
        var _a, _b, _c;
        return __awaiter(this, void 0, void 0, function* () {
            try {
                yield (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                    const element = yield this.getReportsElement(analysisNode, since > 0);
                    if (!element)
                        return;
                    if (element.running)
                        element.running.set(since);
                    else
                        element.add_attr('running', since);
                }));
            }
            catch (error) {
                console.warn(`[AnalysisReport] The run in progress of "${(_c = (_a = analysisNode.getName) === null || _a === void 0 ? void 0 : (_b = _a.call(analysisNode)).get) === null || _c === void 0 ? void 0 : _c.call(_b)}" could not be noted: ${messageOf(error)}`);
            }
        });
    }
    /** Empties the analysis's reports (the slots stay, to be reused). Returns how many there were. */
    clearReports(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            return (0, concurrency_1.withKeyLock)(lockKey(analysisNode), () => __awaiter(this, void 0, void 0, function* () {
                const element = yield this.getReportsElement(analysisNode, false);
                if (!element)
                    return 0;
                let cleared = 0;
                for (const slot of slotsOf(element)) {
                    if (!slot.summary)
                        continue;
                    yield writeSlot(slot.model, '', '');
                    cleared++;
                }
                return cleared;
            }));
        });
    }
    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────
    /** The reports the analysis keeps, newest first — their summaries; no report is loaded. */
    listReports(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const revision = this.nodeManager.getLastUpdate(analysisNode);
            const element = yield this.getReportsElement(analysisNode, false);
            const summaries = element ? slotsOf(element).map((slot) => slot.summary).filter(isSummary) : [];
            summaries.sort(newestFirst);
            return {
                analysisId: analysisNode.getId().get(),
                revision,
                settings: yield this.nodeManager.getReportSettings(analysisNode),
                reports: summaries.map((summary) => (Object.assign(Object.assign({}, summary), { outdated: summary.revision !== revision }))),
            };
        });
    }
    /** The newest report's summary, or undefined when the analysis has none. */
    getLatestSummary(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const element = yield this.getReportsElement(analysisNode, false);
            if (!element)
                return undefined;
            const latest = slotsOf(element).map((slot) => slot.summary).filter(isSummary).sort(newestFirst)[0];
            if (!latest)
                return undefined;
            return Object.assign(Object.assign({}, latest), { outdated: latest.revision !== this.nodeManager.getLastUpdate(analysisNode) });
        });
    }
    /** A report in full, or undefined when the analysis does not keep it (any more). */
    getReport(analysisNode, reportId) {
        var _a;
        return __awaiter(this, void 0, void 0, function* () {
            const element = yield this.getReportsElement(analysisNode, false);
            if (!element)
                return undefined;
            const slot = slotsOf(element).find((candidate) => { var _a; return ((_a = candidate.summary) === null || _a === void 0 ? void 0 : _a.id) === reportId; });
            if (!slot)
                return undefined;
            const stored = yield slot.model.report.load();
            const text = (_a = stored === null || stored === void 0 ? void 0 : stored.get) === null || _a === void 0 ? void 0 : _a.call(stored);
            if (typeof text !== 'string' || !text)
                return undefined;
            const report = JSON.parse(text);
            return Object.assign(Object.assign({}, report), { outdated: report.revision !== this.nodeManager.getLastUpdate(analysisNode) });
        });
    }
    // ─────────────────────────────────────────────────────
    //  INTERNALS
    // ─────────────────────────────────────────────────────
    /** The model holding the analysis's report slots — made with its node when `create`. */
    getReportsElement(analysisNode, create) {
        return __awaiter(this, void 0, void 0, function* () {
            const relations = analysisNode.getRelationNames();
            let reportsNode = relations.includes(analysisReports_1.ANALYSIS_NODE_TO_REPORTS_RELATION)
                ? (yield analysisNode.getChildren(analysisReports_1.ANALYSIS_NODE_TO_REPORTS_RELATION))[0]
                : undefined;
            if (!reportsNode) {
                if (!create)
                    return undefined;
                const element = new spinal_core_connectorjs_type_1.Model();
                element.add_attr({ version: 1, slots: new spinal_core_connectorjs_type_1.Lst() });
                reportsNode = new spinal_env_viewer_graph_service_1.SpinalNode(analysisReports_1.REPORTS_NODE_NAME, analysisReports_1.REPORTS_NODE_TYPE, element);
                yield analysisNode.addChild(reportsNode, analysisReports_1.ANALYSIS_NODE_TO_REPORTS_RELATION, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
                return element;
            }
            const element = yield reportsNode.getElement(true);
            if (!element)
                return undefined;
            if (!element.slots)
                element.add_attr('slots', new spinal_core_connectorjs_type_1.Lst());
            return element;
        });
    }
    /**
     * Puts the result in the report, made small enough to keep: the failing work nodes first,
     * values shortened, then — while still too big — the traces, the outputs, the extra failures,
     * and at last the whole result left out.
     */
    attachResult(report, result) {
        var _a;
        const serialized = (0, serialization_1.serializeExecutionResult)(result);
        const all = (_a = serialized.results) !== null && _a !== void 0 ? _a : [];
        const trimmed = new Set();
        const failing = all.filter((r) => { var _a, _b; return !r.success || ((_b = (_a = r.blockFailures) === null || _a === void 0 ? void 0 : _a.length) !== null && _b !== void 0 ? _b : 0) > 0; });
        const chosen = new Set();
        for (const r of [...failing, ...all]) {
            if (chosen.size >= exports.REPORT_LIMITS.maxWorkNodes)
                break;
            chosen.add(r);
        }
        if (chosen.size < all.length) {
            trimmed.add('workNodes');
            report.omittedWorkNodes = all.length - chosen.size;
        }
        const flags = { values: false };
        const results = all.filter((r) => chosen.has(r)).map((r) => compactWorkNode(r, flags));
        if (flags.values)
            trimmed.add('values');
        report.result = Object.assign(Object.assign({}, serialized), { results });
        const fits = () => JSON.stringify(report).length <= exports.REPORT_LIMITS.maxChars;
        const drop = (r, keys) => {
            const present = keys.filter((key) => r[key] !== undefined);
            for (const key of present)
                delete r[key];
            return present.length > 0;
        };
        // Each step returns whether it left anything out of that work node.
        const shrink = [
            ['traces', (r) => drop(r, ['subWorkflows', 'blockNotes'])],
            ['outputs', (r) => { var _a; return r.success && !((_a = r.blockFailures) === null || _a === void 0 ? void 0 : _a.length) && drop(r, ['inputRegisters', 'executionOutputs']); }],
            ['outputs', (r) => drop(r, ['inputRegisters', 'executionOutputs'])],
            ['failures', (r) => {
                    var _a;
                    if (!(((_a = r.blockFailures) === null || _a === void 0 ? void 0 : _a.length) > exports.REPORT_LIMITS.maxFailuresPerWorkNode))
                        return false;
                    r.omittedFailures = r.blockFailures.length - exports.REPORT_LIMITS.maxFailuresPerWorkNode;
                    r.blockFailures = r.blockFailures.slice(0, exports.REPORT_LIMITS.maxFailuresPerWorkNode);
                    return true;
                }],
        ];
        for (const [trim, apply] of shrink) {
            if (fits())
                break;
            if (results.map(apply).some(Boolean))
                trimmed.add(trim);
        }
        if (!fits()) {
            delete report.result;
            trimmed.add('result');
        }
        if (trimmed.size)
            report.trimmed = [...trimmed];
    }
}
exports.default = AnalysisReportService;
// ─────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────
/** The statistics kept in a reports element, if any. */
function readStats(element) {
    var _a, _b;
    return (0, runStats_1.decodeRunStats)((_b = (_a = element === null || element === void 0 ? void 0 : element.stats) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a));
}
function writeStats(element, stats) {
    const text = (0, runStats_1.encodeRunStats)(stats);
    if (element.stats)
        element.stats.set(text);
    else
        element.add_attr('stats', new spinal_core_connectorjs_type_1.Str(text));
}
/** The first failure of a run that ran its work nodes, in words: the work node, the block, the message. */
function firstFailureOf(result) {
    var _a, _b, _c;
    const failed = result.results.find((r) => !r.success);
    if (failed)
        return shorten(`${failed.workNodeName}: ${(_a = failed.error) !== null && _a !== void 0 ? _a : 'failed'}`, 500);
    for (const r of result.results) {
        const failure = ((_b = r.blockFailures) !== null && _b !== void 0 ? _b : []).find((f) => f.reason === 'error');
        if (failure)
            return shorten(`${r.workNodeName}: ${(_c = failure.error) !== null && _c !== void 0 ? _c : `${failure.blockName} [${failure.algorithmName}] failed`}`, 500);
    }
    return undefined;
}
function statusOf(counts, error) {
    if (error !== undefined || counts.failedWorkNodes > 0)
        return 'error';
    if (counts.blockErrors + counts.skippedBlocks > 0)
        return 'partial';
    return 'success';
}
/** A report's summary: the report without its result. */
function summaryOf(report) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { result, omittedWorkNodes } = report, summary = __rest(report, ["result", "omittedWorkNodes"]);
    return summary;
}
function isSummary(value) {
    return !!value;
}
/**
 * Newest first. At the same millisecond a run that happened is newer than a skipped one: a trigger
 * is only skipped while a run is in progress, so that run ended after it.
 */
const newestFirst = (a, b) => b.finishedAt - a.finishedAt ||
    Number(a.status === 'skipped') - Number(b.status === 'skipped') ||
    b.startedAt - a.startedAt;
/** A run in error or partial: what `keepFailed` keeps. A skipped run did not fail — nor did it run. */
const isFailed = (summary) => summary.status === 'error' || summary.status === 'partial';
/** The ids kept among these reports: the newest `keep`, and the newest `keepFailed` in error or partial. */
function keptIds(summaries, settings) {
    const sorted = [...summaries].sort(newestFirst);
    const ids = new Set(sorted.slice(0, settings.keep).map((summary) => summary.id));
    for (const summary of sorted.filter(isFailed).slice(0, settings.keepFailed)) {
        ids.add(summary.id);
    }
    return ids;
}
/** The slots of a reports element, each with its summary when it holds a report. */
function slotsOf(element) {
    var _a, _b, _c;
    const slots = [];
    const list = element === null || element === void 0 ? void 0 : element.slots;
    for (let index = 0; index < ((_a = list === null || list === void 0 ? void 0 : list.length) !== null && _a !== void 0 ? _a : 0); index++) {
        const model = list[index];
        let summary;
        const text = (_c = (_b = model === null || model === void 0 ? void 0 : model.summary) === null || _b === void 0 ? void 0 : _b.get) === null || _c === void 0 ? void 0 : _c.call(_b);
        if (typeof text === 'string' && text) {
            try {
                summary = JSON.parse(text);
            }
            catch (_d) {
                summary = undefined;
            }
        }
        slots.push({ model, summary });
    }
    return slots;
}
/** Overwrites a slot: its report (loaded first), then its summary. */
function writeSlot(slot, summaryJson, reportJson) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        let stored;
        try {
            stored = yield ((_a = slot.report) === null || _a === void 0 ? void 0 : _a.load());
        }
        catch (_b) {
            stored = undefined;
        }
        if (stored && typeof stored.set === 'function') {
            stored.set(reportJson);
        }
        else {
            slot.mod_attr('report', new spinal_env_viewer_graph_service_1.SpinalNodePointer(new spinal_core_connectorjs_type_1.Str(reportJson)));
        }
        slot.summary.set(summaryJson);
    });
}
/** A work node's result, its values shortened (outputs, registers, the elements and outputs of its traces). */
function compactWorkNode(result, flags) {
    const compacted = Object.assign({}, result);
    if (typeof result.error === 'string')
        compacted.error = shorten(result.error);
    if (result.inputRegisters)
        compacted.inputRegisters = compactRecord(result.inputRegisters, flags);
    if (result.executionOutputs)
        compacted.executionOutputs = compactRecord(result.executionOutputs, flags);
    if (result.blockFailures) {
        compacted.blockFailures = result.blockFailures.map((failure) => (typeof failure.error === 'string' ? Object.assign(Object.assign({}, failure), { error: shorten(failure.error) }) : failure));
    }
    if (result.subWorkflows)
        compacted.subWorkflows = result.subWorkflows.map((trace) => compactTrace(trace, flags));
    return compacted;
}
function compactTrace(trace, flags) {
    return Object.assign(Object.assign({}, trace), { runs: trace.runs.map((run) => (Object.assign(Object.assign(Object.assign(Object.assign({}, run), (run.item !== undefined ? { item: compactValue(run.item, 0, flags) } : {})), { outputs: compactRecord(run.outputs, flags) }), (run.subWorkflows ? { subWorkflows: run.subWorkflows.map((inner) => compactTrace(inner, flags)) } : {})))) });
}
/** A value made small for a report (REPORT_LIMITS); see compactValue in serialization. */
function compactValue(value, depth, flags) {
    return (0, serialization_1.compactValue)(value, exports.REPORT_LIMITS, depth, flags);
}
function compactRecord(record, flags) {
    const out = {};
    for (const [key, value] of Object.entries(record !== null && record !== void 0 ? record : {}))
        out[key] = compactValue(value, 0, flags);
    return out;
}
//# sourceMappingURL=AnalysisReportService.js.map