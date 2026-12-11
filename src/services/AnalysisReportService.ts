/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from 'crypto';
import {
    SpinalNode,
    SpinalNodePointer,
    SPINAL_RELATION_PTR_LST_TYPE,
} from 'spinal-env-viewer-graph-service';
import { Lst, Model, Str } from 'spinal-core-connectorjs_type';
import { ExecutionMetadata } from '../algorithms/definitions/core';
import { IReportSettings } from '../interfaces/IAnalysisConfigJSON';
import {
    ExecutionReport,
    ExecutionReportListing,
    ExecutionReportSource,
    ExecutionReportStatus,
    ExecutionReportSummary,
    ExecutionReportTrim,
} from '../interfaces/IExecutionReport';
import {
    ANALYSIS_NODE_TO_REPORTS_RELATION,
    REPORTS_NODE_NAME,
    REPORTS_NODE_TYPE,
} from '../constants/analysisReports';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import type { AnalysisExecutionResult } from './AnalysisExecutionService';
import type { SubWorkflowRun, SubWorkflowTrace } from './WorkflowExecutionService';
import { compactValue as compact, serializeExecutionResult } from './serialization';
import { withKeyLock } from './concurrency';
import { VERSION } from '../version';
import { AnalysisRunStats, addRunToStats, decodeRunStats, encodeRunStats } from './runStats';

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
export const REPORT_LIMITS = {
    /** A report's size, in JSON characters, beyond which parts of it are left out. */
    maxChars: 100_000,
    /** Work nodes kept in a report: those with a failure first. */
    maxWorkNodes: 50,
    /** Elements kept of an array in an output. */
    maxArrayItems: 50,
    /** Characters kept of a text in an output, or of an error. */
    maxStringChars: 1_000,
    /** Depth of nested objects kept in an output. */
    maxDepth: 8,
    /** Failures kept per work node, when the report is still too big without its outputs. */
    maxFailuresPerWorkNode: 20,
};

/** Runs of a FOREACH / FILTER kept in a detailed report of the organ (IReportSettings.detailed). */
export const DETAILED_REPORT_MAX_RUNS = 20;

/** What a report is built from: a run, its result or the error that stopped it. */
export interface ExecutionReportInput {
    source: ExecutionReportSource;
    startedAt: number;
    finishedAt?: number;
    /** The run's metadata: its referenceTime and trigger. */
    execution?: Pick<Partial<ExecutionMetadata>, 'referenceTime' | 'trigger'>;
    /** A run on one work node (a COV trigger). */
    workNode?: SpinalNode<any> | string;
    result?: AnalysisExecutionResult;
    error?: unknown;
    /** The run did not happen: why (e.g. RUN_IN_PROGRESS_REASON). Its status is `skipped`. */
    skipped?: string;
}

const shorten = (text: string, max = REPORT_LIMITS.maxStringChars) =>
    text.length > max ? `${text.slice(0, max)}…` : text;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const lockKey = (analysisNode: SpinalNode<any>) => `analysis-reports:${analysisNode.getId().get()}`;

/** The run statistics of an analysis, and whether a run of it is in progress. */
export interface AnalysisRunState {
    /** Undefined when no run was counted yet. */
    stats?: AnalysisRunStats;
    /**
     * When the run in progress started (epoch ms), as the process running it wrote it; absent
     * when none is. A process that died in the middle of a run leaves it set.
     */
    runningSince?: number;
}

export default class AnalysisReportService {
    constructor(private readonly nodeManager: AnalyticNodeManagerService) {}

    // ─────────────────────────────────────────────────────
    //  WRITE
    // ─────────────────────────────────────────────────────

