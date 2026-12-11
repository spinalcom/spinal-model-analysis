import { countRunEffects } from '../algorithms/definitions/core';
import type { ExecutionReportSummary } from '../interfaces/IExecutionReport';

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
export const RUN_STATS_RECENT = 60;

/** Characters kept of the last failure's message. */
export const RUN_STATS_ERROR_CHARS = 400;

/** One run, as the statistics keep it. */
export interface RunSample {
    /** When the run ended (epoch ms). */
    at: number;
    durationMs: number;
    status: 'success' | 'partial' | 'error';
    /** Work nodes the run was on. */
    workNodes: number;
    /** Times a block that writes ran to its end (RunEffects, all kinds together). */
    writes: number;
    source: 'organ' | 'api' | 'other';
    /** A run on one work node (a COV trigger). */
    single?: boolean;
    /** Triggers skipped since the run before — a run of the analysis was still in progress. */
    skips?: number;
}

export interface AnalysisRunStats {
    version: 1;
    /** When counting started: the start of the first run counted. */
    since: number;
    /** Runs counted since then, by status; `runs` leaves the skipped ones out. */
    totals: { runs: number; success: number; partial: number; error: number; skipped: number };
    /** The newest run that happened (a skipped one did not). */
    lastRun?: RunSample;
    /** The newest run where every block ran. */
    lastSuccessAt?: number;
    /** The newest run in error or partial, and its first failure in words. */
    lastFailure?: { at: number; status: 'error' | 'partial'; error?: string };
    lastSkippedAt?: number;
    /** The newest run that wrote something. */
    lastWriteAt?: number;
    streaks: {
        /** Runs in error in a row, up to the newest. */
        failed: number;
        /** Runs in a row, up to the newest, that wrote nothing (runs in error apart). */
        empty: number;
        /** Runs in a row that wrote, just before those. */
        writingBefore: number;
    };
    /** Triggers skipped since the newest run. */
    pendingSkips: number;
    /** The last runs, oldest first — at most RUN_STATS_RECENT. */
    recent: RunSample[];
}

const STREAK_CAP = 1_000_000;

export function emptyRunStats(since: number): AnalysisRunStats {
    return {
        version: 1,
        since,
        totals: { runs: 0, success: 0, partial: 0, error: 0, skipped: 0 },
        streaks: { failed: 0, empty: 0, writingBefore: 0 },
        pendingSkips: 0,
        recent: [],
    };
}

/**
 * The statistics with one more run: the report's summary is all it reads. A skipped run only
 * counts as such — it is no run. Returns a new record.
 */
export function addRunToStats(
    previous: AnalysisRunStats | undefined,
    report: ExecutionReportSummary
): AnalysisRunStats {
    const base = previous ?? emptyRunStats(report.startedAt);
    const stats: AnalysisRunStats = {
        ...base,
        totals: { ...base.totals },
        streaks: { ...base.streaks },
        recent: [...base.recent],
    };

    if (report.status === 'skipped') {
        stats.totals.skipped++;
        stats.lastSkippedAt = report.finishedAt;
        stats.pendingSkips++;
        return stats;
    }

    const writes = countRunEffects(report.effects);
    const sample: RunSample = {
        at: report.finishedAt,
        durationMs: report.durationMs,
        status: report.status,
        workNodes: report.counts.workNodes,
        writes,
        source: report.source?.kind ?? 'other',
        ...(report.workNode ? { single: true } : {}),
        ...(stats.pendingSkips > 0 ? { skips: stats.pendingSkips } : {}),
    };
    stats.pendingSkips = 0;
    stats.totals.runs++;
    stats.totals[sample.status]++;
    stats.lastRun = sample;

    if (sample.status === 'success') {
        stats.lastSuccessAt = sample.at;
    } else {
        const error = report.error ?? report.firstFailure;
        stats.lastFailure = {
            at: sample.at,
            status: sample.status,
            ...(error ? { error: error.length > RUN_STATS_ERROR_CHARS ? `${error.slice(0, RUN_STATS_ERROR_CHARS)}…` : error } : {}),
        };
    }
    stats.streaks.failed = sample.status === 'error' ? Math.min(stats.streaks.failed + 1, STREAK_CAP) : 0;

    if (writes > 0) {
        stats.lastWriteAt = sample.at;
        // The first run that writes again closes the streak of empty runs, and the count before it.
        if (stats.streaks.empty > 0) stats.streaks = { ...stats.streaks, empty: 0, writingBefore: 0 };
        stats.streaks.writingBefore = Math.min(stats.streaks.writingBefore + 1, STREAK_CAP);
    } else if (sample.status !== 'error') {
        // A run in error wrote nothing because it failed: that is the failure's story, not this one's.
        stats.streaks.empty = Math.min(stats.streaks.empty + 1, STREAK_CAP);
    }

    stats.recent.push(sample);
    if (stats.recent.length > RUN_STATS_RECENT) stats.recent = stats.recent.slice(-RUN_STATS_RECENT);
    return stats;
}

