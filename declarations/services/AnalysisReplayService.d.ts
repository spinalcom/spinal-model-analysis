import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { AlgorithmRegistry, ReplayBehaviour, ReplayMode, ReplayWrite } from '../algorithms/definitions/core';
import { TRIGGER_TYPE } from '../constants/analysisTrigger';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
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
export declare const DEFAULT_MAX_REPLAY_RUNS = 2000;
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
    signal?: {
        aborted: boolean;
    };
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
    triggers: {
        id?: string;
        type: TRIGGER_TYPE;
        schedule: string;
        runs: number;
    }[];
    /** Triggers a replay cannot reproduce, and why. */
    ignoredTriggers: {
        id?: string;
        type: string;
        reason: string;
    }[];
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
    notes: {
        message: string;
        count: number;
    }[];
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
export default class AnalysisReplayService {
    private readonly nodeManager;
    private readonly registry;
    private readonly executionService;
    private readonly triggerService;
    private readonly blockManager;
    private readonly jobs;
    constructor(nodeManager: AnalyticNodeManagerService, registry: AlgorithmRegistry);
    /**
     * What a replay over the period would do, without running anything: the runs (times and
     * triggers), the blocks that behave differently, and the problems that keep it from running.
     */
    planReplay(analysisNode: SpinalNode<any>, request: ReplayRequest): Promise<ReplayPlan>;
    /**
     * The times a trigger fires over [from, to] — at most maxRuns + 1, enough to tell "too many".
     * CRON: the expression in `timeZone`. INTERVAL_TIME: whole multiples of the interval since
     * 1970-01-01 UTC (a live interval starts when its organ does, so it has no fixed phase).
     */
    private scheduleTimes;
    /** The blocks of every workflow (sub-workflows included) whose behaviour differs in a replay. */
    private describeBlocks;
    /** Replays the analysis over the period and resolves when it is done (or cancelled). */
    replay(analysisNode: SpinalNode<any>, options: ReplayOptions): Promise<ReplayResult>;
    private emptyResult;
    /** Runs the plan's runs in time order, one after the other, filling `result` as it goes. */
    private runPlan;
    /**
     * How close an existing point must be to a catch-up's point to be the same run's: a live run
     * stamps "now", a few ms after its slot. Never more than half the gap to the next or previous
     * run, so a point is never taken for its neighbour's.
     */
    private snapTolerance;
    private summaryBase;
    private summarize;
    /**
     * Starts a replay in the background and returns its job at once; poll it with getReplayJob.
     * Throws when the replay cannot run as asked, or one of the same analysis is still running.
     */
    startReplay(analysisNode: SpinalNode<any>, options: ReplayRequest & {
        mode: ReplayMode;
    }): Promise<ReplayJobView>;
    /**
     * The job as it stands. `runsFrom` / `writesFrom` skip the runs and writes a client already
     * has; `writesLimit` caps the writes returned (default 5000).
     */
    getReplayJob(jobId: string, { runsFrom, writesFrom, writesLimit }?: {
        runsFrom?: number;
        writesFrom?: number;
        writesLimit?: number;
    }): ReplayJobView | undefined;
    /** Asks the job to stop: it does after the run in progress. Undefined when there is no such job. */
    cancelReplay(jobId: string): ReplayJobView | undefined;
    private view;
    private forgetOldJobs;
}
