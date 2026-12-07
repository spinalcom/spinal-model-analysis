"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPORT_SETTING_DEFINITIONS = exports.DEFAULT_REPORT_SETTINGS = exports.MAX_REPORTS_KEPT = exports.REPORTS_ATTR_DETAILED = exports.REPORTS_ATTR_KEEP_FAILED = exports.REPORTS_ATTR_KEEP = exports.REPORTS_CATEGORY = exports.ERROR_POLICY_DEFINITIONS = exports.ANALYSIS_STATUS_DEFINITIONS = exports.CONCURRENCY_MODE_DEFINITIONS = exports.DEFAULT_ERROR_POLICY = exports.ERROR_POLICY_VALUES = exports.ERROR_POLICY_ATTR = exports.ERROR_POLICY_CATEGORY = exports.DEFAULT_ANALYSIS_STATUS = exports.ANALYSIS_STATUS_VALUES = exports.STATUS_ATTR = exports.STATUS_CATEGORY = exports.DEFAULT_CONCURRENCY = exports.DEFAULT_CONCURRENCY_LIMIT = exports.CONCURRENCY_ATTR_LIMIT = exports.CONCURRENCY_ATTR_MODE = exports.CONCURRENCY_CATEGORY = exports.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION = exports.ANALYSIS_NODE_TYPE = void 0;
const analysisContext_1 = require("./analysisContext");
exports.ANALYSIS_NODE_TYPE = 'analysisNode';
exports.ANALYSIS_CONTEXT_TO_ANALYSIS_NODE_RELATION = analysisContext_1.ANALYSIS_CONTEXT_NODE_TYPE + 'Has' + exports.ANALYSIS_NODE_TYPE;
/**
 * Documentation-attribute category holding the work-node concurrency config on the
 * analysis node. Stored as visible/editable attributes (like trigger configs) rather
 * than in node.info, so it shows up in the SpinalCom attributes panel. Read at
 * execution time to decide how the resolved work nodes are dispatched.
 */
exports.CONCURRENCY_CATEGORY = 'concurrency';
/** Attribute label holding the concurrency mode (BOUNDED | FULL | SEQUENTIAL). */
exports.CONCURRENCY_ATTR_MODE = 'mode';
/** Attribute label holding the BOUNDED-mode parallelism limit. */
exports.CONCURRENCY_ATTR_LIMIT = 'limit';
/** Default max number of work nodes executed in parallel in BOUNDED mode. */
exports.DEFAULT_CONCURRENCY_LIMIT = 10;
/**
 * Effective concurrency applied when an analysis has no stored concurrency config
 * (e.g. omitted in the JSON, or created before this feature existed).
 */
exports.DEFAULT_CONCURRENCY = {
    mode: 'BOUNDED',
    limit: exports.DEFAULT_CONCURRENCY_LIMIT,
};
/**
 * Documentation-attribute category holding the analysis lifecycle status, stored
 * as a visible/editable attribute on the analysis node (like the concurrency
 * config). The analysis organ reads it at startup to decide whether to start
 * triggers / do COV binding for the analysis.
 */
exports.STATUS_CATEGORY = 'status';
/** Attribute label holding the lifecycle status (Active | Inactive). */
exports.STATUS_ATTR = 'status';
/** The two valid lifecycle statuses. */
exports.ANALYSIS_STATUS_VALUES = ['Active', 'Inactive'];
/**
 * Status applied when an analysis has no stored status (omitted in the JSON, or
 * created before this feature existed). Defaults to Inactive so analytics are
 * parked until explicitly activated.
 */
exports.DEFAULT_ANALYSIS_STATUS = 'Inactive';
/**
 * Documentation-attribute category holding the analysis error policy, stored as a
 * visible/editable attribute on the analysis node (like the concurrency config / status).
 * Read at execution time to decide whether a block failure aborts the whole workflow
 * (`stop`) or is isolated to its downstream cone while independent branches continue (`continue`).
 */
exports.ERROR_POLICY_CATEGORY = 'errorPolicy';
/** Attribute label holding the error policy (stop | continue). */
exports.ERROR_POLICY_ATTR = 'policy';
/** The two valid error policies. */
exports.ERROR_POLICY_VALUES = ['stop', 'continue'];
/**
 * Error policy applied when an analysis has no stored policy (omitted in the JSON, or
 * created before this feature existed). Defaults to `continue` — a failed block isolates
 * to its downstream cone and independent branches keep running (resilient by default).
 */
