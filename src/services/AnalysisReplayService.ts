/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import {
    AlgorithmParams,
    AlgorithmRegistry,
    ReplayBehaviour,
    ReplayExecution,
    ReplayJournal,
    ReplayMode,
    ReplayWrite,
    replayBehaviourOf,
} from '../algorithms/definitions/core';
import { TRIGGER_TYPE } from '../constants/analysisTrigger';
import { IWorkflowBlock } from '../interfaces/IWorkflowBlock';
import AnalysisExecutionService, { AnalysisExecutionResult } from './AnalysisExecutionService';
import { describeFailurePlace } from './WorkflowExecutionService';
import AnalysisTriggerService, { IResolvedTrigger } from './AnalysisTriggerService';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import WorkflowBlockManagerService from './WorkflowBlockManagerService';
import { cronTimesBetween } from './cronSchedule';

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
export const DEFAULT_MAX_REPLAY_RUNS = 2000;
/** The longest a catch-up looks around a point for a twin a live run wrote (it stamps "now", ms after the slot). */
const MAX_SNAP_MS = 30_000;
/** Writes a replay lists, at most; beyond, they are only counted. */
const MAX_LISTED_WRITES = 50_000;
/** Error messages kept per run. */
const MAX_ERRORS_PER_RUN = 5;
/** Consecutive runs failing before any work node ran: the anchor or the work-node resolver is broken, and will stay so. */
const MAX_WHOLE_RUN_FAILURES = 3;
/** Finished jobs are forgotten after this, and beyond this many. */
const JOB_RETENTION_MS = 3_600_000;
const MAX_FINISHED_JOBS = 20;

export interface ReplayRequest {
    /** First time to replay (epoch ms, or a date string). */
    from: number | string | Date;
    /** Last time to replay; default now. A future time is brought back to now. */
    to?: number | string | Date;
    /** Only the triggers with these ids; default every CRON and INTERVAL_TIME trigger. */
    triggerIds?: string[];
    /** IANA time zone of the CRON expressions; default the process's, like the organ's cron jobs. */
    timeZone?: string;
    /** Refuse a replay of more runs than this. Default DEFAULT_MAX_REPLAY_RUNS. */
    maxRuns?: number;
}

export interface ReplayOptions extends ReplayRequest {
    mode: ReplayMode;
    /** Called after each run. */
    onRun?: (run: ReplayRunSummary, done: number, total: number) => void;
    /** Checked between runs: once aborted, the replay stops after the run in progress. */
    signal?: { aborted: boolean };
}

/** One time the analysis would have run. */
export interface ReplayRun {
    time: number;
    triggerId?: string;
    triggerType: TRIGGER_TYPE;
}

/** A block that behaves differently in a replay (see ReplayBehaviour). */
export interface ReplayBlockNote {
    workflow: 'resolver' | 'input' | 'execution';
    block: string;
    algorithm: string;
    behaviour: ReplayBehaviour;
    /** Decided when the block runs, from what it is given (e.g. an HTTP command wired from another block). */
    decidedAtRunTime?: boolean;
}

export interface ReplayPlan {
    from: number;
    to: number;
    timeZone: string;
    /** The schedules replayed, with how many runs each gives over the period. */
    triggers: { id?: string; type: TRIGGER_TYPE; schedule: string; runs: number }[];
    /** Triggers a replay cannot reproduce, and why. */
    ignoredTriggers: { id?: string; type: string; reason: string }[];
    /** Every run, in time order. Two schedules firing at the same time run once. */
    runs: ReplayRun[];
    maxRuns: number;
    /** The blocks that behave differently in a replay. */
    blocks: ReplayBlockNote[];
    /** Why the replay cannot run as asked. Empty when it can. */
    problems: string[];
}

export interface ReplayRunSummary {
    time: number;
    triggerId?: string;
    triggerType: string;
    workNodes: number;
    /** Work nodes whose run stopped (an error under errorPolicy "stop", or outside any block). */
    failedWorkNodes: number;
    /** Blocks that failed, under errorPolicy "continue". */
    blockErrors: number;
    /** Blocks not run because they change the present or act outside. */
    heldBack: number;
    /** The first error messages. */
    errors: string[];
}

