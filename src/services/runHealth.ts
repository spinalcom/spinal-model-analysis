import { TRIGGER_TYPE } from '../constants/analysisTrigger';
import { cronScheduledTime, cronTimesBetween } from './cronSchedule';
import { AnalysisRunStats, RunDurations, runDurations } from './runStats';

/**
 * The run health of one analysis, worked out from what it keeps: its triggers, its run statistics
 * (runStats), since when it is as it is, whether a run is in progress, and which organs run it.
 * A pure function of those and of the time — AnalysisHealthService reads them from the graph.
 *
 * What it tells, the most serious first:
 * - stuck            a run in progress since far longer than its runs take (or its process died);
 * - organ-down       every organ that runs it stopped giving signs of life;
 * - unassigned       the organs run only what they are assigned, and none is assigned this one;
 * - failing          its last run is in error;
 * - late             a run was due (its interval, its CRON time) and did not happen;
 * - no-trigger       it is Active but nothing triggers it;
 * - no-work-node     its last run found no work node to run on;
 * - stopped-writing  its runs wrote at each run, and no longer write anything;
 * - partial          its last run had blocks in error or skipped;
 * - overlapping      its triggers are skipped again and again: its runs outlast its interval;
 * - never-ran        no run of it was ever counted.
 */

export type HealthProblemCode =
    | 'unreadable'
    | 'stuck'
    | 'organ-down'
    | 'unassigned'
    | 'failing'
    | 'late'
    | 'no-trigger'
    | 'no-work-node'
    | 'stopped-writing'
    | 'partial'
    | 'overlapping'
    | 'never-ran';

export type HealthSeverity = 'error' | 'warning' | 'info';

export interface HealthProblem {
    code: HealthProblemCode;
    severity: HealthSeverity;
    /** In English, for logs and API readers; a client words its own from `code` and `data`. */
    message: string;
    /** The figures behind it: times in epoch ms, durations in ms, counts. */
    data?: Record<string, number | string | string[] | undefined>;
}

/** The thresholds of the diagnosis. */
export const HEALTH_THRESHOLDS = {
    /** An interval trigger is late after this many of its periods without a run… */
    lateIntervals: 2,
    /** … plus a grace for the organ's sync and a run that takes time: this long (ms) at least… */
    lateGraceMs: 120_000,
    /** … or this many times what its runs usually take (their 95th percentile). */
    lateDurations: 3,
    /** A run in progress is taken for stuck after this many times its longest recent run… */
    stuckDurations: 20,
    /** … and never before this long (ms). */
    stuckMinMs: 3_600_000,
    /** "No longer writes": this many runs in a row wrote nothing… */
    emptyRuns: 3,
    /** … after at least this many runs in a row that wrote. */
    writingRunsBefore: 3,
    /** "Overlapping": at least this many triggers skipped… */
    overlapSkips: 3,
    /** … over this many last runs. */
    overlapRuns: 10,
};

/** A trigger, as far as the health is concerned. */
export interface HealthTrigger {
    id?: string;
    type: string;
    intervalTimeMs?: number;
    cronExpression?: string;
    blockRef?: string;
}

/** When the analysis is expected to run, from its time triggers. */
export interface HealthSchedule {
    /** The time trigger it is expected by — the most frequent one — and how often it fires (ms). */
    trigger?: HealthTrigger & { everyMs: number };
    /** That trigger is a CRON: the last time it was due, and the next one. */
    lastDueAt?: number;
    nextDueAt?: number;
    /** It has a COV trigger: it also runs when a value changes. */
    cov: boolean;
    /** Triggers whose schedule could not be read (a CRON expression cron-parser refuses). */
    unreadable?: string[];
}

