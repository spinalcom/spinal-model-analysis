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
exports.writePointsInReplay = exports.dryRunWrite = exports.DRY_RUN_MAX_POINTS = exports.valueAt = exports.hasPointAfter = exports.snapToExistingPoint = exports.retentionNote = exports.historyKeeps = exports.historyDays = exports.loadTimeSeries = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const spinal_model_timeseries_1 = require("spinal-model-timeseries");
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const SingletonTimeSeries_1 = require("../../services/SingletonTimeSeries");
/**
 * An endpoint's timeseries seen from a replay (an analysis run again at past times): whether its
 * history keeps a past point, where a point may land, and what the endpoint read at a past time.
 */
const DAY_MS = 86400000;
/** The latest date a JavaScript Date holds: "no end" for a timeseries read. */
const END_OF_TIME = 8.64e15;
/** The endpoint's timeseries, or undefined while it has none. */
function loadTimeSeries(endpoint) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        const children = yield endpoint.getChildren([spinal_model_timeseries_1.SpinalTimeSeries.relationName]);
        if (children.length === 0)
            return undefined;
        return (yield ((_a = children[0].element) === null || _a === void 0 ? void 0 : _a.load()));
    });
}
exports.loadTimeSeries = loadTimeSeries;
/**
 * How many days of history the endpoint keeps: its timeseries' maxDay; before it has one, its
 * "timeSeries maxDay" attribute (category "default"), which the timeseries will be created with;
 * else the library default. 0 keeps nothing, a negative number keeps everything.
 */
function historyDays(endpoint, series) {
    var _a, _b, _c;
    return __awaiter(this, void 0, void 0, function* () {
        const own = (_b = (_a = series === null || series === void 0 ? void 0 : series.maxDay) === null || _a === void 0 ? void 0 : _a.get) === null || _b === void 0 ? void 0 : _b.call(_a);
        if (typeof own === 'number')
            return own;
        try {
            const attributes = yield spinal_env_viewer_plugin_documentation_service_1.attributeService.getAttributesByCategory(endpoint, 'default');
            const attribute = attributes.find((a) => { var _a; return ((_a = a.label) === null || _a === void 0 ? void 0 : _a.get()) === 'timeSeries maxDay'; });
            const days = parseInt(String((_c = attribute === null || attribute === void 0 ? void 0 : attribute.value) === null || _c === void 0 ? void 0 : _c.get()), 10);
            if (!isNaN(days))
                return days;
        }
        catch (_d) {
            // no "default" category: the library default applies
        }
        return spinal_model_timeseries_1.SpinalTimeSeriesConfig.MAX_DAY;
    });
}
exports.historyDays = historyDays;
/**
 * Whether a history keeping `days` days still holds a point dated `date`. The timeseries purges
 * whole days (UTC) once their start is more than `days` days old — the point goes with its day.
 */
function historyKeeps(days, date, now = Date.now()) {
    if (days === 0)
        return false;
    if (days < 0)
        return true;
    return new Date(date).setUTCHours(0, 0, 0, 0) > now - days * DAY_MS;
}
exports.historyKeeps = historyKeeps;
/** What a person should read about a history that does not keep a point. */
function retentionNote(name, days) {
    return days === 0
        ? `« ${name} » keeps no history ("timeSeries maxDay" = 0): nothing can be written to it.`
        : `« ${name} » keeps ${days} day(s) of history: older points are deleted at once, so they were ` +
            'not written. Its "timeSeries maxDay" attribute (category "default") sets that; -1 keeps everything.';
}
exports.retentionNote = retentionNote;
/** The date of the existing point closest to `date` within ± `toleranceMs`, else `date` itself. */
function snapToExistingPoint(series, date, toleranceMs) {
    return __awaiter(this, void 0, void 0, function* () {
        if (!toleranceMs || toleranceMs <= 0)
            return date;
        const points = yield series.getFromIntervalTime(date - toleranceMs, date + toleranceMs);
        let closest;
        for (const point of points) {
            const distance = Math.abs(point.date - date);
            if (distance <= toleranceMs && (closest === undefined || distance < Math.abs(closest - date))) {
                closest = point.date;
            }
        }
        return closest !== null && closest !== void 0 ? closest : date;
    });
}
exports.snapToExistingPoint = snapToExistingPoint;
/** Whether the history holds a point dated after `date`. */
function hasPointAfter(series, date) {
    return __awaiter(this, void 0, void 0, function* () {
        const points = yield series.getFromIntervalTimeGen(date + 1, END_OF_TIME);
        return !(yield points.next()).done;
    });
}
exports.hasPointAfter = hasPointAfter;
/**
 * The value the endpoint had at `time`: its last point at or before it. Undefined when it has no
 * timeseries, or its history does not reach back that far.
 */