    /**
     * Builds the report of a run and keeps it, per the analysis's settings. Never throws: a
     * report that cannot be saved must not fail the run — it is logged. Returns the report when
     * it was kept.
     */
    public async record(
        analysisNode: SpinalNode<any>,
        input: ExecutionReportInput,
        settings?: Required<IReportSettings>
    ): Promise<ExecutionReport | undefined> {
        try {
            const keep = settings ?? (await this.nodeManager.getReportSettings(analysisNode));
            // With no report kept, only the summary is needed — for the statistics.
            const report = this.buildReport(analysisNode, input, keep.keep + keep.keepFailed > 0);
            return await withKeyLock(lockKey(analysisNode), async () => {
                const element = await this.getReportsElement(analysisNode, true);
                // The statistics count every run, whatever the reports kept.
                writeStats(element, addRunToStats(readStats(element), summaryOf(report)));
                return this.keepReport(element, report, keep);
            });
        } catch (error) {
            console.warn(
                `[AnalysisReport] The report of "${analysisNode.getName?.().get?.()}" could not be saved: ${messageOf(error)}`
            );
            return undefined;
        }
    }

    /** The report of a run: its summary, and (unless `withResult` is false) its result made small enough to keep. */
    public buildReport(analysisNode: SpinalNode<any>, input: ExecutionReportInput, withResult = true): ExecutionReport {
        const finishedAt = input.finishedAt ?? Date.now();
        const result = input.result;
        const failures = (result?.results ?? []).flatMap((r) => r.blockFailures ?? []);
        const counts = {
            workNodes: result?.results.length ?? 0,
            failedWorkNodes: (result?.results ?? []).filter((r) => !r.success).length,
            blockErrors: failures.filter((f) => f.reason === 'error').length,
            skippedBlocks: failures.filter((f) => f.reason === 'skipped').length,
        };
        const error = input.skipped !== undefined
            ? `skipped: ${input.skipped}`
            : input.error !== undefined ? shorten(messageOf(input.error), 2_000) : undefined;
        const workNode = typeof input.workNode === 'string' ? input.workNode : input.workNode?.getName?.().get?.();
        const trigger = result?.trigger ?? input.execution?.trigger;

        const report: ExecutionReport = {
            id: `${finishedAt.toString(36)}${randomBytes(4).toString('hex')}`,
            analysisId: analysisNode.getId().get(),
            analysisName: analysisNode.getName().get(),
            startedAt: input.startedAt,
            finishedAt,
            durationMs: Math.max(0, finishedAt - input.startedAt),
            referenceTime: result?.referenceTime ?? input.execution?.referenceTime ?? input.startedAt,
            source: input.source,
            ...(trigger && (trigger.id || trigger.type) ? { trigger: { id: trigger.id, type: trigger.type } } : {}),
            ...(workNode ? { workNode } : {}),
            revision: this.nodeManager.getLastUpdate(analysisNode),
            moduleVersion: VERSION,
            status: input.skipped !== undefined ? 'skipped' : statusOf(counts, error),
            counts,
            ...(error !== undefined ? { error } : {}),
        };
        const firstFailure = error === undefined && result ? firstFailureOf(result) : undefined;
        if (firstFailure) report.firstFailure = firstFailure;
        if (result?.effects && input.skipped === undefined) report.effects = { ...result.effects };
        if (result && withResult) this.attachResult(report, result);
        return report;
    }

    /**
     * Keeps a report: in the slot of a report that is no longer kept, or a new slot. Kept are
     * the last `keep` reports and the last `keepFailed` in error or partial; a report outside both is
     * not saved (returns false).
     */
    public async saveReport(
        analysisNode: SpinalNode<any>,
        report: ExecutionReport,
        settings?: Required<IReportSettings>
    ): Promise<boolean> {
        const keep = settings ?? (await this.nodeManager.getReportSettings(analysisNode));
        if (keep.keep + keep.keepFailed === 0) return false;

        return withKeyLock(lockKey(analysisNode), async () => {
            const element = await this.getReportsElement(analysisNode, true);
            return (await this.keepReport(element, report, keep)) !== undefined;
        });
    }

