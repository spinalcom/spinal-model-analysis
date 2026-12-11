import { SpinalGraph, SpinalNode } from 'spinal-env-viewer-graph-service';
import AnalyticNodeManagerService from './AnalyticNodeManagerService';
import AnalysisReportService from './AnalysisReportService';
import AnalysisTriggerService from './AnalysisTriggerService';
import { IOrganStatus } from './AnalysisAssignmentService';
import { HealthDiagnosis, HealthSeverity, HealthTrigger } from './runHealth';
import type { AnalysisRunStats } from './runStats';
import type { ExecutionReportSummary } from '../interfaces/IExecutionReport';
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
    lastReport?: ExecutionReportSummary & {
        outdated: boolean;
    };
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
export default class AnalysisHealthService {
    private readonly nodeManager;
    private readonly reports;
    private readonly triggers;
    constructor(nodeManager: AnalyticNodeManagerService, reports: AnalysisReportService, triggers: AnalysisTriggerService);
    /** The health of one analysis. Never throws: what cannot be read is told as a problem. */
    checkAnalysis(analysisNode: SpinalNode<any>, options?: HealthCheckOptions & {
        contextNode?: SpinalNode<any>;
    }): Promise<IAnalysisHealth>;
    /**
     * The health of every analysis of the graph's analysis contexts (or of the contexts given):
     * the most serious first, counted by severity.
     */
    checkAnalyses(graph: SpinalGraph<any> | undefined, options?: HealthCheckOptions & {
        contexts?: SpinalNode<any>[];
    }): Promise<IHealthReport>;
    /** The organs' statuses, or null when the hub's records cannot be read (no connection, …). */
    private readOrgans;
}
/** A report over checked analyses: the most serious first (then by name), counted by severity. */
export declare function buildHealthReport(analytics: IAnalysisHealth[], organs: IOrganStatus[] | null, now?: number): IHealthReport;