function valueAt(endpoint, time) {
    return __awaiter(this, void 0, void 0, function* () {
        const series = yield loadTimeSeries(endpoint);
        if (!series)
            return undefined;
        // The last point before `time` (includeLastBeforeStart), and any point exactly at it.
        const points = yield series.getFromIntervalTime(time, time, true);
        let value;
        for (const point of points) {
            if (point.date <= time)
                value = point.value;
        }
        return value;
    });
}
exports.valueAt = valueAt;
/** Points listed per block run by an execution that writes nothing (DryRunWrite.points); `count` says how many there were. */
exports.DRY_RUN_MAX_POINTS = 20;
/**
 * What an execution that writes nothing reports for points the block running in `context` would
 * have written on `endpoint` — and the current value it would have set, if any.
 */
function dryRunWrite(context, endpoint, points, currentValue) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    return Object.assign(Object.assign(Object.assign({ workNode: (_d = (_c = (_b = (_a = context === null || context === void 0 ? void 0 : context.selfNode) === null || _a === void 0 ? void 0 : _a.getName) === null || _b === void 0 ? void 0 : _b.call(_a)) === null || _c === void 0 ? void 0 : _c.get) === null || _d === void 0 ? void 0 : _d.call(_c), workNodeId: (_h = (_g = (_f = (_e = context === null || context === void 0 ? void 0 : context.selfNode) === null || _e === void 0 ? void 0 : _e.getId) === null || _f === void 0 ? void 0 : _f.call(_e)) === null || _g === void 0 ? void 0 : _g.get) === null || _h === void 0 ? void 0 : _h.call(_g), block: context === null || context === void 0 ? void 0 : context.blockName }, (((_j = context === null || context === void 0 ? void 0 : context.within) === null || _j === void 0 ? void 0 : _j.length) ? { within: context.within } : {})), { target: endpoint.getName().get(), targetId: endpoint.getId().get(), points: points.slice(0, exports.DRY_RUN_MAX_POINTS), count: points.length }), (currentValue !== undefined ? { currentValue } : {}));
}
exports.dryRunWrite = dryRunWrite;
/** What a replay records about a point written on `endpoint` by the block running in `context`. */
function writeEntry(context, endpoint, date, value) {
    var _a, _b, _c, _d, _e, _f;
    return {
        runTime: (_b = (_a = context === null || context === void 0 ? void 0 : context.execution) === null || _a === void 0 ? void 0 : _a.referenceTime) !== null && _b !== void 0 ? _b : date,
        workNode: (_f = (_e = (_d = (_c = context === null || context === void 0 ? void 0 : context.selfNode) === null || _c === void 0 ? void 0 : _c.getName) === null || _d === void 0 ? void 0 : _d.call(_c)) === null || _e === void 0 ? void 0 : _e.get) === null || _f === void 0 ? void 0 : _f.call(_e),
        block: context === null || context === void 0 ? void 0 : context.blockName,
        target: endpoint.getName().get(),
        targetId: endpoint.getId().get(),
        date,
        value,
        written: false,
    };
}
/**
 * Writes dated points on an endpoint's timeseries during a replay — or, in a preview, only lists
 * them. A point the history would delete at once is listed, not written. A point a live run
 * already wrote for the same slot (within replay.snapToleranceMs) is overwritten rather than
 * given a twin. Returns how many points were written and the latest one.
 */
function writePointsInReplay(endpoint, points, replay, context) {
    return __awaiter(this, void 0, void 0, function* () {
        // The timeseries service finds the endpoint by id through SpinalGraphService.
        spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(endpoint);
        const endpointId = endpoint.getId().get();
        const name = endpoint.getName().get();
        const service = SingletonTimeSeries_1.SingletonServiceTimeseries.getInstance();
        // A preview reads the history but never creates one.
        let series = yield loadTimeSeries(endpoint);
        const days = yield historyDays(endpoint, series);
        let written = 0;
        let latest;
        for (const point of points) {
            const entry = writeEntry(context, endpoint, point.date, point.value);
            if (!historyKeeps(days, point.date)) {
                replay.journal.write(Object.assign(Object.assign({}, entry), { reason: days === 0 ? 'no history kept' : `history kept: ${days} day(s)` }));
                replay.journal.note(retentionNote(name, days));
                continue;
            }
            if (replay.mode === 'preview') {
                replay.journal.write(entry);
                continue;
            }
            series !== null && series !== void 0 ? series : (series = yield service.getOrCreateTimeSeries(endpointId));
            const date = yield snapToExistingPoint(series, point.date, replay.snapToleranceMs);
            if (!(yield service.insertFromEndpoint(endpointId, point.value, date))) {
                throw new Error(`failed to write to the timeseries of "${name}"`);
            }
            replay.journal.write(Object.assign(Object.assign({}, entry), { date, written: true }));
            written++;
            if (latest === undefined || date > latest.date)
                latest = { date, value: point.value };
        }
        return { written, latest, series };
    });
}
exports.writePointsInReplay = writePointsInReplay;
//# sourceMappingURL=history.js.map