    /**
     * Keeps a report in the element's slots, per the settings: returns the report as kept, or
     * undefined when it is not. A skipped run that follows another one skipped for the same
     * reason is added to that one's report (skippedCount) instead of taking a slot of its own.
     */
    private async keepReport(
        element: any,
        report: ExecutionReport,
        keep: Required<IReportSettings>
    ): Promise<ExecutionReport | undefined> {
        if (keep.keep + keep.keepFailed === 0) return undefined;
        const slots = slotsOf(element);

        if (report.status === 'skipped') {
            const newest = slots
                .filter((slot): slot is { model: any; summary: ExecutionReportSummary } => !!slot.summary)
                .sort((a, b) => newestFirst(a.summary, b.summary))[0];
            if (
                newest?.summary.status === 'skipped' &&
                newest.summary.error === report.error &&
                newest.summary.workNode === report.workNode
            ) {
                const merged: ExecutionReport = {
                    ...newest.summary,
                    finishedAt: report.finishedAt,
                    referenceTime: report.referenceTime,
                    source: report.source,
                    ...(report.trigger ? { trigger: report.trigger } : {}),
                    revision: report.revision,
                    moduleVersion: report.moduleVersion,
                    skippedCount: (newest.summary.skippedCount ?? 1) + 1,
                };
                const json = JSON.stringify(merged);
                await writeSlot(newest.model, json, json);
                return merged;
            }
        }

        const kept = keptIds([...slots.map((slot) => slot.summary).filter(isSummary), summaryOf(report)], keep);
        if (!kept.has(report.id)) return undefined;

        // Free: the empty slots, and those of the reports no longer kept.
        const free = slots.filter((slot) => !slot.summary || !kept.has(slot.summary.id));
        const target = free.shift();
        const summaryJson = JSON.stringify(summaryOf(report));
        const reportJson = JSON.stringify(report);
        if (target) {
            await writeSlot(target.model, summaryJson, reportJson);
        } else {
            const slot = new Model();
            (slot as any).add_attr({
                summary: new Str(summaryJson),
                report: new SpinalNodePointer(new Str(reportJson)),
            });
            element.slots.push(slot);
        }
        for (const other of free) {
            if (other.summary) await writeSlot(other.model, '', '');
        }
        return report;
    }

    // ─────────────────────────────────────────────────────
    //  RUN STATISTICS (runStats) AND RUN IN PROGRESS
    // ─────────────────────────────────────────────────────

    /** The analysis's run statistics, and since when a run of it is in progress. Creates nothing. */
    public async getRunState(analysisNode: SpinalNode<any>): Promise<AnalysisRunState> {
        const element = await this.getReportsElement(analysisNode, false);
        if (!element) return {};
        const stats = readStats(element);
        const running = Number(element.running?.get?.());
        return {
            ...(stats ? { stats } : {}),
            ...(Number.isFinite(running) && running > 0 ? { runningSince: running } : {}),
        };
    }

    /** Forgets the analysis's run statistics: counting starts again at its next run. Returns whether there were any. */
    public async resetRunStats(analysisNode: SpinalNode<any>): Promise<boolean> {
        return withKeyLock(lockKey(analysisNode), async () => {
            const element = await this.getReportsElement(analysisNode, false);
            if (!element || !readStats(element)) return false;
            element.stats.set('');
            return true;
        });
    }

    /**
     * Notes that a run of the analysis starts (`since`, epoch ms) or that none is in progress any
     * more (0), for the run health to tell a run in progress — or one that never ended. Never
     * throws: like a report, it must not fail the run.
     */
    public async markRunning(analysisNode: SpinalNode<any>, since: number): Promise<void> {
        try {
            await withKeyLock(lockKey(analysisNode), async () => {
                const element = await this.getReportsElement(analysisNode, since > 0);
                if (!element) return;
                if (element.running) element.running.set(since);
                else element.add_attr('running', since);
            });
        } catch (error) {
            console.warn(
                `[AnalysisReport] The run in progress of "${analysisNode.getName?.().get?.()}" could not be noted: ${messageOf(error)}`
            );
        }
    }

