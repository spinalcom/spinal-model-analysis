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
exports.DEFAULT_MAX_REPLAY_RUNS = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const crypto_1 = require("crypto");
const core_1 = require("../algorithms/definitions/core");
const analysisTrigger_1 = require("../constants/analysisTrigger");
const AnalysisExecutionService_1 = require("./AnalysisExecutionService");
const WorkflowExecutionService_1 = require("./WorkflowExecutionService");
const AnalysisTriggerService_1 = require("./AnalysisTriggerService");
const WorkflowBlockManagerService_1 = require("./WorkflowBlockManagerService");
const cronSchedule_1 = require("./cronSchedule");
/**
 * Replays an analysis at past times: every time its CRON / INTERVAL_TIME triggers would have
 * fired between two dates, the analysis runs as if it were that time — its reference time is the
 * run's time, so the blocks that read a window ("the last hour") read the window before that run,
 * and the points it writes are dated at that run.
 *
 * Two modes:
 * - **preview** writes nothing: it lists the points a catch-up would write, and the errors.
 * - **write** (catch-up) writes those points. Run again over the same period, it overwrites the
 *   same points — a replay never duplicates history.
 *
 * Whatever the mode, a block that changes the present (a current value, an attribute, a node, a
 * file) or acts outside (a mail, an HTTP call that changes something, a ticket, a network check)
 * does not run: 72 past runs would otherwise send 72 mails, or set a current value to a value
 * from three days ago. See ReplayBehaviour.
 *
 * What a replay cannot do: work on the graph as it was (work nodes, attributes and files are
 * today's), or reproduce COV triggers (they fire on value changes, not on a schedule).
 */
