/**
 * The node under an analysis that keeps its execution reports (see AnalysisReportService). Not one
 * of the mandatory sub-nodes: an update of the analysis rebuilds those, the reports stay.
 */
export declare const REPORTS_NODE_NAME = "ExecutionReports";
export declare const REPORTS_NODE_TYPE = "analysisExecutionReports";
export declare const ANALYSIS_NODE_TO_REPORTS_RELATION: string;