export interface ReplayResult {
    mode: ReplayMode;
    from: number;
    to: number;
    timeZone: string;
    total: number;
    done: number;
    cancelled: boolean;
    /** Why the replay stopped before the end, when it did not just finish or get cancelled. */
    error?: string;
    runs: ReplayRunSummary[];
    /** The points written — or, in a preview, that would be. The first MAX_LISTED_WRITES. */
    writes: ReplayWrite[];
    /** How many points in all (writes lists at most MAX_LISTED_WRITES). */
    writesTotal: number;
    /** Things worth knowing, once each, with how many times they came up. */
    notes: { message: string; count: number }[];
    blocks: ReplayBlockNote[];
}

export type ReplayJobStatus = 'running' | 'done' | 'cancelled' | 'failed';

/** A replay running in the background (startReplay), as a client polls it. */
export interface ReplayJobView extends Omit<ReplayResult, 'runs' | 'writes'> {
    id: string;
    analysisId: string;
    analysisName: string;
    status: ReplayJobStatus;
    startedAt: number;
    finishedAt?: number;
    /** runs[runsFrom…]: a client that already holds the first runs asks only for the new ones. */
    runsFrom: number;
    runs: ReplayRunSummary[];
    /** writes[writesFrom…] (at most the asked limit), same idea. */
    writesFrom: number;
    writes: ReplayWrite[];
    /** How many writes are listed in all, so far. */
    writesListed: number;
}

interface ReplayJob {
    id: string;
    analysisId: string;
    analysisName: string;
    status: ReplayJobStatus;
    startedAt: number;
    finishedAt?: number;
    signal: { aborted: boolean };
    result: ReplayResult;
}

/** Collects the writes and notes of one replay, across its runs. */
class Journal implements ReplayJournal {
    readonly writes: ReplayWrite[] = [];
    writesTotal = 0;
    private readonly noteCounts = new Map<string, number>();

    write(entry: ReplayWrite): void {
        this.writesTotal++;
        if (this.writes.length < MAX_LISTED_WRITES) this.writes.push(entry);
    }

    note(message: string): void {
        this.noteCounts.set(message, (this.noteCounts.get(message) ?? 0) + 1);
    }

    get notes(): { message: string; count: number }[] {
        return [...this.noteCounts].map(([message, count]) => ({ message, count }));
    }
}

const toTime = (value: number | string | Date | undefined, label: string): number | undefined => {
    if (value === undefined || value === null || value === '') return undefined;
    const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
    if (!Number.isFinite(time)) throw new Error(`"${label}" is not a date: ${JSON.stringify(value)}`);
    return time;
};

