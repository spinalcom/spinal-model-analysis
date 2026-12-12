import { ANALYSIS_NODE_TYPE } from './analysisNode';

/**
 * The node under an analysis that keeps its versions (see AnalysisVersionService). Not one of the
 * mandatory sub-nodes: an update of the analysis rebuilds those, the versions stay.
 */
export const VERSIONS_NODE_NAME = 'AnalysisVersions';
export const VERSIONS_NODE_TYPE = 'analysisVersions';
export const ANALYSIS_NODE_TO_VERSIONS_RELATION = ANALYSIS_NODE_TYPE + 'Has' + VERSIONS_NODE_TYPE;

/** Versions an analysis keeps: beyond, the oldest one goes. */
export const MAX_VERSIONS_KEPT = 20;

/** Characters a version's layout (the client's own text) may hold. */
export const MAX_VERSION_LAYOUT_CHARS = 1_000_000;