    /** Empties the analysis's reports (the slots stay, to be reused). Returns how many there were. */
    public async clearReports(analysisNode: SpinalNode<any>): Promise<number> {
        return withKeyLock(lockKey(analysisNode), async () => {
            const element = await this.getReportsElement(analysisNode, false);
            if (!element) return 0;
            let cleared = 0;
            for (const slot of slotsOf(element)) {
                if (!slot.summary) continue;
                await writeSlot(slot.model, '', '');
                cleared++;
            }
            return cleared;
        });
    }

    // ─────────────────────────────────────────────────────
    //  READ
    // ─────────────────────────────────────────────────────

    /** The reports the analysis keeps, newest first — their summaries; no report is loaded. */
    public async listReports(analysisNode: SpinalNode<any>): Promise<ExecutionReportListing> {
        const revision = this.nodeManager.getLastUpdate(analysisNode);
        const element = await this.getReportsElement(analysisNode, false);
        const summaries = element ? slotsOf(element).map((slot) => slot.summary).filter(isSummary) : [];
        summaries.sort(newestFirst);
        return {
            analysisId: analysisNode.getId().get(),
            revision,
            settings: await this.nodeManager.getReportSettings(analysisNode),
            reports: summaries.map((summary) => ({ ...summary, outdated: summary.revision !== revision })),
        };
    }

    /** The newest report's summary, or undefined when the analysis has none. */
    public async getLatestSummary(
        analysisNode: SpinalNode<any>
    ): Promise<(ExecutionReportSummary & { outdated: boolean }) | undefined> {
        const element = await this.getReportsElement(analysisNode, false);
        if (!element) return undefined;
        const latest = slotsOf(element).map((slot) => slot.summary).filter(isSummary).sort(newestFirst)[0];
        if (!latest) return undefined;
        return { ...latest, outdated: latest.revision !== this.nodeManager.getLastUpdate(analysisNode) };
    }

    /** A report in full, or undefined when the analysis does not keep it (any more). */
    public async getReport(
        analysisNode: SpinalNode<any>,
        reportId: string
    ): Promise<(ExecutionReport & { outdated: boolean }) | undefined> {
        const element = await this.getReportsElement(analysisNode, false);
        if (!element) return undefined;
        const slot = slotsOf(element).find((candidate) => candidate.summary?.id === reportId);
        if (!slot) return undefined;
        const stored = await slot.model.report.load();
        const text = stored?.get?.();
        if (typeof text !== 'string' || !text) return undefined;
        const report = JSON.parse(text) as ExecutionReport;
        return { ...report, outdated: report.revision !== this.nodeManager.getLastUpdate(analysisNode) };
    }

    // ─────────────────────────────────────────────────────
    //  INTERNALS
    // ─────────────────────────────────────────────────────

    /** The model holding the analysis's report slots — made with its node when `create`. */
    private async getReportsElement(analysisNode: SpinalNode<any>, create: boolean): Promise<any | undefined> {
        const relations: string[] = analysisNode.getRelationNames();
        let reportsNode: SpinalNode<any> | undefined = relations.includes(ANALYSIS_NODE_TO_REPORTS_RELATION)
            ? (await analysisNode.getChildren(ANALYSIS_NODE_TO_REPORTS_RELATION))[0]
            : undefined;
        if (!reportsNode) {
            if (!create) return undefined;
            const element = new Model();
            (element as any).add_attr({ version: 1, slots: new Lst() });
            reportsNode = new SpinalNode(REPORTS_NODE_NAME, REPORTS_NODE_TYPE, element);
            await analysisNode.addChild(reportsNode, ANALYSIS_NODE_TO_REPORTS_RELATION, SPINAL_RELATION_PTR_LST_TYPE);
            return element;
        }
        const element: any = await reportsNode.getElement(true);
        if (!element) return undefined;
        if (!element.slots) element.add_attr('slots', new Lst());
        return element;
    }