const triggerLabel = (trigger: { id?: string; type: string }): string =>
    trigger.id ? `${trigger.type} trigger "${trigger.id}"` : `${trigger.type} trigger`;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export default class AnalysisReplayService {
    private readonly nodeManager: AnalyticNodeManagerService;
    private readonly registry: AlgorithmRegistry;
    private readonly executionService: AnalysisExecutionService;
    private readonly triggerService: AnalysisTriggerService;
    private readonly blockManager = new WorkflowBlockManagerService();
    private readonly jobs = new Map<string, ReplayJob>();

    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry) {
        this.nodeManager = nodeManager;
        this.registry = registry;
        this.executionService = new AnalysisExecutionService(nodeManager, registry);
        this.triggerService = new AnalysisTriggerService(nodeManager, registry);
    }

    // ─────────────────────────────────────────────────────
    //  PLAN
    // ─────────────────────────────────────────────────────

    /**
     * What a replay over the period would do, without running anything: the runs (times and
     * triggers), the blocks that behave differently, and the problems that keep it from running.
     */
    public async planReplay(analysisNode: SpinalNode<any>, request: ReplayRequest): Promise<ReplayPlan> {
        const problems: string[] = [];
        const maxRuns = request.maxRuns ?? DEFAULT_MAX_REPLAY_RUNS;
        const timeZone = request.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
        const now = Date.now();

        let from = NaN;
        let to = now;
        try {
            from = toTime(request.from, 'from') ?? NaN;
            if (isNaN(from)) problems.push('Give the first time to replay ("from").');
            to = Math.min(toTime(request.to, 'to') ?? now, now);
        } catch (error) {
            problems.push(messageOf(error));
        }
        if (!isNaN(from) && from >= to) {
            problems.push(from > now ? 'The period is in the future: there is nothing to replay yet.' : '"from" must be before "to".');
        }

        const triggers = await this.triggerService.getTriggerConfig(analysisNode);
        const wanted = request.triggerIds?.length ? new Set(request.triggerIds) : undefined;
        const planned: ReplayPlan['triggers'] = [];
        const ignoredTriggers: ReplayPlan['ignoredTriggers'] = [];
        const byTime = new Map<number, ReplayRun>();

        for (const trigger of triggers) {
            if (wanted && !(trigger.id && wanted.has(trigger.id))) continue;
            if (trigger.type === TRIGGER_TYPE.COV) {
                ignoredTriggers.push({
                    id: trigger.id,
                    type: trigger.type,
                    reason: 'A COV trigger fires when a value changes, not on a schedule: a replay cannot tell when it would have fired.',
                });
                continue;
            }
            if (problems.length > 0) continue; // no valid period: list the schedules, no runs
            let times: number[];
            let schedule: string;
            try {
                ({ times, schedule } = this.scheduleTimes(trigger, from, to, timeZone, maxRuns));
            } catch (error) {
                problems.push(`${triggerLabel(trigger)}: ${messageOf(error)}`);
                continue;
            }
            planned.push({ id: trigger.id, type: trigger.type, schedule, runs: times.length });
            for (const time of times) {
                if (!byTime.has(time)) byTime.set(time, { time, triggerId: trigger.id, triggerType: trigger.type });
            }
        }

        if (wanted) {
            for (const id of wanted) {
                if (!triggers.some((trigger) => trigger.id === id)) problems.push(`The analysis has no trigger "${id}".`);
            }
        }
        if (problems.length === 0 && planned.length === 0) {
            problems.push(
                ignoredTriggers.length > 0
                    ? 'Nothing to replay: the analysis only has COV triggers, which fire on value changes, not on a schedule.'
                    : 'Nothing to replay: the analysis has no CRON or INTERVAL_TIME trigger.'
            );
        }

        const runs = [...byTime.values()].sort((a, b) => a.time - b.time);
        if (runs.length > maxRuns) {
            problems.push(
                `More than ${maxRuns} runs over this period: replay a shorter period, or several in turn.`
            );
        }

        return {
            from,
            to,
            timeZone,
            triggers: planned,
            ignoredTriggers,
            runs: runs.slice(0, maxRuns),
            maxRuns,
            blocks: await this.describeBlocks(analysisNode),
            problems,
        };
    }

    /**
     * The times a trigger fires over [from, to] — at most maxRuns + 1, enough to tell "too many".
     * CRON: the expression in `timeZone`. INTERVAL_TIME: whole multiples of the interval since
     * 1970-01-01 UTC (a live interval starts when its organ does, so it has no fixed phase).
     */
    private scheduleTimes(
        trigger: IResolvedTrigger,
        from: number,
        to: number,
        timeZone: string,
        maxRuns: number
    ): { times: number[]; schedule: string } {
        if (trigger.type === TRIGGER_TYPE.CRON) {
            if (!trigger.cronExpression) throw new Error('it has no cron expression');
            try {
                // The same reading of the expression as the organ's live runs (cronSchedule).
                const times = cronTimesBetween(trigger.cronExpression, from, to, { timeZone, limit: maxRuns + 1 });
                return { times, schedule: trigger.cronExpression };
            } catch (error) {
                throw new Error(`invalid cron expression "${trigger.cronExpression}": ${messageOf(error)}`);
            }
        }

        const times: number[] = [];
        const interval = trigger.intervalTimeMs;
        if (!interval || interval <= 0) throw new Error('it has no interval');
        for (let time = Math.ceil(from / interval) * interval; time <= to && times.length <= maxRuns; time += interval) {
            times.push(time);
        }
        return { times, schedule: `every ${interval} ms` };
    }

    /** The blocks of every workflow (sub-workflows included) whose behaviour differs in a replay. */
    private async describeBlocks(analysisNode: SpinalNode<any>): Promise<ReplayBlockNote[]> {
        const notes: ReplayBlockNote[] = [];
        const workflows: [ReplayBlockNote['workflow'], SpinalNode<any>][] = [
            ['resolver', await this.nodeManager.getAnalysisWorknodeResolverNode(analysisNode)],
            ['input', await this.nodeManager.getAnalysisInputNode(analysisNode)],
            ['execution', await this.nodeManager.getAnalysisExecutionWorkflowNode(analysisNode)],
        ];
        for (const [workflow, node] of workflows) {
            const dag = await this.blockManager.loadWorkflowDAG(node);
            const macrosSeen = new Set<string>();
            const visit = (blocks: IWorkflowBlock[]) => {
                for (const block of blocks) {
                    if (this.registry.has(block.algorithmName)) {
                        const algorithm = this.registry.get(block.algorithmName);
                        const behaviour = replayBehaviourOf(algorithm, block.parameters as AlgorithmParams);
                        if (behaviour) {
                            notes.push({
                                workflow,
                                block: block.name,
                                algorithm: block.algorithmName,
                                behaviour,
                                ...(typeof algorithm.replay === 'function' && (block.inputBlockIds.length > 0 || Object.keys(block.parameterBlockIds ?? {}).length > 0)
                                    ? { decidedAtRunTime: true }
                                    : {}),
                            });
                        }
                    }
                    for (const sub of [block.subWorkflow, block.thenWorkflow, block.elseWorkflow]) {
                        if (sub) visit(sub.blocks);
                    }
                    // The blocks of the macro a MACRO block calls behave in a replay like any other.
                    if (block.macro?.definition && !macrosSeen.has(block.macro.definition.id)) {
                        macrosSeen.add(block.macro.definition.id);
                        visit(block.macro.definition.blocks);
                    }
                }
            };
            visit(dag.blocks);
        }
        return notes;
    }

    // ─────────────────────────────────────────────────────
    //  RUN
    // ─────────────────────────────────────────────────────

    /** Replays the analysis over the period and resolves when it is done (or cancelled). */
    public async replay(analysisNode: SpinalNode<any>, options: ReplayOptions): Promise<ReplayResult> {
        const plan = await this.planReplay(analysisNode, options);
        if (plan.problems.length > 0) throw new Error(plan.problems.join(' '));
        const result = this.emptyResult(plan, options.mode);
        await this.runPlan(analysisNode, plan, options.mode, result, options.signal, options.onRun);
        return result;
    }

    private emptyResult(plan: ReplayPlan, mode: ReplayMode): ReplayResult {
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
    private async runPlan(
        analysisNode: SpinalNode<any>,
        plan: ReplayPlan,
        mode: ReplayMode,
        result: ReplayResult,
        signal?: { aborted: boolean },
        onRun?: ReplayOptions['onRun']
    ): Promise<void> {
        const journal = new Journal();
        result.writes = journal.writes;
        let wholeRunFailures = 0;

        for (const [index, run] of plan.runs.entries()) {
            if (signal?.aborted) {
                result.cancelled = true;
                break;
            }
            const replay: ReplayExecution = {
                mode,
                journal,
                snapToleranceMs: mode === 'write' ? this.snapTolerance(plan.runs, index) : undefined,
            };

            let summary: ReplayRunSummary;
            try {
                const execution = await this.executionService.executeAnalysis(analysisNode, {
                    referenceTime: run.time,
                    trigger: { id: run.triggerId, type: run.triggerType },
                    replay,
                });
                summary = this.summarize(run, execution);
                wholeRunFailures = 0;
            } catch (error) {
                // The anchor or the work-node resolver failed: no work node ran.
                summary = { ...this.summaryBase(run), errors: [messageOf(error)] };
                wholeRunFailures++;
            }

            result.runs.push(summary);
            result.done = index + 1;
            result.writesTotal = journal.writesTotal;
            result.notes = journal.notes;
            onRun?.(summary, result.done, result.total);

            if (wholeRunFailures >= MAX_WHOLE_RUN_FAILURES) {
                result.error = `Stopped: the last ${wholeRunFailures} runs failed before any work node ran (${summary.errors[0]}).`;
                break;
            }
            // Once the graph's models are loaded, a run never waits on the network: a whole replay
            // would chain through without ever letting the server answer a request — the polls
            // of this replay, the cancel, anyone else's. Let it breathe between runs.
            await new Promise((resolve) => setImmediate(resolve));
        }
        result.writesTotal = journal.writesTotal;
        result.notes = journal.notes;
    }

    /**
     * How close an existing point must be to a catch-up's point to be the same run's: a live run
     * stamps "now", a few ms after its slot. Never more than half the gap to the next or previous
     * run, so a point is never taken for its neighbour's.
     */
    private snapTolerance(runs: ReplayRun[], index: number): number {
        let tolerance = MAX_SNAP_MS;
        if (index > 0) tolerance = Math.min(tolerance, (runs[index].time - runs[index - 1].time) / 2);
        if (index < runs.length - 1) tolerance = Math.min(tolerance, (runs[index + 1].time - runs[index].time) / 2);
        return Math.max(0, Math.floor(tolerance) - 1);
    }

    private summaryBase(run: ReplayRun): ReplayRunSummary {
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

    private summarize(run: ReplayRun, execution: AnalysisExecutionResult): ReplayRunSummary {
        const summary = this.summaryBase(run);
        summary.workNodes = execution.results.length;
        const addError = (message: string) => {
            if (summary.errors.length < MAX_ERRORS_PER_RUN) summary.errors.push(message);
        };
        for (const workNode of execution.results) {
            if (!workNode.success) {
                summary.failedWorkNodes++;
                addError(`${workNode.workNodeName}: ${workNode.error}`);
            }
            for (const failure of workNode.blockFailures ?? []) {
                if (failure.reason === 'error') {
                    summary.blockErrors++;
                    addError(`${workNode.workNodeName}${describeFailurePlace(failure)}: ${failure.error}`);
                } else if (failure.reason === 'replay') {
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
    public async startReplay(analysisNode: SpinalNode<any>, options: ReplayRequest & { mode: ReplayMode }): Promise<ReplayJobView> {
        this.forgetOldJobs();
        const analysisId = analysisNode.getId().get();
        const running = [...this.jobs.values()].find((job) => job.analysisId === analysisId && job.status === 'running');
        if (running) throw new Error(`A replay of this analysis is already running (job ${running.id}).`);

        // Registered before planning, so a second request cannot slip in meanwhile.
        const job: ReplayJob = {
            id: randomBytes(8).toString('hex'),
            analysisId,
            analysisName: analysisNode.getName().get(),
            status: 'running',
            startedAt: Date.now(),
            signal: { aborted: false },
            result: undefined as unknown as ReplayResult,
        };
        this.jobs.set(job.id, job);

        let plan: ReplayPlan;
        try {
            plan = await this.planReplay(analysisNode, options);
            if (plan.problems.length > 0) throw new Error(plan.problems.join(' '));
        } catch (error) {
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
    }

    /**
     * The job as it stands. `runsFrom` / `writesFrom` skip the runs and writes a client already
     * has; `writesLimit` caps the writes returned (default 5000).
     */
    public getReplayJob(
        jobId: string,
        { runsFrom = 0, writesFrom = 0, writesLimit = 5000 }: { runsFrom?: number; writesFrom?: number; writesLimit?: number } = {}
    ): ReplayJobView | undefined {
        const job = this.jobs.get(jobId);
        return job ? this.view(job, runsFrom, writesFrom, writesLimit) : undefined;
    }

    /** Asks the job to stop: it does after the run in progress. Undefined when there is no such job. */
    public cancelReplay(jobId: string): ReplayJobView | undefined {
        const job = this.jobs.get(jobId);
        if (!job) return undefined;
        if (job.status === 'running') job.signal.aborted = true;
        return this.view(job);
    }

    private view(job: ReplayJob, runsFrom = 0, writesFrom = 0, writesLimit = 5000): ReplayJobView {
        const { runs, writes, ...rest } = job.result;
        const runsStart = Math.max(0, Math.floor(runsFrom) || 0);
        const writesStart = Math.max(0, Math.floor(writesFrom) || 0);
        return {
            ...rest,
            notes: [...rest.notes],
            id: job.id,
            analysisId: job.analysisId,
            analysisName: job.analysisName,
            status: job.status,
            startedAt: job.startedAt,
            finishedAt: job.finishedAt,
            runsFrom: runsStart,
            runs: runs.slice(runsStart),
            writesFrom: writesStart,
            writes: writes.slice(writesStart, writesStart + Math.max(0, writesLimit)),
            writesListed: writes.length,
        };
    }

    private forgetOldJobs(): void {
        const now = Date.now();
        const finished = [...this.jobs.values()]
            .filter((job) => job.status !== 'running')
            .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
        finished.forEach((job, index) => {
            if (index >= MAX_FINISHED_JOBS || now - (job.finishedAt ?? now) > JOB_RETENTION_MS) {
                this.jobs.delete(job.id);
            }
        });
    }
}