// ─────────────────────────────────────────────────────
//  STORAGE FORM
// ─────────────────────────────────────────────────────

const STATUS_CODES: Record<RunSample['status'], number> = { success: 0, partial: 1, error: 2 };
const STATUS_BY_CODE: RunSample['status'][] = ['success', 'partial', 'error'];
const SOURCE_CODES: Record<RunSample['source'], number> = { organ: 0, api: 1, other: 2 };
const SOURCE_BY_CODE: RunSample['source'][] = ['organ', 'api', 'other'];

type StoredSample = [at: number, durationMs: number, status: number, workNodes: number, writes: number, source: number, single: number, skips: number];

const storeSample = (sample: RunSample): StoredSample => [
    sample.at,
    sample.durationMs,
    STATUS_CODES[sample.status],
    sample.workNodes,
    sample.writes,
    SOURCE_CODES[sample.source] ?? 2,
    sample.single ? 1 : 0,
    sample.skips ?? 0,
];

function readSample(stored: unknown): RunSample | undefined {
    if (!Array.isArray(stored) || stored.length < 5) return undefined;
    const [at, durationMs, status, workNodes, writes, source, single, skips] = stored.map(Number);
    if (!Number.isFinite(at) || !STATUS_BY_CODE[status]) return undefined;
    return {
        at,
        durationMs: Number.isFinite(durationMs) ? durationMs : 0,
        status: STATUS_BY_CODE[status],
        workNodes: Number.isFinite(workNodes) ? workNodes : 0,
        writes: Number.isFinite(writes) ? writes : 0,
        source: SOURCE_BY_CODE[source] ?? 'other',
        ...(single ? { single: true } : {}),
        ...(skips > 0 ? { skips } : {}),
    };
}

/** The statistics as the text kept in the graph: the runs as short arrays. */
export function encodeRunStats(stats: AnalysisRunStats): string {
    const { recent, lastRun, ...rest } = stats;
    return JSON.stringify({
        ...rest,
        ...(lastRun ? { lastRun: storeSample(lastRun) } : {}),
        recent: recent.map(storeSample),
    });
}

/** The statistics from the text kept in the graph; undefined when there is none, or it cannot be read. */
export function decodeRunStats(text: unknown): AnalysisRunStats | undefined {
    if (typeof text !== 'string' || !text) return undefined;
    let raw: any;
    try {
        raw = JSON.parse(text);
    } catch {
        return undefined;
    }
    if (!raw || typeof raw !== 'object' || raw.version !== 1 || typeof raw.since !== 'number') return undefined;
    const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
    const optional = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    const lastRun = readSample(raw.lastRun);
    const lastFailure = raw.lastFailure && typeof raw.lastFailure === 'object' && typeof raw.lastFailure.at === 'number'
        ? {
            at: raw.lastFailure.at as number,
            status: (raw.lastFailure.status === 'partial' ? 'partial' : 'error') as 'error' | 'partial',
            ...(typeof raw.lastFailure.error === 'string' ? { error: raw.lastFailure.error as string } : {}),
        }
        : undefined;
    return {
        version: 1,
        since: raw.since,
        totals: {
            runs: number(raw.totals?.runs),
            success: number(raw.totals?.success),
            partial: number(raw.totals?.partial),
            error: number(raw.totals?.error),
            skipped: number(raw.totals?.skipped),
        },
        ...(lastRun ? { lastRun } : {}),
        ...(optional(raw.lastSuccessAt) !== undefined ? { lastSuccessAt: raw.lastSuccessAt } : {}),
        ...(lastFailure ? { lastFailure } : {}),
        ...(optional(raw.lastSkippedAt) !== undefined ? { lastSkippedAt: raw.lastSkippedAt } : {}),
        ...(optional(raw.lastWriteAt) !== undefined ? { lastWriteAt: raw.lastWriteAt } : {}),
        streaks: {
            failed: number(raw.streaks?.failed),
            empty: number(raw.streaks?.empty),
            writingBefore: number(raw.streaks?.writingBefore),
        },
        pendingSkips: number(raw.pendingSkips),
        recent: (Array.isArray(raw.recent) ? raw.recent : []).map(readSample).filter((sample: RunSample | undefined): sample is RunSample => !!sample),
    };
}

// ─────────────────────────────────────────────────────
//  DURATIONS
// ─────────────────────────────────────────────────────

export interface RunDurations {
    /** Runs the figures are over (the recent ones). */
    count: number;
    lastMs: number;
    averageMs: number;
    /** 95 % of the runs took at most this. */
    p95Ms: number;
    maxMs: number;
}

/** How long the recent runs took; undefined when there is none. */
export function runDurations(stats: AnalysisRunStats | undefined): RunDurations | undefined {
    const durations = (stats?.recent ?? []).map((sample) => sample.durationMs);
    if (durations.length === 0) return undefined;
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
