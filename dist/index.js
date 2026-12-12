"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.setAssignmentAnalytics = exports.setAssignmentEnabled = exports.readAssignment = exports.listAssignmentOrganNames = exports.loadAssignmentFile = exports.loadOrCreateAssignmentFile = exports.ANALYSIS_ASSIGNMENT_DIR = exports.AnalysisAssignmentModel = exports.serializeExecutionResult = exports.serializeExecutionValue = exports.describeFailurePlace = exports.describeItem = exports.foreachItemVirtualId = exports.FOREACH_ITEM_SUFFIX = exports.FOREACH_ITEM_PREFIX = exports.WORK_NODE_RESERVED_ID = exports.cronTimesBetween = exports.cronScheduledTime = exports.DEFAULT_MAX_REPLAY_RUNS = exports.buildMigrationReport = exports.RENAMED_ALGORITHMS = exports.loadMacroCatalog = exports.MacroInUseError = exports.MacroConfigError = exports.AnalysisImportError = exports.ANALYSIS_EXPORT_VERSION = exports.ANALYSIS_EXPORT_FORMAT = exports.AnalysisExportService = exports.AnalysisMacroService = exports.AnalysisMigrationService = exports.AnalysisReplayService = exports.AnalysisTriggerService = exports.AnalysisFactoryService = exports.AnalysisExecutionService = exports.WorkflowExecutionService = exports.WorkflowBlockManagerService = exports.AnalyticNodeManagerService = exports.VERSION = exports.spinalAnalysisExportService = exports.spinalAnalysisMacroService = exports.spinalAnalysisMigrationService = exports.spinalAnalysisSimulationService = exports.spinalAnalysisReportService = exports.spinalAnalysisReplayService = exports.spinalAnalysisTriggerService = exports.spinalAnalysisFactoryService = exports.spinalAnalysisExecutionService = exports.spinalWorkflowExecutionService = exports.spinalWorkflowBlockManagerService = exports.spinalAnalyticNodeManagerService = void 0;
exports.localizeAlgorithm = exports.setMailSender = exports.docServiceSupportsFileApi = exports.getAlgorithmCategory = exports.getAlgorithmCatalog = exports.ALGORITHM_CATEGORIES = exports.ALGORITHM_KEYWORDS = exports.AlgorithmRegistry = exports.DEFAULT_TRACE_MAX_RUNS = exports.dryRunBehaviourOf = exports.isHeldBackInReplay = exports.replayBehaviourOf = exports.createAlgorithm = exports.createRunCache = exports.DEFAULT_ALERT_CATEGORY = exports.buildWebhookRequest = exports.stepAlert = exports.MACRO_ALGORITHMS = exports.NOTIFICATION_ALGORITHMS = exports.NETWORK_ALGORITHMS = exports.MAIL_ALGORITHMS = exports.EXCEL_ALGORITHMS = exports.TICKET_ALGORITHMS = exports.HTTP_ALGORITHMS = exports.TIMESERIES_ALGORITHMS = exports.STRING_ALGORITHMS = exports.OBJECT_ALGORITHMS = exports.CONVERSION_ALGORITHMS = exports.BOOLEAN_ALGORITHMS = exports.LIST_ALGORITHMS = exports.REGISTER_ALGORITHMS = exports.FLOW_CONTROL_ALGORITHMS = exports.NODE_ATTRIBUTES_ALGORITHMS = exports.NODE_ALGORITHMS = exports.NUMBER_ALGORITHMS = exports.ALGORITHMS = exports.ALGORITHM_REGISTRY = exports.ALGORITHM_DEFINITIONS = exports.TRIGGER_TYPE = exports.DETAILED_REPORT_MAX_RUNS = exports.REPORT_LIMITS = exports.DRY_RUN_INPUT_LIMITS = exports.tryStartRun = exports.RUN_IN_PROGRESS_REASON = exports.AnalysisRunSkippedError = exports.MAX_DRY_RUN_WRITES = exports.AnalysisConfigError = exports.isAnalyticAssigned = exports.removeAssignedAnalytic = exports.addAssignedAnalytic = void 0;
exports.SUPPORTED_LOCALES = exports.getLocaleTranslations = void 0;
const version_1 = require("./version");
Object.defineProperty(exports, "VERSION", { enumerable: true, get: function () { return version_1.VERSION; } });
const AnalyticNodeManagerService_1 = require("./services/AnalyticNodeManagerService");
exports.AnalyticNodeManagerService = AnalyticNodeManagerService_1.default;
const WorkflowBlockManagerService_1 = require("./services/WorkflowBlockManagerService");
exports.WorkflowBlockManagerService = WorkflowBlockManagerService_1.default;
const WorkflowExecutionService_1 = require("./services/WorkflowExecutionService");
exports.WorkflowExecutionService = WorkflowExecutionService_1.default;
const AnalysisExecutionService_1 = require("./services/AnalysisExecutionService");
exports.AnalysisExecutionService = AnalysisExecutionService_1.default;
const AnalysisFactoryService_1 = require("./services/AnalysisFactoryService");
exports.AnalysisFactoryService = AnalysisFactoryService_1.default;
const AnalysisTriggerService_1 = require("./services/AnalysisTriggerService");
exports.AnalysisTriggerService = AnalysisTriggerService_1.default;
const AnalysisReplayService_1 = require("./services/AnalysisReplayService");
exports.AnalysisReplayService = AnalysisReplayService_1.default;
const AnalysisReportService_1 = require("./services/AnalysisReportService");
const AnalysisSimulationService_1 = require("./services/AnalysisSimulationService");
const AnalysisMigrationService_1 = require("./services/AnalysisMigrationService");
exports.AnalysisMigrationService = AnalysisMigrationService_1.default;
const AnalysisMacroService_1 = require("./services/AnalysisMacroService");
exports.AnalysisMacroService = AnalysisMacroService_1.default;
const AnalysisExportService_1 = require("./services/AnalysisExportService");
exports.AnalysisExportService = AnalysisExportService_1.default;
const algorithms_1 = require("./algorithms/algorithms");
const spinalAnalyticNodeManagerService = new AnalyticNodeManagerService_1.default();
exports.spinalAnalyticNodeManagerService = spinalAnalyticNodeManagerService;
const spinalWorkflowBlockManagerService = new WorkflowBlockManagerService_1.default();
exports.spinalWorkflowBlockManagerService = spinalWorkflowBlockManagerService;
const spinalWorkflowExecutionService = new WorkflowExecutionService_1.default(algorithms_1.ALGORITHM_REGISTRY);
exports.spinalWorkflowExecutionService = spinalWorkflowExecutionService;
/** The execution reports each analysis keeps: its last runs, and its last failed ones. */
const spinalAnalysisReportService = new AnalysisReportService_1.default(spinalAnalyticNodeManagerService);
exports.spinalAnalysisReportService = spinalAnalysisReportService;
const spinalAnalysisExecutionService = new AnalysisExecutionService_1.default(spinalAnalyticNodeManagerService, algorithms_1.ALGORITHM_REGISTRY, spinalAnalysisReportService);
exports.spinalAnalysisExecutionService = spinalAnalysisExecutionService;
const spinalAnalysisFactoryService = new AnalysisFactoryService_1.default(spinalAnalyticNodeManagerService, spinalWorkflowBlockManagerService);
exports.spinalAnalysisFactoryService = spinalAnalysisFactoryService;
const spinalAnalysisTriggerService = new AnalysisTriggerService_1.default(spinalAnalyticNodeManagerService, algorithms_1.ALGORITHM_REGISTRY);
exports.spinalAnalysisTriggerService = spinalAnalysisTriggerService;
/** Runs an analysis config that is not created, on the building, writing nothing. */
const spinalAnalysisSimulationService = new AnalysisSimulationService_1.default(spinalAnalyticNodeManagerService, algorithms_1.ALGORITHM_REGISTRY);
exports.spinalAnalysisSimulationService = spinalAnalysisSimulationService;
/** Replays an analysis at past times — a preview, or a catch-up that writes the history. */
const spinalAnalysisReplayService = new AnalysisReplayService_1.default(spinalAnalyticNodeManagerService, algorithms_1.ALGORITHM_REGISTRY);
exports.spinalAnalysisReplayService = spinalAnalysisReplayService;
/** The migration check: the stored analytics a save would now refuse, and the fixes proposed. */
const spinalAnalysisMigrationService = new AnalysisMigrationService_1.default(spinalAnalyticNodeManagerService, algorithms_1.ALGORITHM_REGISTRY);
exports.spinalAnalysisMigrationService = spinalAnalysisMigrationService;
/** The macros of a BOS: workflows defined once, called by MACRO blocks from any analysis. */
const spinalAnalysisMacroService = new AnalysisMacroService_1.default(spinalAnalyticNodeManagerService, spinalWorkflowBlockManagerService, spinalAnalysisFactoryService);
exports.spinalAnalysisMacroService = spinalAnalysisMacroService;
/** Taking an analysis from one BOS to another: export bundles, and their import on other nodes. */
const spinalAnalysisExportService = new AnalysisExportService_1.default(spinalAnalyticNodeManagerService, spinalAnalysisFactoryService, spinalAnalysisMacroService, algorithms_1.ALGORITHM_REGISTRY);
exports.spinalAnalysisExportService = spinalAnalysisExportService;
// Export / import of an analysis between BOS
var AnalysisExportService_2 = require("./services/AnalysisExportService");
Object.defineProperty(exports, "ANALYSIS_EXPORT_FORMAT", { enumerable: true, get: function () { return AnalysisExportService_2.ANALYSIS_EXPORT_FORMAT; } });
Object.defineProperty(exports, "ANALYSIS_EXPORT_VERSION", { enumerable: true, get: function () { return AnalysisExportService_2.ANALYSIS_EXPORT_VERSION; } });
Object.defineProperty(exports, "AnalysisImportError", { enumerable: true, get: function () { return AnalysisExportService_2.AnalysisImportError; } });
// Macros: workflows defined once in the BOS and called by MACRO blocks
var AnalysisMacroService_2 = require("./services/AnalysisMacroService");
Object.defineProperty(exports, "MacroConfigError", { enumerable: true, get: function () { return AnalysisMacroService_2.MacroConfigError; } });
Object.defineProperty(exports, "MacroInUseError", { enumerable: true, get: function () { return AnalysisMacroService_2.MacroInUseError; } });
var macroLibrary_1 = require("./services/macroLibrary");
Object.defineProperty(exports, "loadMacroCatalog", { enumerable: true, get: function () { return macroLibrary_1.loadMacroCatalog; } });
// Migration check: analytics saved by an older module that a save would now refuse
var AnalysisMigrationService_2 = require("./services/AnalysisMigrationService");
Object.defineProperty(exports, "RENAMED_ALGORITHMS", { enumerable: true, get: function () { return AnalysisMigrationService_2.RENAMED_ALGORITHMS; } });
Object.defineProperty(exports, "buildMigrationReport", { enumerable: true, get: function () { return AnalysisMigrationService_2.buildReport; } });
var AnalysisReplayService_2 = require("./services/AnalysisReplayService");
Object.defineProperty(exports, "DEFAULT_MAX_REPLAY_RUNS", { enumerable: true, get: function () { return AnalysisReplayService_2.DEFAULT_MAX_REPLAY_RUNS; } });
var cronSchedule_1 = require("./services/cronSchedule");
Object.defineProperty(exports, "cronScheduledTime", { enumerable: true, get: function () { return cronSchedule_1.cronScheduledTime; } });
Object.defineProperty(exports, "cronTimesBetween", { enumerable: true, get: function () { return cronSchedule_1.cronTimesBetween; } });
// Execution context & result types
var WorkflowExecutionService_2 = require("./services/WorkflowExecutionService");
Object.defineProperty(exports, "WORK_NODE_RESERVED_ID", { enumerable: true, get: function () { return WorkflowExecutionService_2.WORK_NODE_RESERVED_ID; } });
Object.defineProperty(exports, "FOREACH_ITEM_PREFIX", { enumerable: true, get: function () { return WorkflowExecutionService_2.FOREACH_ITEM_PREFIX; } });
Object.defineProperty(exports, "FOREACH_ITEM_SUFFIX", { enumerable: true, get: function () { return WorkflowExecutionService_2.FOREACH_ITEM_SUFFIX; } });
Object.defineProperty(exports, "foreachItemVirtualId", { enumerable: true, get: function () { return WorkflowExecutionService_2.foreachItemVirtualId; } });
Object.defineProperty(exports, "describeItem", { enumerable: true, get: function () { return WorkflowExecutionService_2.describeItem; } });
Object.defineProperty(exports, "describeFailurePlace", { enumerable: true, get: function () { return WorkflowExecutionService_2.describeFailurePlace; } });
// Execution-result serialization (JSON-safe): shared by the api-server execute route and
// spinal-organ-analysis so neither has to know how a block output (node, model, Excel
// workbook handle, …) turns into JSON.
var serialization_1 = require("./services/serialization");
Object.defineProperty(exports, "serializeExecutionValue", { enumerable: true, get: function () { return serialization_1.serializeExecutionValue; } });
Object.defineProperty(exports, "serializeExecutionResult", { enumerable: true, get: function () { return serialization_1.serializeExecutionResult; } });
// Organ-analysis assignment: which analyses each organ manages (opt-in load splitting).
// Shared by spinal-organ-analysis (filters its own work) and the api-server (manages the
// per-organ hub files at /etc/Organs/Analysis/<ORGAN_NAME>).
var AnalysisAssignmentService_1 = require("./services/AnalysisAssignmentService");
Object.defineProperty(exports, "AnalysisAssignmentModel", { enumerable: true, get: function () { return AnalysisAssignmentService_1.AnalysisAssignmentModel; } });
Object.defineProperty(exports, "ANALYSIS_ASSIGNMENT_DIR", { enumerable: true, get: function () { return AnalysisAssignmentService_1.ANALYSIS_ASSIGNMENT_DIR; } });
Object.defineProperty(exports, "loadOrCreateAssignmentFile", { enumerable: true, get: function () { return AnalysisAssignmentService_1.loadOrCreateAssignmentFile; } });
Object.defineProperty(exports, "loadAssignmentFile", { enumerable: true, get: function () { return AnalysisAssignmentService_1.loadAssignmentFile; } });
Object.defineProperty(exports, "listAssignmentOrganNames", { enumerable: true, get: function () { return AnalysisAssignmentService_1.listAssignmentOrganNames; } });
Object.defineProperty(exports, "readAssignment", { enumerable: true, get: function () { return AnalysisAssignmentService_1.readAssignment; } });
Object.defineProperty(exports, "setAssignmentEnabled", { enumerable: true, get: function () { return AnalysisAssignmentService_1.setAssignmentEnabled; } });
Object.defineProperty(exports, "setAssignmentAnalytics", { enumerable: true, get: function () { return AnalysisAssignmentService_1.setAssignmentAnalytics; } });
Object.defineProperty(exports, "addAssignedAnalytic", { enumerable: true, get: function () { return AnalysisAssignmentService_1.addAssignedAnalytic; } });
Object.defineProperty(exports, "removeAssignedAnalytic", { enumerable: true, get: function () { return AnalysisAssignmentService_1.removeAssignedAnalytic; } });
Object.defineProperty(exports, "isAnalyticAssigned", { enumerable: true, get: function () { return AnalysisAssignmentService_1.isAnalyticAssigned; } });
// Runs that write nothing: a dry run of an analysis, a simulation of a config
var AnalysisSimulationService_2 = require("./services/AnalysisSimulationService");
Object.defineProperty(exports, "AnalysisConfigError", { enumerable: true, get: function () { return AnalysisSimulationService_2.AnalysisConfigError; } });
var AnalysisExecutionService_2 = require("./services/AnalysisExecutionService");
Object.defineProperty(exports, "MAX_DRY_RUN_WRITES", { enumerable: true, get: function () { return AnalysisExecutionService_2.MAX_DRY_RUN_WRITES; } });
// Runs that overlap: skipped (a run of the same analysis still in progress in this process)
var AnalysisExecutionService_3 = require("./services/AnalysisExecutionService");
Object.defineProperty(exports, "AnalysisRunSkippedError", { enumerable: true, get: function () { return AnalysisExecutionService_3.AnalysisRunSkippedError; } });
Object.defineProperty(exports, "RUN_IN_PROGRESS_REASON", { enumerable: true, get: function () { return AnalysisExecutionService_3.RUN_IN_PROGRESS_REASON; } });
Object.defineProperty(exports, "tryStartRun", { enumerable: true, get: function () { return AnalysisExecutionService_3.tryStartRun; } });
var WorkflowExecutionService_3 = require("./services/WorkflowExecutionService");
Object.defineProperty(exports, "DRY_RUN_INPUT_LIMITS", { enumerable: true, get: function () { return WorkflowExecutionService_3.DRY_RUN_INPUT_LIMITS; } });
var AnalysisReportService_2 = require("./services/AnalysisReportService");
Object.defineProperty(exports, "REPORT_LIMITS", { enumerable: true, get: function () { return AnalysisReportService_2.REPORT_LIMITS; } });
Object.defineProperty(exports, "DETAILED_REPORT_MAX_RUNS", { enumerable: true, get: function () { return AnalysisReportService_2.DETAILED_REPORT_MAX_RUNS; } });
var analysisTrigger_1 = require("./constants/analysisTrigger");
Object.defineProperty(exports, "TRIGGER_TYPE", { enumerable: true, get: function () { return analysisTrigger_1.TRIGGER_TYPE; } });
// Constants
__exportStar(require("./constants/analysisContext"), exports);
__exportStar(require("./constants/analysisNode"), exports);
__exportStar(require("./constants/analysisAnchor"), exports);
__exportStar(require("./constants/analysisExecutionWorkflow"), exports);
__exportStar(require("./constants/analysisInput"), exports);
__exportStar(require("./constants/analysisOutput"), exports);
__exportStar(require("./constants/analysisReports"), exports);
__exportStar(require("./constants/analysisTrigger"), exports);
__exportStar(require("./constants/analysisWorknodeResolver"), exports);
__exportStar(require("./constants/analysisAlgorithm"), exports);
__exportStar(require("./constants/analysisWorkflowBlock"), exports);
__exportStar(require("./constants/analysisMacro"), exports);
// Algorithms
var algorithms_2 = require("./algorithms/algorithms");
Object.defineProperty(exports, "ALGORITHM_DEFINITIONS", { enumerable: true, get: function () { return algorithms_2.ALGORITHM_DEFINITIONS; } });
Object.defineProperty(exports, "ALGORITHM_REGISTRY", { enumerable: true, get: function () { return algorithms_2.ALGORITHM_REGISTRY; } });
Object.defineProperty(exports, "ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.ALGORITHMS; } });
Object.defineProperty(exports, "NUMBER_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.NUMBER_ALGORITHMS; } });
Object.defineProperty(exports, "NODE_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.NODE_ALGORITHMS; } });
Object.defineProperty(exports, "NODE_ATTRIBUTES_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.NODE_ATTRIBUTES_ALGORITHMS; } });
Object.defineProperty(exports, "FLOW_CONTROL_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.FLOW_CONTROL_ALGORITHMS; } });
Object.defineProperty(exports, "REGISTER_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.REGISTER_ALGORITHMS; } });
Object.defineProperty(exports, "LIST_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.LIST_ALGORITHMS; } });
Object.defineProperty(exports, "BOOLEAN_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.BOOLEAN_ALGORITHMS; } });
Object.defineProperty(exports, "CONVERSION_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.CONVERSION_ALGORITHMS; } });
Object.defineProperty(exports, "OBJECT_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.OBJECT_ALGORITHMS; } });
Object.defineProperty(exports, "STRING_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.STRING_ALGORITHMS; } });
Object.defineProperty(exports, "TIMESERIES_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.TIMESERIES_ALGORITHMS; } });
Object.defineProperty(exports, "HTTP_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.HTTP_ALGORITHMS; } });
Object.defineProperty(exports, "TICKET_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.TICKET_ALGORITHMS; } });
Object.defineProperty(exports, "EXCEL_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.EXCEL_ALGORITHMS; } });
Object.defineProperty(exports, "MAIL_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.MAIL_ALGORITHMS; } });
Object.defineProperty(exports, "NETWORK_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.NETWORK_ALGORITHMS; } });
Object.defineProperty(exports, "NOTIFICATION_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.NOTIFICATION_ALGORITHMS; } });
Object.defineProperty(exports, "MACRO_ALGORITHMS", { enumerable: true, get: function () { return algorithms_2.MACRO_ALGORITHMS; } });
var notification_algorithms_1 = require("./algorithms/definitions/notification.algorithms");
Object.defineProperty(exports, "stepAlert", { enumerable: true, get: function () { return notification_algorithms_1.stepAlert; } });
Object.defineProperty(exports, "buildWebhookRequest", { enumerable: true, get: function () { return notification_algorithms_1.buildWebhookRequest; } });
Object.defineProperty(exports, "DEFAULT_ALERT_CATEGORY", { enumerable: true, get: function () { return notification_algorithms_1.DEFAULT_ALERT_CATEGORY; } });
var core_1 = require("./algorithms/definitions/core");
Object.defineProperty(exports, "createRunCache", { enumerable: true, get: function () { return core_1.createRunCache; } });
Object.defineProperty(exports, "createAlgorithm", { enumerable: true, get: function () { return core_1.createAlgorithm; } });
Object.defineProperty(exports, "replayBehaviourOf", { enumerable: true, get: function () { return core_1.replayBehaviourOf; } });
Object.defineProperty(exports, "isHeldBackInReplay", { enumerable: true, get: function () { return core_1.isHeldBackInReplay; } });
Object.defineProperty(exports, "dryRunBehaviourOf", { enumerable: true, get: function () { return core_1.dryRunBehaviourOf; } });
Object.defineProperty(exports, "DEFAULT_TRACE_MAX_RUNS", { enumerable: true, get: function () { return core_1.DEFAULT_TRACE_MAX_RUNS; } });
Object.defineProperty(exports, "AlgorithmRegistry", { enumerable: true, get: function () { return core_1.AlgorithmRegistry; } });
var keywords_1 = require("./algorithms/definitions/keywords");
Object.defineProperty(exports, "ALGORITHM_KEYWORDS", { enumerable: true, get: function () { return keywords_1.ALGORITHM_KEYWORDS; } });
// The block catalog, ready to serve: user-facing categories (localized, ordered) and the
// algorithms of each. The api-server's /algorithms route is this, serialized.
var catalog_1 = require("./algorithms/catalog");
Object.defineProperty(exports, "ALGORITHM_CATEGORIES", { enumerable: true, get: function () { return catalog_1.ALGORITHM_CATEGORIES; } });
Object.defineProperty(exports, "getAlgorithmCatalog", { enumerable: true, get: function () { return catalog_1.getAlgorithmCatalog; } });
Object.defineProperty(exports, "getAlgorithmCategory", { enumerable: true, get: function () { return catalog_1.getAlgorithmCategory; } });
// Runtime capability probe: whether the installed documentation-service exposes the file API
// the file-backed Excel blocks need. Lets clients/organs report Excel availability without a
// branch fork (LOAD_EXCEL / SAVE_EXCEL_TO_NODE self-guard at runtime when it returns false).
var excel_algorithms_1 = require("./algorithms/definitions/excel.algorithms");
Object.defineProperty(exports, "docServiceSupportsFileApi", { enumerable: true, get: function () { return excel_algorithms_1.docServiceSupportsFileApi; } });
// Mail (SEND_MAIL): the SMTP account comes from the organ's environment; setMailSender lets an
// organ deliver another way, or a test capture the mails.
var mailer_1 = require("./services/mailer");
Object.defineProperty(exports, "setMailSender", { enumerable: true, get: function () { return mailer_1.setMailSender; } });
// Algorithm metadata localization (i18n)
var localize_1 = require("./i18n/localize");
Object.defineProperty(exports, "localizeAlgorithm", { enumerable: true, get: function () { return localize_1.localizeAlgorithm; } });
Object.defineProperty(exports, "getLocaleTranslations", { enumerable: true, get: function () { return localize_1.getLocaleTranslations; } });
Object.defineProperty(exports, "SUPPORTED_LOCALES", { enumerable: true, get: function () { return localize_1.SUPPORTED_LOCALES; } });
exports.default = spinalAnalysisExecutionService;
//# sourceMappingURL=index.js.map