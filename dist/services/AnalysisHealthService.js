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
exports.buildHealthReport = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const AnalysisAssignmentService_1 = require("./AnalysisAssignmentService");
const concurrency_1 = require("./concurrency");
const runHealth_1 = require("./runHealth");
const version_1 = require("../version");
const SEVERITY_ORDER = ['error', 'warning', 'info', 'ok', 'inactive'];
/** Analyses whose health is read at once. */
const HEALTH_CONCURRENCY = 10;
class AnalysisHealthService {
    constructor(nodeManager, reports, triggers) {
        this.nodeManager = nodeManager;
        this.reports = reports;
        this.triggers = triggers;
    }
    /** The health of one analysis. Never throws: what cannot be read is told as a problem. */
    checkAnalysis(analysisNode, options = {}) {
        var _a, _b, _c, _d;
        return __awaiter(this, void 0, void 0, function* () {
            const now = (_a = options.now) !== null && _a !== void 0 ? _a : Date.now();
            const organs = options.organs !== undefined ? options.organs : yield this.readOrgans(now);
            spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(analysisNode);
            const serverId = analysisNode._server_id;
            const identity = Object.assign(Object.assign(Object.assign(Object.assign({}, (serverId !== undefined ? { analysisId: serverId } : {})), { nodeId: analysisNode.getId().get(), analysisName: analysisNode.getName().get() }), (((_b = options.contextNode) === null || _b === void 0 ? void 0 : _b._server_id) !== undefined ? { contextId: options.contextNode._server_id } : {})), { contextName: (_d = (_c = options.contextNode) === null || _c === void 0 ? void 0 : _c.getName().get()) !== null && _d !== void 0 ? _d : '', revision: this.nodeManager.getLastUpdate(analysisNode), statusChangedAt: this.nodeManager.getStatusChangedAt(analysisNode) });
            const unreadable = [];
            const read = (what, load, fallback) => __awaiter(this, void 0, void 0, function* () {
                try {
                    return yield load();
                }
                catch (error) {
                    unreadable.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
                    return fallback;
                }
            });
            const active = yield read('status', () => this.nodeManager.isAnalysisActive(analysisNode), false);
            const resolved = yield read('triggers', () => this.triggers.getTriggerConfig(analysisNode), []);
            const triggers = resolved.map((trigger) => (Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({}, (trigger.id !== undefined ? { id: trigger.id } : {})), { type: String(trigger.type) }), (trigger.intervalTimeMs !== undefined ? { intervalTimeMs: trigger.intervalTimeMs } : {})), (trigger.cronExpression !== undefined ? { cronExpression: trigger.cronExpression } : {})), (trigger.blockRef !== undefined ? { blockRef: trigger.blockRef } : {}))));
            const state = yield read('run statistics', () => this.reports.getRunState(analysisNode), {});
            const lastReport = yield read('reports', () => this.reports.getLatestSummary(analysisNode), undefined);
            const running = organs && serverId !== undefined ? (0, AnalysisAssignmentService_1.organsRunning)(organs, String(serverId)) : undefined;
            const diagnosis = (0, runHealth_1.diagnoseRunHealth)(Object.assign({ now,
                active,
                triggers, stats: state.stats, runningSince: state.runningSince, since: Math.max(identity.revision, identity.statusChangedAt), latestReportAt: lastReport === null || lastReport === void 0 ? void 0 : lastReport.finishedAt }, (organs && running
                ? {
                    organs: {
                        known: organs.length,
                        running: running.map((organ) => { var _a; return ({ name: organ.name, alive: organ.alive, lastSeenAt: (_a = organ.heartbeat) === null || _a === void 0 ? void 0 : _a.at }); }),
                    },
                }
                : {})));
            const health = Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({}, identity), { active,
                triggers }), diagnosis), (state.runningSince ? { runningSince: state.runningSince } : {})), (running ? { organs: running.map((organ) => organ.name) } : {})), (state.stats ? { stats: state.stats } : {})), (lastReport ? { lastReport } : {}));
            if (unreadable.length > 0) {
                const problem = {
                    code: 'unreadable',
                    severity: 'error',
                    message: `part of the analysis could not be read — ${unreadable.join(' ; ')}`,
                };
                health.problems = [problem, ...health.problems];
                health.state = 'unreadable';
                health.severity = 'error';
                if (!health.schedule)
                    health.schedule = (0, runHealth_1.scheduleOf)(triggers, now);
            }
            return health;
        });
    }
    /**
     * The health of every analysis of the graph's analysis contexts (or of the contexts given):
     * the most serious first, counted by severity.
     */
    checkAnalyses(graph, options = {}) {
        var _a, _b;
        return __awaiter(this, void 0, void 0, function* () {
            const now = (_a = options.now) !== null && _a !== void 0 ? _a : Date.now();
            const organs = options.organs !== undefined ? options.organs : yield this.readOrgans(now);
            const contexts = (_b = options.contexts) !== null && _b !== void 0 ? _b : (graph ? yield this.nodeManager.getContexts(graph) : []);
            const analytics = [];
            for (const contextNode of contexts) {
                const analysisNodes = yield this.nodeManager.getAnalysisNodesByContextNode(contextNode);
                const checked = yield (0, concurrency_1.runWithConcurrency)(analysisNodes, { mode: 'BOUNDED', limit: HEALTH_CONCURRENCY }, (analysisNode) => this.checkAnalysis(analysisNode, { now, organs, contextNode }));
                analytics.push(...checked);
            }
            return buildHealthReport(analytics, organs, now);
        });
    }
    /** The organs' statuses, or null when the hub's records cannot be read (no connection, …). */
    readOrgans(now) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                return yield (0, AnalysisAssignmentService_1.listOrganStatuses)(undefined, now);
            }
            catch (_a) {
                return null;
            }
        });
    }
}
exports.default = AnalysisHealthService;
/** A report over checked analyses: the most serious first (then by name), counted by severity. */
function buildHealthReport(analytics, organs, now = Date.now()) {
    const counts = { error: 0, warning: 0, info: 0, ok: 0, inactive: 0 };
    for (const health of analytics)
        counts[health.severity]++;
    const sorted = [...analytics].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
        a.contextName.localeCompare(b.contextName) ||
        a.analysisName.localeCompare(b.analysisName));
    return { moduleVersion: version_1.VERSION, checkedAt: new Date(now).toISOString(), now, organs, counts, analytics: sorted };
}
exports.buildHealthReport = buildHealthReport;
//# sourceMappingURL=AnalysisHealthService.js.map