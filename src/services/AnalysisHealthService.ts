/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalGraph, SpinalGraphService, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisReportService from './AnalysisReportService';
import AnalysisTriggerService from './AnalysisTriggerService';
import { IOrganStatus, listOrganStatuses, organsRunning } from './AnalysisAssignmentService';
import { runWithConcurrency } from './concurrency';
import {
    HealthDiagnosis,
    HealthProblem,
    HealthSeverity,
    HealthTrigger,
    diagnoseRunHealth,
    scheduleOf,
} from './runHealth';
import type { AnalysisRunStats } from './runStats';
import type { ExecutionReportSummary } from '../interfaces/IExecutionReport';
import { VERSION } from '../version';

/**
 * The run health of the analyses: for each, whether it runs as it should — its last run, its last
 * success and failure, how long its runs take, whether a run was due and did not happen, whether
 * it still produces anything (see runHealth for what is told, and when).
 *
 * Read only, and cheap: per analysis its status, its triggers, and the small model that keeps
 * its reports' summaries and its run statistics (AnalysisReportService) — no report, no workflow
 * is loaded. The organs' records (AnalysisAssignmentService) tell which organs run it and whether
 * they give signs of life.
 */

/** The health of one analysis. */
export interface IAnalysisHealth extends HealthDiagnosis {
    /** The analysis node's server id (what the API loads it by), and its node id. */
    analysisId?: number;
    nodeId: string;
    analysisName: string;
    contextId?: number;
    contextName: string;
    active: boolean;
    triggers: HealthTrigger[];
    /** The analysis's revision (its lastUpdate), and when its status last changed (0: never stamped). */
    revision: number;
    statusChangedAt: number;
    /** When the run in progress started, as the process running it noted it. */
    runningSince?: number;
    /** The organs that run it, per their records — absent when the organs could not be read. */
    organs?: string[];
    /** Its run statistics, absent before its first counted run. */
    stats?: AnalysisRunStats;
    /** Its newest report's summary (to open it), when it keeps one. */
    lastReport?: ExecutionReportSummary & { outdated: boolean };
}

export interface IHealthReport {
    moduleVersion: string;
    checkedAt: string;
    /** The time the health was worked out at (epoch ms): the "now" of every delay it gives. */
    now: number;
    /** The organs, as their records tell; null when they could not be read. */
    organs: IOrganStatus[] | null;
    counts: Record<HealthSeverity | 'ok' | 'inactive', number>;
    /** The most serious first. */
    analytics: IAnalysisHealth[];
}

export interface HealthCheckOptions {
    /** The time to work the health out at (default now). */
    now?: number;
    /**
     * The organs' statuses, when the caller already has them; null to work without. Read from the
     * hub when absent (nothing is known of them when that fails).
     */
    organs?: IOrganStatus[] | null;
}

const SEVERITY_ORDER: Array<IAnalysisHealth['severity']> = ['error', 'warning', 'info', 'ok', 'inactive'];

/** Analyses whose health is read at once. */
const HEALTH_CONCURRENCY = 10;

export default class AnalysisHealthService {
    constructor(
        private readonly nodeManager: AnalyticNodeManagerService,
        private readonly reports: AnalysisReportService,
        private readonly triggers: AnalysisTriggerService
    ) {}