    /**
     * Puts the result in the report, made small enough to keep: the failing work nodes first,
     * values shortened, then — while still too big — the traces, the outputs, the extra failures,
     * and at last the whole result left out.
     */
    private attachResult(report: ExecutionReport, result: AnalysisExecutionResult): void {
        const serialized: any = serializeExecutionResult(result);
        const all: any[] = serialized.results ?? [];
        const trimmed = new Set<ExecutionReportTrim>();

        const failing = all.filter((r) => !r.success || (r.blockFailures?.length ?? 0) > 0);
        const chosen = new Set<any>();
        for (const r of [...failing, ...all]) {
            if (chosen.size >= REPORT_LIMITS.maxWorkNodes) break;
            chosen.add(r);
        }
        if (chosen.size < all.length) {
            trimmed.add('workNodes');
            report.omittedWorkNodes = all.length - chosen.size;
        }

        const flags = { values: false };
        const results = all.filter((r) => chosen.has(r)).map((r) => compactWorkNode(r, flags));
        if (flags.values) trimmed.add('values');
        report.result = { ...serialized, results };

        const fits = () => JSON.stringify(report).length <= REPORT_LIMITS.maxChars;
        const drop = (r: any, keys: string[]) => {
            const present = keys.filter((key) => r[key] !== undefined);
            for (const key of present) delete r[key];
            return present.length > 0;
        };
        // Each step returns whether it left anything out of that work node.
        const shrink: Array<[ExecutionReportTrim, (r: any) => boolean]> = [
            ['traces', (r) => drop(r, ['subWorkflows', 'blockNotes'])],
            ['outputs', (r) => r.success && !r.blockFailures?.length && drop(r, ['inputRegisters', 'executionOutputs'])],
            ['outputs', (r) => drop(r, ['inputRegisters', 'executionOutputs'])],
            ['failures', (r) => {
                if (!(r.blockFailures?.length > REPORT_LIMITS.maxFailuresPerWorkNode)) return false;
                r.omittedFailures = r.blockFailures.length - REPORT_LIMITS.maxFailuresPerWorkNode;
                r.blockFailures = r.blockFailures.slice(0, REPORT_LIMITS.maxFailuresPerWorkNode);
                return true;
            }],
        ];
        for (const [trim, apply] of shrink) {
            if (fits()) break;
            if (results.map(apply).some(Boolean)) trimmed.add(trim);
        }
        if (!fits()) {
            delete report.result;
            trimmed.add('result');
        }
        if (trimmed.size) report.trimmed = [...trimmed];
    }
}

// ─────────────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────────────

/** The statistics kept in a reports element, if any. */
function readStats(element: any): AnalysisRunStats | undefined {
    return decodeRunStats(element?.stats?.get?.());
}

function writeStats(element: any, stats: AnalysisRunStats): void {
    const text = encodeRunStats(stats);
    if (element.stats) element.stats.set(text);
    else element.add_attr('stats', new Str(text));
}

/** The first failure of a run that ran its work nodes, in words: the work node, the block, the message. */
function firstFailureOf(result: AnalysisExecutionResult): string | undefined {
    const failed = result.results.find((r) => !r.success);
    if (failed) return shorten(`${failed.workNodeName}: ${failed.error ?? 'failed'}`, 500);
    for (const r of result.results) {
        const failure = (r.blockFailures ?? []).find((f) => f.reason === 'error');
        if (failure) return shorten(`${r.workNodeName}: ${failure.error ?? `${failure.blockName} [${failure.algorithmName}] failed`}`, 500);
    }
    return undefined;
}

function statusOf(counts: ExecutionReportSummary['counts'], error?: string): ExecutionReportStatus {
    if (error !== undefined || counts.failedWorkNodes > 0) return 'error';
    if (counts.blockErrors + counts.skippedBlocks > 0) return 'partial';
    return 'success';
}

/** A report's summary: the report without its result. */
function summaryOf(report: ExecutionReport): ExecutionReportSummary {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { result, omittedWorkNodes, ...summary } = report;
    return summary;
}

function isSummary(value: ExecutionReportSummary | undefined): value is ExecutionReportSummary {
    return !!value;
}