/** Refuse a replay of more runs than this unless asked (a 15-min schedule over 3 weeks is 2016). */
exports.DEFAULT_MAX_REPLAY_RUNS = 2000;
/** The longest a catch-up looks around a point for a twin a live run wrote (it stamps "now", ms after the slot). */
const MAX_SNAP_MS = 30000;
/** Writes a replay lists, at most; beyond, they are only counted. */
const MAX_LISTED_WRITES = 50000;
/** Error messages kept per run. */
const MAX_ERRORS_PER_RUN = 5;
/** Consecutive runs failing before any work node ran: the anchor or the work-node resolver is broken, and will stay so. */
const MAX_WHOLE_RUN_FAILURES = 3;
/** Finished jobs are forgotten after this, and beyond this many. */
const JOB_RETENTION_MS = 3600000;
const MAX_FINISHED_JOBS = 20;
/** Collects the writes and notes of one replay, across its runs. */
class Journal {
    constructor() {
        this.writes = [];
        this.writesTotal = 0;
        this.noteCounts = new Map();
    }
    write(entry) {
        this.writesTotal++;
        if (this.writes.length < MAX_LISTED_WRITES)
            this.writes.push(entry);
    }
    note(message) {
        var _a;
        this.noteCounts.set(message, ((_a = this.noteCounts.get(message)) !== null && _a !== void 0 ? _a : 0) + 1);
    }
    get notes() {
        return [...this.noteCounts].map(([message, count]) => ({ message, count }));
    }
}
const toTime = (value, label) => {
    if (value === undefined || value === null || value === '')
        return undefined;
    const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
    if (!Number.isFinite(time))
        throw new Error(`"${label}" is not a date: ${JSON.stringify(value)}`);
    return time;
};
const triggerLabel = (trigger) => trigger.id ? `${trigger.type} trigger "${trigger.id}"` : `${trigger.type} trigger`;
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
class AnalysisReplayService {
    constructor(nodeManager, registry) {
        this.blockManager = new WorkflowBlockManagerService_1.default();
        this.jobs = new Map();
        this.nodeManager = nodeManager;
        this.registry = registry;
        this.executionService = new AnalysisExecutionService_1.default(nodeManager, registry);
        this.triggerService = new AnalysisTriggerService_1.default(nodeManager, registry);
    }
    // ─────────────────────────────────────────────────────
    //  PLAN
    // ─────────────────────────────────────────────────────
    /**
     * What a replay over the period would do, without running anything: the runs (times and
     * triggers), the blocks that behave differently, and the problems that keep it from running.
     */
    planReplay(analysisNode, request) {
        var _a, _b, _c, _d;
        return __awaiter(this, void 0, void 0, function* () {
            const problems = [];
            const maxRuns = (_a = request.maxRuns) !== null && _a !== void 0 ? _a : exports.DEFAULT_MAX_REPLAY_RUNS;
            const timeZone = request.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
            const now = Date.now();
            let from = NaN;
            let to = now;
            try {
                from = (_b = toTime(request.from, 'from')) !== null && _b !== void 0 ? _b : NaN;
                if (isNaN(from))
                    problems.push('Give the first time to replay ("from").');
                to = Math.min((_c = toTime(request.to, 'to')) !== null && _c !== void 0 ? _c : now, now);
            }
            catch (error) {
                problems.push(messageOf(error));
            }
            if (!isNaN(from) && from >= to) {
                problems.push(from > now ? 'The period is in the future: there is nothing to replay yet.' : '"from" must be before "to".');
            }
            const triggers = yield this.triggerService.getTriggerConfig(analysisNode);
            const wanted = ((_d = request.triggerIds) === null || _d === void 0 ? void 0 : _d.length) ? new Set(request.triggerIds) : undefined;
            const planned = [];
            const ignoredTriggers = [];
            const byTime = new Map();
            for (const trigger of triggers) {
                if (wanted && !(trigger.id && wanted.has(trigger.id)))
                    continue;
                if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.COV) {
                    ignoredTriggers.push({
                        id: trigger.id,
                        type: trigger.type,
                        reason: 'A COV trigger fires when a value changes, not on a schedule: a replay cannot tell when it would have fired.',
                    });
                    continue;
                }
                if (problems.length > 0)
                    continue; // no valid period: list the schedules, no runs
                let times;
                let schedule;
                try {
                    ({ times, schedule } = this.scheduleTimes(trigger, from, to, timeZone, maxRuns));
                }
                catch (error) {
                    problems.push(`${triggerLabel(trigger)}: ${messageOf(error)}`);
                    continue;
                }
                planned.push({ id: trigger.id, type: trigger.type, schedule, runs: times.length });
                for (const time of times) {
                    if (!byTime.has(time))
                        byTime.set(time, { time, triggerId: trigger.id, triggerType: trigger.type });
                }
            }
            if (wanted) {
                for (const id of wanted) {
                    if (!triggers.some((trigger) => trigger.id === id))
                        problems.push(`The analysis has no trigger "${id}".`);
                }
            }
            if (problems.length === 0 && planned.length === 0) {
                problems.push(ignoredTriggers.length > 0
                    ? 'Nothing to replay: the analysis only has COV triggers, which fire on value changes, not on a schedule.'
                    : 'Nothing to replay: the analysis has no CRON or INTERVAL_TIME trigger.');
            }
            const runs = [...byTime.values()].sort((a, b) => a.time - b.time);
            if (runs.length > maxRuns) {
                problems.push(`More than ${maxRuns} runs over this period: replay a shorter period, or several in turn.`);
            }
            return {
                from,
                to,
                timeZone,
                triggers: planned,
                ignoredTriggers,
                runs: runs.slice(0, maxRuns),
                maxRuns,
                blocks: yield this.describeBlocks(analysisNode),
                problems,
            };
        });
    }
    /**
     * The times a trigger fires over [from, to] — at most maxRuns + 1, enough to tell "too many".
     * CRON: the expression in `timeZone`. INTERVAL_TIME: whole multiples of the interval since
     * 1970-01-01 UTC (a live interval starts when its organ does, so it has no fixed phase).
     */
    scheduleTimes(trigger, from, to, timeZone, maxRuns) {
        if (trigger.type === analysisTrigger_1.TRIGGER_TYPE.CRON) {
            if (!trigger.cronExpression)
                throw new Error('it has no cron expression');
            try {
                // The same reading of the expression as the organ's live runs (cronSchedule).
                const times = (0, cronSchedule_1.cronTimesBetween)(trigger.cronExpression, from, to, { timeZone, limit: maxRuns + 1 });
                return { times, schedule: trigger.cronExpression };
            }
            catch (error) {
                throw new Error(`invalid cron expression "${trigger.cronExpression}": ${messageOf(error)}`);
            }
        }
        const times = [];
        const interval = trigger.intervalTimeMs;
        if (!interval || interval <= 0)
            throw new Error('it has no interval');
        for (let time = Math.ceil(from / interval) * interval; time <= to && times.length <= maxRuns; time += interval) {
            times.push(time);
        }
        return { times, schedule: `every ${interval} ms` };
    }
    /** The blocks of every workflow (sub-workflows included) whose behaviour differs in a replay. */
    describeBlocks(analysisNode) {
        return __awaiter(this, void 0, void 0, function* () {
            const notes = [];
            const workflows = [
                ['resolver', yield this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode)],
                ['input', yield this.nodeManager.getAnalysisInputNode(analysisNode)],
                ['execution', yield this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode)],
            ];
            for (const [workflow, node] of workflows) {
                const dag = yield this.blockManager.loadWorkflowDAG(node);
                const macrosSeen = new Set();
                const visit = (blocks) => {
                    var _a, _b;
                    for (const block of blocks) {
                        if (this.registry.has(block.algorithmName)) {
                            const algorithm = this.registry.get(block.algorithmName);
                            const behaviour = (0, core_1.replayBehaviourOf)(algorithm, block.parameters);
                            if (behaviour) {
                                notes.push(Object.assign({ workflow, block: block.name, algorithm: block.algorithmName, behaviour }, (typeof algorithm.replay === 'function' && (block.inputBlockIds.length > 0 || Object.keys((_a = block.parameterBlockIds) !== null && _a !== void 0 ? _a : {}).length > 0)
                                    ? { decidedAtRunTime: true }
                                    : {})));
                            }
                        }
                        for (const sub of [block.subWorkflow, block.thenWorkflow, block.elseWorkflow]) {
                            if (sub)
                                visit(sub.blocks);
                        }
                        // The blocks of the macro a MACRO block calls behave in a replay like any other.
                        if (((_b = block.macro) === null || _b === void 0 ? void 0 : _b.definition) && !macrosSeen.has(block.macro.definition.id)) {
                            macrosSeen.add(block.macro.definition.id);
                            visit(block.macro.definition.blocks);
                        }
                    }
                };
                visit(dag.blocks);
            }
            return notes;
        });
    }
    // ─────────────────────────────────────────────────────
    //  RUN
    // ─────────────────────────────────────────────────────
    /** Replays the analysis over the period and resolves when it is done (or cancelled). */
    replay(analysisNode, options) {
        return __awaiter(this, void 0, void 0, function* () {
            const plan = yield this.planReplay(analysisNode, options);
            if (plan.problems.length > 0)
                throw new Error(plan.problems.join(' '));
            const result = this.emptyResult(plan, options.mode);
            yield this.runPlan(analysisNode, plan, options.mode, result, options.signal, options.onRun);
            return result;
        });
    }
    emptyResult(plan, mode) {
        return {
            mode,
            from: plan.from,
            to: plan.to,
            timeZone: plan.timeZone,
            total: plan.runs.length,
            done: 0,
            cancelled: false,
            runs: [],
            writes: [],
            writesTotal: 0,
            notes: [],
            blocks: plan.blocks,
        };
    }
    /** Runs the plan's runs in time order, one after the other, filling `result` as it goes. */
    runPlan(analysisNode, plan, mode, result, signal, onRun) {
        return __awaiter(this, void 0, void 0, function* () {
            const journal = new Journal();
            result.writes = journal.writes;
            let wholeRunFailures = 0;
            for (const [index, run] of plan.runs.entries()) {
                if (signal === null || signal === void 0 ? void 0 : signal.aborted) {
                    result.cancelled = true;
                    break;
                }
                const replay = {
                    mode,
                    journal,
                    snapToleranceMs: mode === 'write' ? this.snapTolerance(plan.runs, index) : undefined,
                };
                let summary;
                try {
                    const execution = yield this.executionService.executeAnalysis(analysisNode, {
                        referenceTime: run.time,
                        trigger: { id: run.triggerId, type: run.triggerType },
                        replay,
                    });
                    summary = this.summarize(run, execution);
                    wholeRunFailures = 0;
                }
                catch (error) {
                    // The anchor or the work-node resolver failed: no work node ran.
                    summary = Object.assign(Object.assign({}, this.summaryBase(run)), { errors: [messageOf(error)] });
                    wholeRunFailures++;
                }
                result.runs.push(summary);
                result.done = index + 1;
                result.writesTotal = journal.writesTotal;
                result.notes = journal.notes;
                onRun === null || onRun === void 0 ? void 0 : onRun(summary, result.done, result.total);
                if (wholeRunFailures >= MAX_WHOLE_RUN_FAILURES) {
                    result.error = `Stopped: the last ${wholeRunFailures} runs failed before any work node ran (${summary.errors[0]}).`;
                    break;
                }
                // Once the graph's models are loaded, a run never waits on the network: a whole replay
                // would chain through without ever letting the server answer a request — the polls
                // of this replay, the cancel, anyone else's. Let it breathe between runs.
                yield new Promise((resolve) => setImmediate(resolve));
            }
            result.writesTotal = journal.writesTotal;
            result.notes = journal.notes;
        });
    }
    /**
     * How close an existing point must be to a catch-up's point to be the same run's: a live run
     * stamps "now", a few ms after its slot. Never more than half the gap to the next or previous
     * run, so a point is never taken for its neighbour's.
     */
    snapTolerance(runs, index) {
        let tolerance = MAX_SNAP_MS;
        if (index > 0)
            tolerance = Math.min(tolerance, (runs[index].time - runs[index - 1].time) / 2);
        if (index < runs.length - 1)
            tolerance = Math.min(tolerance, (runs[index + 1].time - runs[index].time) / 2);
        return Math.max(0, Math.floor(tolerance) - 1);
    }
    summaryBase(run) {
        return {
            time: run.time,
            triggerId: run.triggerId,
            triggerType: run.triggerType,
            workNodes: 0,
            failedWorkNodes: 0,
            blockErrors: 0,
            heldBack: 0,
            errors: [],
        };
    }
    summarize(run, execution) {
        var _a;
        const summary = this.summaryBase(run);
        summary.workNodes = execution.results.length;
        const addError = (message) => {
            if (summary.errors.length < MAX_ERRORS_PER_RUN)
                summary.errors.push(message);
        };
        for (const workNode of execution.results) {
            if (!workNode.success) {
                summary.failedWorkNodes++;
                addError(`${workNode.workNodeName}: ${workNode.error}`);
            }
            for (const failure of (_a = workNode.blockFailures) !== null && _a !== void 0 ? _a : []) {
                if (failure.reason === 'error') {
                    summary.blockErrors++;
                    addError(`${workNode.workNodeName}${(0, WorkflowExecutionService_1.describeFailurePlace)(failure)}: ${failure.error}`);
                }
                else if (failure.reason === 'replay') {
                    summary.heldBack++;
                }
            }
        }
        return summary;
    }
    // ─────────────────────────────────────────────────────
    //  BACKGROUND JOBS (for an HTTP API: start, poll, cancel)
    // ─────────────────────────────────────────────────────
    /**
     * Starts a replay in the background and returns its job at once; poll it with getReplayJob.
     * Throws when the replay cannot run as asked, or one of the same analysis is still running.
     */
    startReplay(analysisNode, options) {
        return __awaiter(this, void 0, void 0, function* () {
            this.forgetOldJobs();
            const analysisId = analysisNode.getId().get();
            const running = [...this.jobs.values()].find((job) => job.analysisId === analysisId && job.status === 'running');
            if (running)
                throw new Error(`A replay of this analysis is already running (job ${running.id}).`);
            // Registered before planning, so a second request cannot slip in meanwhile.
            const job = {
                id: (0, crypto_1.randomBytes)(8).toString('hex'),
                analysisId,
                analysisName: analysisNode.getName().get(),
                status: 'running',
                startedAt: Date.now(),
                signal: { aborted: false },
                result: undefined,
            };
            this.jobs.set(job.id, job);
            let plan;
            try {
                plan = yield this.planReplay(analysisNode, options);
                if (plan.problems.length > 0)
                    throw new Error(plan.problems.join(' '));
            }
            catch (error) {
                this.jobs.delete(job.id);
                throw error;
            }
            job.result = this.emptyResult(plan, options.mode);
            this.runPlan(analysisNode, plan, options.mode, job.result, job.signal)
                .then(() => {
                job.status = job.result.cancelled ? 'cancelled' : job.result.error ? 'failed' : 'done';
            })
                .catch((error) => {
                job.status = 'failed';
                job.result.error = messageOf(error);
            })
                .finally(() => {
                job.finishedAt = Date.now();
            });
            return this.view(job);
        });
    }
    /**
     * The job as it stands. `runsFrom` / `writesFrom` skip the runs and writes a client already
     * has; `writesLimit` caps the writes returned (default 5000).
     */
    getReplayJob(jobId, { runsFrom = 0, writesFrom = 0, writesLimit = 5000 } = {}) {
        const job = this.jobs.get(jobId);
        return job ? this.view(job, runsFrom, writesFrom, writesLimit) : undefined;
    }
    /** Asks the job to stop: it does after the run in progress. Undefined when there is no such job. */
    cancelReplay(jobId) {
        const job = this.jobs.get(jobId);
        if (!job)
            return undefined;
        if (job.status === 'running')
            job.signal.aborted = true;
        return this.view(job);
    }
    view(job, runsFrom = 0, writesFrom = 0, writesLimit = 5000) {
        const _a = job.result, { runs, writes } = _a, rest = __rest(_a, ["runs", "writes"]);
        const runsStart = Math.max(0, Math.floor(runsFrom) || 0);
        const writesStart = Math.max(0, Math.floor(writesFrom) || 0);
        return Object.assign(Object.assign({}, rest), { notes: [...rest.notes], id: job.id, analysisId: job.analysisId, analysisName: job.analysisName, status: job.status, startedAt: job.startedAt, finishedAt: job.finishedAt, runsFrom: runsStart, runs: runs.slice(runsStart), writesFrom: writesStart, writes: writes.slice(writesStart, writesStart + Math.max(0, writesLimit)), writesListed: writes.length });
    }
    forgetOldJobs() {
        const now = Date.now();
        const finished = [...this.jobs.values()]
            .filter((job) => job.status !== 'running')
            .sort((a, b) => { var _a, _b; return ((_a = b.finishedAt) !== null && _a !== void 0 ? _a : 0) - ((_b = a.finishedAt) !== null && _b !== void 0 ? _b : 0); });
        finished.forEach((job, index) => {
            var _a;
            if (index >= MAX_FINISHED_JOBS || now - ((_a = job.finishedAt) !== null && _a !== void 0 ? _a : now) > JOB_RETENTION_MS) {
                this.jobs.delete(job.id);
            }
        });
    }
}
exports.default = AnalysisReplayService;
//# sourceMappingURL=AnalysisReplayService.js.map