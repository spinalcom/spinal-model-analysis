"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_VERSION_LAYOUT_CHARS = exports.MAX_VERSIONS_KEPT = exports.ANALYSIS_NODE_TO_VERSIONS_RELATION = exports.VERSIONS_NODE_TYPE = exports.VERSIONS_NODE_NAME = void 0;
const analysisNode_1 = require("./analysisNode");
/**
 * The node under an analysis that keeps its versions (see AnalysisVersionService). Not one of the
 * mandatory sub-nodes: an update of the analysis rebuilds those, the versions stay.
 */
exports.VERSIONS_NODE_NAME = 'AnalysisVersions';
exports.VERSIONS_NODE_TYPE = 'analysisVersions';
exports.ANALYSIS_NODE_TO_VERSIONS_RELATION = analysisNode_1.ANALYSIS_NODE_TYPE + 'Has' + exports.VERSIONS_NODE_TYPE;
/** Versions an analysis keeps: beyond, the oldest one goes. */
exports.MAX_VERSIONS_KEPT = 20;
/** Characters a version's layout (the client's own text) may hold. */
exports.MAX_VERSION_LAYOUT_CHARS = 1000000;
//# sourceMappingURL=analysisVersions.js.map