exports.DEFAULT_ERROR_POLICY = 'continue';
/**
 * The available work-node concurrency modes and their configuration fields.
 * Keep in sync with ConcurrencyMode and AnalyticNodeManagerService.normalizeConcurrency.
 */
exports.CONCURRENCY_MODE_DEFINITIONS = [
    {
        mode: 'BOUNDED',
        description: 'Run work nodes in parallel, but never more than `limit` at once. The default strategy.',
        default: exports.DEFAULT_CONCURRENCY.mode === 'BOUNDED',
        fields: [
            {
                name: 'limit',
                type: 'number',
                description: 'Maximum number of work nodes executing in parallel.',
                required: false,
                default: exports.DEFAULT_CONCURRENCY_LIMIT,
            },
        ],
    },
    {
        mode: 'FULL',
        description: 'Run every work node in parallel at once (no cap). Fastest for small sets; can spike external APIs / DB / memory on large sets.',
        default: exports.DEFAULT_CONCURRENCY.mode === 'FULL',
        fields: [],
    },
    {
        mode: 'SEQUENTIAL',
        description: 'Run one work node at a time. Predictable and gentle on resources, but slow when blocks wait (DELAY, CURL, timeseries).',
        default: exports.DEFAULT_CONCURRENCY.mode === 'SEQUENTIAL',
        fields: [],
    },
];
/**
 * The available lifecycle statuses. Keep in sync with AnalysisStatus.
 */
exports.ANALYSIS_STATUS_DEFINITIONS = [
    {
        value: 'Active',
        description: 'The analysis organ runs it: starts its triggers and performs COV binding.',
        default: exports.DEFAULT_ANALYSIS_STATUS === 'Active',
    },
    {
        value: 'Inactive',
        description: 'Parked — stored in the database but not running. The default.',
        default: exports.DEFAULT_ANALYSIS_STATUS === 'Inactive',
    },
];
/**
 * The available error policies. Keep in sync with ErrorPolicy.
 */
exports.ERROR_POLICY_DEFINITIONS = [
    {
        value: 'continue',
        description: 'Fault-isolated: a failed block and its downstream cone are skipped, but independent branches keep running. The default.',
        default: exports.DEFAULT_ERROR_POLICY === 'continue',
    },
    {
        value: 'stop',
        description: 'Fail-fast: the first block error aborts the whole workflow for that work node.',
        default: exports.DEFAULT_ERROR_POLICY === 'stop',
    },
];
/**
 * Documentation-attribute category holding which execution reports the analysis keeps (like
 * the concurrency config): read each time a report is saved.
 */
exports.REPORTS_CATEGORY = 'executionReports';
/** Attribute labels: the last runs kept, the last failed runs kept, and the detailed flag. */
exports.REPORTS_ATTR_KEEP = 'keep';
exports.REPORTS_ATTR_KEEP_FAILED = 'keepFailed';
exports.REPORTS_ATTR_DETAILED = 'detailed';
/** The most runs either list keeps. */
exports.MAX_REPORTS_KEPT = 50;
/** Reports kept when an analysis has no setting: the last 5 runs, the last 5 failed ones, no detail. */
exports.DEFAULT_REPORT_SETTINGS = {
    keep: 5,
    keepFailed: 5,
    detailed: false,
};
/** The report settings (IAnalysisConfigJSON.reports), described for the analyticOptions route. */
exports.REPORT_SETTING_DEFINITIONS = [
    {
        name: 'keep',
        type: 'number',
        description: 'How many of the last runs are kept, whatever their outcome. 0 keeps none.',
        default: exports.DEFAULT_REPORT_SETTINGS.keep,
        min: 0,
        max: exports.MAX_REPORTS_KEPT,
    },
    {
        name: 'keepFailed',
        type: 'number',
        description: 'How many of the last runs in error, or partly failed, are kept — so an error stays readable after newer runs. 0 keeps none.',
        default: exports.DEFAULT_REPORT_SETTINGS.keepFailed,
        min: 0,
        max: exports.MAX_REPORTS_KEPT,
    },
    {
        name: 'detailed',
        type: 'boolean',
        description: "Also keep, for the organ's runs, what the blocks inside FOREACH / FILTER / IF gave at each iteration. Costs memory during the run.",
        default: exports.DEFAULT_REPORT_SETTINGS.detailed,
    },
];
//# sourceMappingURL=analysisNode.js.map