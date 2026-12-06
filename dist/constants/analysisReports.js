"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ANALYSIS_NODE_TO_REPORTS_RELATION = exports.REPORTS_NODE_TYPE = exports.REPORTS_NODE_NAME = void 0;
const analysisNode_1 = require("./analysisNode");
/**
 * The node under an analysis that keeps its execution reports (see AnalysisReportService). Not one
 * of the mandatory sub-nodes: an update of the analysis rebuilds those, the reports stay.
 */
exports.REPORTS_NODE_NAME = 'ExecutionReports';
exports.REPORTS_NODE_TYPE = 'analysisExecutionReports';
exports.ANALYSIS_NODE_TO_REPORTS_RELATION = analysisNode_1.ANALYSIS_NODE_TYPE + 'Has' + exports.REPORTS_NODE_TYPE;
//# sourceMappingURL=analysisReports.js.map