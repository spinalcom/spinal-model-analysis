"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.diagnoseRunHealth = exports.scheduleOf = exports.HEALTH_THRESHOLDS = void 0;
const analysisTrigger_1 = require("../constants/analysisTrigger");
const cronSchedule_1 = require("./cronSchedule");
const runStats_1 = require("./runStats");
/** The thresholds of the diagnosis. */
exports.HEALTH_THRESHOLDS = {
    /** An interval trigger is late after this many of its periods without a run… */
    lateIntervals: 2,
    /** … plus a grace for the organ's sync and a run that takes time: this long (ms) at least… */
    lateGraceMs: 120000,
    /** … or this many times what its runs usually take (their 95th percentile). */
    lateDurations: 3,
    /** A run in progress is taken for stuck after this many times its longest recent run… */
    stuckDurations: 20,
    /** … and never before this long (ms). */
    stuckMinMs: 3600000,
    /** "No longer writes": this many runs in a row wrote nothing… */
    emptyRuns: 3,
    /** … after at least this many runs in a row that wrote. */
    writingRunsBefore: 3,
    /** "Overlapping": at least this many triggers skipped… */
    overlapSkips: 3,
    /** … over this many last runs. */
    overlapRuns: 10,
};
/** The schedule of an analysis at `now`. */
function scheduleOf(triggers, now) {
    var _a, _b;
    const schedule = { cov: triggers.some((trigger) => trigger.type === analysisTrigger_1.TRIGGER_TYPE.COV) };
    for (const trigger of triggers) {
        let everyMs;
        let lastDueAt;
        let nextDueAt;
        if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.INTERVAL_TIME) {
            if (typeof trigger.intervalTimeMs === 'number' && trigger.intervalTimeMs > 0)
                everyMs = trigger.intervalTimeMs;
        }
        else if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.CRON && trigger.cronExpression) {
            try {
                lastDueAt = (0, cronSchedule_1.cronScheduledTime)(trigger.cronExpression, now);
                const before = (0, cronSchedule_1.cronScheduledTime)(trigger.cronExpression, lastDueAt - 1000);
                everyMs = lastDueAt - before;
                nextDueAt = (0, cronSchedule_1.cronTimesBetween)(trigger.cronExpression, now + 1, now + 400 * 86400000, { limit: 1 })[0];
            }
            catch (_c) {
                ((_a = schedule.unreadable) !== null && _a !== void 0 ? _a : (schedule.unreadable = [])).push((_b = trigger.id) !== null && _b !== void 0 ? _b : trigger.cronExpression);
            }
        }
        if (everyMs === undefined || everyMs <= 0)
            continue;
        if (!schedule.trigger || everyMs < schedule.trigger.everyMs) {
            schedule.trigger = Object.assign(Object.assign({}, trigger), { everyMs });
            schedule.lastDueAt = lastDueAt;
            schedule.nextDueAt = nextDueAt;
        }
    }
    if (schedule.lastDueAt === undefined)
        delete schedule.lastDueAt;
    if (schedule.nextDueAt === undefined)
        delete schedule.nextDueAt;
    return schedule;
}
exports.scheduleOf = scheduleOf;
const SEVERITY_ORDER = ['error', 'warning', 'info'];
/** The health of one analysis (see the file's header). An Inactive analysis has no problem: it is not meant to run. */
function diagnoseRunHealth(input) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const { now, stats } = input;
    const T = exports.HEALTH_THRESHOLDS;
    const schedule = scheduleOf(input.triggers, now);
    const durations = (0, runStats_1.runDurations)(stats);
    if (!input.active)
        return Object.assign({ state: 'inactive', severity: 'inactive', problems: [], schedule }, (durations ? { durations } : {}));
    const problems = [];
    const add = (code, severity, message, data) => problems.push(Object.assign({ code, severity, message }, (data ? { data } : {})));
    const lastRun = stats === null || stats === void 0 ? void 0 : stats.lastRun;
    const runningSince = input.runningSince && input.runningSince > 0 ? input.runningSince : 0;
    const lastAttemptAt = Math.max((_a = lastRun === null || lastRun === void 0 ? void 0 : lastRun.at) !== null && _a !== void 0 ? _a : 0, (_b = stats === null || stats === void 0 ? void 0 : stats.lastSkippedAt) !== null && _b !== void 0 ? _b : 0, (_c = input.latestReportAt) !== null && _c !== void 0 ? _c : 0);
    // ── A run that never ended ──
    let stuck = false;
    if (runningSince) {
        const limit = Math.max(T.stuckMinMs, T.stuckDurations * ((_d = durations === null || durations === void 0 ? void 0 : durations.maxMs) !== null && _d !== void 0 ? _d : 0));
        if (now - runningSince > limit) {
            stuck = true;
            add('stuck', 'error', 'a run is in progress since far longer than its runs take: it hangs, or its process stopped in the middle', {
                runningSince,
                runningForMs: now - runningSince,
                usualMaxMs: durations === null || durations === void 0 ? void 0 : durations.maxMs,
            });
        }
    }
    // ── Nobody runs it ──
    let organDown = false;
    if (input.organs && input.organs.known > 0) {
        const running = input.organs.running;
        if (running.length === 0) {
            add('unassigned', 'error', 'the organs only run the analyses assigned to them, and this one is assigned to none');
        }
        else if (running.every((organ) => organ.alive === false)) {
            organDown = true;
            add('organ-down', 'error', 'the organ that runs it gives no sign of life', {
                organs: running.map((organ) => organ.name),
                lastSeenAt: Math.max(...running.map((organ) => { var _a; return (_a = organ.lastSeenAt) !== null && _a !== void 0 ? _a : 0; })) || undefined,
            });
        }
    }
    // ── Its last run failed ──
    if ((lastRun === null || lastRun === void 0 ? void 0 : lastRun.status) === 'error') {
        add('failing', 'error', 'its last run is in error', {
            at: lastRun.at,
            error: (_e = stats === null || stats === void 0 ? void 0 : stats.lastFailure) === null || _e === void 0 ? void 0 : _e.error,
            failedRuns: stats === null || stats === void 0 ? void 0 : stats.streaks.failed,
            lastSuccessAt: stats === null || stats === void 0 ? void 0 : stats.lastSuccessAt,
        });
    }
    // ── A run was due and did not happen ──
    const unassigned = problems.some((problem) => problem.code === 'unassigned');
    let dueUnknown = false;
    if (schedule.trigger && !runningSince && !organDown && !unassigned) {
        const everyMs = schedule.trigger.everyMs;
        const grace = Math.max(T.lateGraceMs, T.lateDurations * ((_f = durations === null || durations === void 0 ? void 0 : durations.p95Ms) !== null && _f !== void 0 ? _f : 0));
        if (schedule.trigger.type === analysisTrigger_1.TRIGGER_TYPE.CRON && schedule.lastDueAt !== undefined) {
            const due = schedule.lastDueAt;
            if (lastAttemptAt === 0 && input.since === 0)
                dueUnknown = true;
            else if (due > input.since && lastAttemptAt < due && now - due > grace) {
                add('late', 'error', 'the run due at its last CRON time did not happen', {
                    expectedAt: due,
                    lateByMs: now - due,
                    lastAttemptAt: lastAttemptAt || undefined,
                    everyMs,
                });
            }
        }
        else {
            const reference = Math.max(lastAttemptAt, input.since);
            if (reference === 0)
                dueUnknown = true;
            else if (now - reference > T.lateIntervals * everyMs + grace) {
                add('late', 'error', 'no run since more than twice its interval', {
                    expectedAt: reference + everyMs,
                    lateByMs: now - (reference + everyMs),
                    lastAttemptAt: lastAttemptAt || undefined,
                    everyMs,
                });
            }
        }
    }
    if (input.triggers.length === 0) {
        add('no-trigger', 'warning', 'it is Active, but nothing triggers it');
    }
    // ── It runs, and produces nothing ──
    if (lastRun && lastRun.status !== 'error') {
        if (lastRun.workNodes === 0 && !lastRun.single) {
            add('no-work-node', 'warning', 'its last run found no work node to run on', { at: lastRun.at });
        }
        else if (stats && stats.streaks.empty >= T.emptyRuns && stats.streaks.writingBefore >= T.writingRunsBefore) {
            add('stopped-writing', 'warning', 'its runs wrote something at each run, and no longer write anything', {
                emptyRuns: stats.streaks.empty,
                lastWriteAt: stats.lastWriteAt,
            });
        }
        if (lastRun.status === 'partial') {
            add('partial', 'warning', 'its last run had blocks in error or skipped', {
                at: lastRun.at,
                error: ((_g = stats === null || stats === void 0 ? void 0 : stats.lastFailure) === null || _g === void 0 ? void 0 : _g.status) === 'partial' ? stats.lastFailure.error : undefined,
            });
        }
    }
    // ── Its triggers fire faster than it runs ──
    if (stats) {
        const window = stats.recent.slice(-T.overlapRuns);
        const skips = window.reduce((sum, sample) => { var _a; return sum + ((_a = sample.skips) !== null && _a !== void 0 ? _a : 0); }, 0) + stats.pendingSkips;
        if (skips >= T.overlapSkips) {
            add('overlapping', 'warning', 'its triggers are skipped while a run is still in progress: its runs outlast its interval', {
                skips,
                runs: window.length,
                averageMs: durations === null || durations === void 0 ? void 0 : durations.averageMs,
                everyMs: (_h = schedule.trigger) === null || _h === void 0 ? void 0 : _h.everyMs,
            });
        }
    }
    // ── No run counted yet ──
    if (!lastRun && lastAttemptAt === 0 && !stuck && input.triggers.length > 0 && !problems.some((p) => p.severity === 'error')) {
        if (runningSince) {
            // Its first run is in progress: nothing to say.
        }
        else if (dueUnknown) {
            add('never-ran', 'warning', 'no run of it was ever counted, and it is not known since when it should run');
        }
        else {
            add('never-ran', 'info', schedule.trigger ? 'its first run is not due yet' : 'it waits for a change of value: no run yet', {
                nextDueAt: schedule.nextDueAt,
            });
        }
    }
    problems.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
    const worst = problems[0];
    return Object.assign({ state: worst ? worst.code : 'ok', severity: worst ? worst.severity : 'ok', problems,
        schedule }, (durations ? { durations } : {}));
}
exports.diagnoseRunHealth = diagnoseRunHealth;
//# sourceMappingURL=runHealth.js.map