/** The schedule of an analysis at `now`. */
export function scheduleOf(triggers: HealthTrigger[], now: number): HealthSchedule {
    const schedule: HealthSchedule = { cov: triggers.some((trigger) => trigger.type === TRIGGER_TYPE.COV) };
    for (const trigger of triggers) {
        let everyMs: number | undefined;
        let lastDueAt: number | undefined;
        let nextDueAt: number | undefined;
        if (trigger.type === TRIGGER_TYPE.INTERVAL_TIME) {
            if (typeof trigger.intervalTimeMs === 'number' && trigger.intervalTimeMs > 0) everyMs = trigger.intervalTimeMs;
        } else if (trigger.type === TRIGGER_TYPE.CRON && trigger.cronExpression) {
            try {
                lastDueAt = cronScheduledTime(trigger.cronExpression, now);
                const before = cronScheduledTime(trigger.cronExpression, lastDueAt - 1000);
                everyMs = lastDueAt - before;
                nextDueAt = cronTimesBetween(trigger.cronExpression, now + 1, now + 400 * 86_400_000, { limit: 1 })[0];
            } catch {
                (schedule.unreadable ??= []).push(trigger.id ?? trigger.cronExpression);
            }
        }
        if (everyMs === undefined || everyMs <= 0) continue;
        if (!schedule.trigger || everyMs < schedule.trigger.everyMs) {
            schedule.trigger = { ...trigger, everyMs };
            schedule.lastDueAt = lastDueAt;
            schedule.nextDueAt = nextDueAt;
        }
    }
    if (schedule.lastDueAt === undefined) delete schedule.lastDueAt;
    if (schedule.nextDueAt === undefined) delete schedule.nextDueAt;
    return schedule;
}

export interface HealthInput {
    now: number;
    active: boolean;
    triggers: HealthTrigger[];
    stats?: AnalysisRunStats;
    /** When the run in progress started; absent or 0 when none is. */
    runningSince?: number;
    /**
     * Since when the analysis is as it is: the later of its last update and of its last change of
     * status (0 when neither was ever stamped). Nothing was due before.
     */
    since: number;
    /** When its newest report ended — a run counted by a module that kept no statistics yet. */
    latestReportAt?: number;
    /**
     * The organs, as their records tell, when they could be read: `running` are those that run
     * this analysis. Absent: nothing is known of the organs.
     */
    organs?: { known: number; running: Array<{ name: string; alive?: boolean; lastSeenAt?: number }> };
}

export type HealthState = 'ok' | 'inactive' | HealthProblemCode;

export interface HealthDiagnosis {
    /** The most serious problem's code, else ok — or inactive for an analysis that is not Active. */
    state: HealthState;
    severity: HealthSeverity | 'ok' | 'inactive';
    /** The most serious first. */
    problems: HealthProblem[];
    schedule: HealthSchedule;
    durations?: RunDurations;
}

const SEVERITY_ORDER: HealthSeverity[] = ['error', 'warning', 'info'];

