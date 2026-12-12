/**
 * The node under an analysis that keeps its versions (see AnalysisVersionService). Not one of the
 * mandatory sub-nodes: an update of the analysis rebuilds those, the versions stay.
 */
export declare const VERSIONS_NODE_NAME = "AnalysisVersions";
export declare const VERSIONS_NODE_TYPE = "analysisVersions";
export declare const ANALYSIS_NODE_TO_VERSIONS_RELATION: string;
/** Versions an analysis keeps: beyond, the oldest one goes. */
export declare const MAX_VERSIONS_KEPT = 20;
/** Characters a version's layout (the client's own text) may hold. */
export declare const MAX_VERSION_LAYOUT_CHARS = 1000000;
