import { ANALYSIS_NODE_TYPE } from './analysisNode';

/**
 * The node under an analysis that keeps its execution reports (see AnalysisReportService). Not one
 * of the mandatory sub-nodes: an update of the analysis rebuilds those, the reports stay.
 */
export const REPORTS_NODE_NAME = 'ExecutionReports';
export const REPORTS_NODE_TYPE = 'analysisExecutionReports';
export const ANALYSIS_NODE_TO_REPORTS_RELATION = ANALYSIS_NODE_TYPE + 'Has' + REPORTS_NODE_TYPE;