/** The health of one analysis (see the file's header). An Inactive analysis has no problem: it is not meant to run. */
export function diagnoseRunHealth(input: HealthInput): HealthDiagnosis {
    const { now, stats } = input;
    const T = HEALTH_THRESHOLDS;
    const schedule = scheduleOf(input.triggers, now);
    const durations = runDurations(stats);
    if (!input.active) return { state: 'inactive', severity: 'inactive', problems: [], schedule, ...(durations ? { durations } : {}) };

    const problems: HealthProblem[] = [];
    const add = (code: HealthProblemCode, severity: HealthSeverity, message: string, data?: HealthProblem['data']) =>
        problems.push({ code, severity, message, ...(data ? { data } : {}) });

    const lastRun = stats?.lastRun;
    const runningSince = input.runningSince && input.runningSince > 0 ? input.runningSince : 0;
    const lastAttemptAt = Math.max(lastRun?.at ?? 0, stats?.lastSkippedAt ?? 0, input.latestReportAt ?? 0);

    // ── A run that never ended ──
    let stuck = false;
    if (runningSince) {
        const limit = Math.max(T.stuckMinMs, T.stuckDurations * (durations?.maxMs ?? 0));
        if (now - runningSince > limit) {
            stuck = true;
            add('stuck', 'error', 'a run is in progress since far longer than its runs take: it hangs, or its process stopped in the middle', {
                runningSince,
                runningForMs: now - runningSince,
                usualMaxMs: durations?.maxMs,
            });
        }
    }

    // ── Nobody runs it ──
    let organDown = false;
    if (input.organs && input.organs.known > 0) {
        const running = input.organs.running;
        if (running.length === 0) {
            add('unassigned', 'error', 'the organs only run the analyses assigned to them, and this one is assigned to none');
        } else if (running.every((organ) => organ.alive === false)) {
            organDown = true;
            add('organ-down', 'error', 'the organ that runs it gives no sign of life', {
                organs: running.map((organ) => organ.name),
                lastSeenAt: Math.max(...running.map((organ) => organ.lastSeenAt ?? 0)) || undefined,
            });
        }
    }

    // ── Its last run failed ──
    if (lastRun?.status === 'error') {
        add('failing', 'error', 'its last run is in error', {
            at: lastRun.at,
            error: stats?.lastFailure?.error,
            failedRuns: stats?.streaks.failed,
            lastSuccessAt: stats?.lastSuccessAt,
        });
    }

    // ── A run was due and did not happen ──
    const unassigned = problems.some((problem) => problem.code === 'unassigned');
    let dueUnknown = false;
    if (schedule.trigger && !runningSince && !organDown && !unassigned) {
        const everyMs = schedule.trigger.everyMs;
        const grace = Math.max(T.lateGraceMs, T.lateDurations * (durations?.p95Ms ?? 0));
        if (schedule.trigger.type === TRIGGER_TYPE.CRON && schedule.lastDueAt !== undefined) {
            const due = schedule.lastDueAt;
            if (lastAttemptAt === 0 && input.since === 0) dueUnknown = true;
            else if (due > input.since && lastAttemptAt < due && now - due > grace) {
                add('late', 'error', 'the run due at its last CRON time did not happen', {
                    expectedAt: due,
                    lateByMs: now - due,
                    lastAttemptAt: lastAttemptAt || undefined,
                    everyMs,
                });
            }
        } else {
            const reference = Math.max(lastAttemptAt, input.since);
            if (reference === 0) dueUnknown = true;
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
        } else if (stats && stats.streaks.empty >= T.emptyRuns && stats.streaks.writingBefore >= T.writingRunsBefore) {
            add('stopped-writing', 'warning', 'its runs wrote something at each run, and no longer write anything', {
                emptyRuns: stats.streaks.empty,
                lastWriteAt: stats.lastWriteAt,
            });
        }
        if (lastRun.status === 'partial') {
            add('partial', 'warning', 'its last run had blocks in error or skipped', {
                at: lastRun.at,
                error: stats?.lastFailure?.status === 'partial' ? stats.lastFailure.error : undefined,
            });
        }
    }

    // ── Its triggers fire faster than it runs ──
    if (stats) {
        const window = stats.recent.slice(-T.overlapRuns);
        const skips = window.reduce((sum, sample) => sum + (sample.skips ?? 0), 0) + stats.pendingSkips;
        if (skips >= T.overlapSkips) {
            add('overlapping', 'warning', 'its triggers are skipped while a run is still in progress: its runs outlast its interval', {
                skips,
                runs: window.length,
                averageMs: durations?.averageMs,
                everyMs: schedule.trigger?.everyMs,
            });
        }
    }

    // ── No run counted yet ──
    if (!lastRun && lastAttemptAt === 0 && !stuck && input.triggers.length > 0 && !problems.some((p) => p.severity === 'error')) {
        if (runningSince) {
            // Its first run is in progress: nothing to say.
        } else if (dueUnknown) {
            add('never-ran', 'warning', 'no run of it was ever counted, and it is not known since when it should run');
        } else {
            add('never-ran', 'info', schedule.trigger ? 'its first run is not due yet' : 'it waits for a change of value: no run yet', {
                nextDueAt: schedule.nextDueAt,
            });
        }
    }

    problems.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
    const worst = problems[0];
    return {
        state: worst ? worst.code : 'ok',
        severity: worst ? worst.severity : 'ok',
        problems,
        schedule,
        ...(durations ? { durations } : {}),
    };
}