/**
 * Newest first. At the same millisecond a run that happened is newer than a skipped one: a trigger
 * is only skipped while a run is in progress, so that run ended after it.
 */
const newestFirst = (a: ExecutionReportSummary, b: ExecutionReportSummary) =>
    b.finishedAt - a.finishedAt ||
    Number(a.status === 'skipped') - Number(b.status === 'skipped') ||
    b.startedAt - a.startedAt;

/** A run in error or partial: what `keepFailed` keeps. A skipped run did not fail — nor did it run. */
const isFailed = (summary: ExecutionReportSummary): boolean => summary.status === 'error' || summary.status === 'partial';

/** The ids kept among these reports: the newest `keep`, and the newest `keepFailed` in error or partial. */
function keptIds(summaries: ExecutionReportSummary[], settings: Required<IReportSettings>): Set<string> {
    const sorted = [...summaries].sort(newestFirst);
    const ids = new Set(sorted.slice(0, settings.keep).map((summary) => summary.id));
    for (const summary of sorted.filter(isFailed).slice(0, settings.keepFailed)) {
        ids.add(summary.id);
    }
    return ids;
}

/** The slots of a reports element, each with its summary when it holds a report. */
function slotsOf(element: any): Array<{ model: any; summary?: ExecutionReportSummary }> {
    const slots: Array<{ model: any; summary?: ExecutionReportSummary }> = [];
    const list = element?.slots;
    for (let index = 0; index < (list?.length ?? 0); index++) {
        const model = list[index];
        let summary: ExecutionReportSummary | undefined;
        const text = model?.summary?.get?.();
        if (typeof text === 'string' && text) {
            try {
                summary = JSON.parse(text);
            } catch {
                summary = undefined;
            }
        }
        slots.push({ model, summary });
    }
    return slots;
}

/** Overwrites a slot: its report (loaded first), then its summary. */
async function writeSlot(slot: any, summaryJson: string, reportJson: string): Promise<void> {
    let stored: any;
    try {
        stored = await slot.report?.load();
    } catch {
        stored = undefined;
    }
    if (stored && typeof stored.set === 'function') {
        stored.set(reportJson);
    } else {
        slot.mod_attr('report', new SpinalNodePointer(new Str(reportJson)));
    }
    slot.summary.set(summaryJson);
}

/** A work node's result, its values shortened (outputs, registers, the elements and outputs of its traces). */
function compactWorkNode(result: any, flags: { values: boolean }): any {
    const compacted: any = { ...result };
    if (typeof result.error === 'string') compacted.error = shorten(result.error);
    if (result.inputRegisters) compacted.inputRegisters = compactRecord(result.inputRegisters, flags);
    if (result.executionOutputs) compacted.executionOutputs = compactRecord(result.executionOutputs, flags);
    if (result.blockFailures) {
        compacted.blockFailures = result.blockFailures.map((failure: any) => (
            typeof failure.error === 'string' ? { ...failure, error: shorten(failure.error) } : failure
        ));
    }
    if (result.subWorkflows) compacted.subWorkflows = result.subWorkflows.map((trace: any) => compactTrace(trace, flags));
    return compacted;
}

function compactTrace(trace: SubWorkflowTrace, flags: { values: boolean }): SubWorkflowTrace {
    return {
        ...trace,
        runs: trace.runs.map((run: SubWorkflowRun) => ({
            ...run,
            ...(run.item !== undefined ? { item: compactValue(run.item, 0, flags) } : {}),
            outputs: compactRecord(run.outputs, flags),
            ...(run.subWorkflows ? { subWorkflows: run.subWorkflows.map((inner) => compactTrace(inner, flags)) } : {}),
        })),
    };
}

/** A value made small for a report (REPORT_LIMITS); see compactValue in serialization. */
function compactValue(value: unknown, depth: number, flags: { values: boolean }): unknown {
    return compact(value, REPORT_LIMITS, depth, flags);
}

function compactRecord(record: Record<string, unknown>, flags: { values: boolean }): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record ?? {})) out[key] = compactValue(value, 0, flags);
    return out;
}