    /** The health of one analysis. Never throws: what cannot be read is told as a problem. */
    public async checkAnalysis(
        analysisNode: SpinalNode<any>,
        options: HealthCheckOptions & { contextNode?: SpinalNode<any> } = {}
    ): Promise<IAnalysisHealth> {
        const now = options.now ?? Date.now();
        const organs = options.organs !== undefined ? options.organs : await this.readOrgans(now);
        SpinalGraphService._addNode(analysisNode);
        const serverId = (analysisNode as any)._server_id as number | undefined;
        const identity = {
            ...(serverId !== undefined ? { analysisId: serverId } : {}),
            nodeId: analysisNode.getId().get() as string,
            analysisName: analysisNode.getName().get() as string,
            ...(options.contextNode?._server_id !== undefined ? { contextId: (options.contextNode as any)._server_id as number } : {}),
            contextName: (options.contextNode?.getName().get() as string | undefined) ?? '',
            revision: this.nodeManager.getLastUpdate(analysisNode),
            statusChangedAt: this.nodeManager.getStatusChangedAt(analysisNode),
        };

        const unreadable: string[] = [];
        const read = async <T>(what: string, load: () => Promise<T>, fallback: T): Promise<T> => {
            try {
                return await load();
            } catch (error) {
                unreadable.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
                return fallback;
            }
        };

        const active = await read('status', () => this.nodeManager.isAnalysisActive(analysisNode), false);
        const resolved = await read('triggers', () => this.triggers.getTriggerConfig(analysisNode), []);
        const triggers: HealthTrigger[] = resolved.map((trigger) => ({
            ...(trigger.id !== undefined ? { id: trigger.id } : {}),
            type: String(trigger.type),
            ...(trigger.intervalTimeMs !== undefined ? { intervalTimeMs: trigger.intervalTimeMs } : {}),
            ...(trigger.cronExpression !== undefined ? { cronExpression: trigger.cronExpression } : {}),
            ...(trigger.blockRef !== undefined ? { blockRef: trigger.blockRef } : {}),
        }));
        const state = await read('run statistics', () => this.reports.getRunState(analysisNode), {});
        const lastReport = await read('reports', () => this.reports.getLatestSummary(analysisNode), undefined);

        const running = organs && serverId !== undefined ? organsRunning(organs, String(serverId)) : undefined;
        const diagnosis = diagnoseRunHealth({
            now,
            active,
            triggers,
            stats: state.stats,
            runningSince: state.runningSince,
            since: Math.max(identity.revision, identity.statusChangedAt),
            latestReportAt: lastReport?.finishedAt,
            ...(organs && running
                ? {
                    organs: {
                        known: organs.length,
                        running: running.map((organ) => ({ name: organ.name, alive: organ.alive, lastSeenAt: organ.heartbeat?.at })),
                    },
                }
                : {}),
        });

        const health: IAnalysisHealth = {
            ...identity,
            active,
            triggers,
            ...diagnosis,
            ...(state.runningSince ? { runningSince: state.runningSince } : {}),
            ...(running ? { organs: running.map((organ) => organ.name) } : {}),
            ...(state.stats ? { stats: state.stats } : {}),
            ...(lastReport ? { lastReport } : {}),
        };
        if (unreadable.length > 0) {
            const problem: HealthProblem = {
                code: 'unreadable',
                severity: 'error',
                message: `part of the analysis could not be read — ${unreadable.join(' ; ')}`,
            };
            health.problems = [problem, ...health.problems];
            health.state = 'unreadable';
            health.severity = 'error';
            if (!health.schedule) health.schedule = scheduleOf(triggers, now);
        }
        return health;
    }

    /**
     * The health of every analysis of the graph's analysis contexts (or of the contexts given):
     * the most serious first, counted by severity.
     */
    public async checkAnalyses(
        graph: SpinalGraph<any> | undefined,
        options: HealthCheckOptions & { contexts?: SpinalNode<any>[] } = {}
    ): Promise<IHealthReport> {
        const now = options.now ?? Date.now();
        const organs = options.organs !== undefined ? options.organs : await this.readOrgans(now);
        const contexts = options.contexts ?? (graph ? await this.nodeManager.getContexts(graph) : []);
        const analytics: IAnalysisHealth[] = [];
        for (const contextNode of contexts) {
            const analysisNodes = await this.nodeManager.getAnalysisNodesByContextNode(contextNode as any);
            const checked = await runWithConcurrency(
                analysisNodes,
                { mode: 'BOUNDED', limit: HEALTH_CONCURRENCY },
                (analysisNode) => this.checkAnalysis(analysisNode, { now, organs, contextNode })
            );
            analytics.push(...checked);
        }
        return buildHealthReport(analytics, organs, now);
    }

    /** The organs' statuses, or null when the hub's records cannot be read (no connection, …). */
    private async readOrgans(now: number): Promise<IOrganStatus[] | null> {
        try {
            return await listOrganStatuses(undefined, now);
        } catch {
            return null;
        }
    }
}

/** A report over checked analyses: the most serious first (then by name), counted by severity. */
export function buildHealthReport(
    analytics: IAnalysisHealth[],
    organs: IOrganStatus[] | null,
    now: number = Date.now()
): IHealthReport {
    const counts: IHealthReport['counts'] = { error: 0, warning: 0, info: 0, ok: 0, inactive: 0 };
    for (const health of analytics) counts[health.severity]++;
    const sorted = [...analytics].sort(
        (a, b) =>
            SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
            a.contextName.localeCompare(b.contextName) ||
            a.analysisName.localeCompare(b.analysisName)
    );
    return { moduleVersion: VERSION, checkedAt: new Date(now).toISOString(), now, organs, counts, analytics: sorted };
}
