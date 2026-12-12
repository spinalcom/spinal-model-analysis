import { VERSION } from './version';

import AnalyticNodeManagerService from './services/AnalyticNodeManagerService';
import WorkflowBlockManagerService from './services/WorkflowBlockManagerService';
import WorkflowExecutionService from './services/WorkflowExecutionService';
import AnalysisExecutionService from './services/AnalysisExecutionService';
import AnalysisFactoryService from './services/AnalysisFactoryService';
import AnalysisTriggerService from './services/AnalysisTriggerService';
import AnalysisReplayService from './services/AnalysisReplayService';
import AnalysisReportService from './services/AnalysisReportService';
import AnalysisSimulationService from './services/AnalysisSimulationService';
import AnalysisMigrationService from './services/AnalysisMigrationService';
import AnalysisHealthService from './services/AnalysisHealthService';
import AnalysisVersionService from './services/AnalysisVersionService';
import { ALGORITHM_REGISTRY } from './algorithms/algorithms';

const spinalAnalyticNodeManagerService = new AnalyticNodeManagerService();
const spinalWorkflowBlockManagerService = new WorkflowBlockManagerService();
const spinalWorkflowExecutionService = new WorkflowExecutionService(ALGORITHM_REGISTRY);
/** The execution reports each analysis keeps: its last runs, and its last failed ones. */
const spinalAnalysisReportService = new AnalysisReportService(spinalAnalyticNodeManagerService);
const spinalAnalysisExecutionService = new AnalysisExecutionService(
  spinalAnalyticNodeManagerService,
  ALGORITHM_REGISTRY,
  spinalAnalysisReportService
);
const spinalAnalysisFactoryService = new AnalysisFactoryService(
  spinalAnalyticNodeManagerService,
  spinalWorkflowBlockManagerService
);
const spinalAnalysisTriggerService = new AnalysisTriggerService(
  spinalAnalyticNodeManagerService,
  ALGORITHM_REGISTRY
);
/** Runs an analysis config that is not created, on the building, writing nothing. */
const spinalAnalysisSimulationService = new AnalysisSimulationService(
  spinalAnalyticNodeManagerService,
  ALGORITHM_REGISTRY
);
/** Replays an analysis at past times — a preview, or a catch-up that writes the history. */
const spinalAnalysisReplayService = new AnalysisReplayService(
  spinalAnalyticNodeManagerService,
  ALGORITHM_REGISTRY
);
/** The migration check: the stored analytics a save would now refuse, and the fixes proposed. */
const spinalAnalysisMigrationService = new AnalysisMigrationService(
  spinalAnalyticNodeManagerService,
  ALGORITHM_REGISTRY
);
/** The run health: whether each analysis runs as it should, from what it keeps of its runs. */
const spinalAnalysisHealthService = new AnalysisHealthService(
  spinalAnalyticNodeManagerService,
  spinalAnalysisReportService,
  spinalAnalysisTriggerService
);
/** The versions each analysis keeps of itself: one per save, to compare and to restore. */
const spinalAnalysisVersionService = new AnalysisVersionService(
  spinalAnalyticNodeManagerService,
  spinalAnalysisFactoryService
);
spinalAnalysisFactoryService.setVersionRecorder(spinalAnalysisVersionService);

export {
  spinalAnalyticNodeManagerService,
  spinalWorkflowBlockManagerService,
  spinalWorkflowExecutionService,
  spinalAnalysisExecutionService,
  spinalAnalysisFactoryService,
  spinalAnalysisTriggerService,
  spinalAnalysisReplayService,
  spinalAnalysisReportService,
  spinalAnalysisSimulationService,
  spinalAnalysisMigrationService,
  spinalAnalysisHealthService,
  spinalAnalysisVersionService,
  VERSION
};

// Service classes
export {
  AnalyticNodeManagerService,
  WorkflowBlockManagerService,
  WorkflowExecutionService,
  AnalysisExecutionService,
  AnalysisFactoryService,
  AnalysisTriggerService,
  AnalysisReplayService,
  AnalysisMigrationService,
};

// Migration check: analytics saved by an older module that a save would now refuse
export { RENAMED_ALGORITHMS, buildReport as buildMigrationReport } from './services/AnalysisMigrationService';
export type {
  IMigrationCheck,
  IMigrationFix,
  IMigrationReport,
  IStoredAnalyticCheck,
  MigrationCheckOptions,
  MigrationFixEffect,
  MigrationFixKind,
  MigrationVerdict,
} from './services/AnalysisMigrationService';

export { DEFAULT_MAX_REPLAY_RUNS } from './services/AnalysisReplayService';
export { cronScheduledTime, cronTimesBetween } from './services/cronSchedule';
export type {
  ReplayRequest,
  ReplayOptions,
  ReplayRun,
  ReplayPlan,
  ReplayBlockNote,
  ReplayRunSummary,
  ReplayResult,
  ReplayJobStatus,
  ReplayJobView,
} from './services/AnalysisReplayService';

// Execution context & result types
export {
  WORK_NODE_RESERVED_ID,
  FOREACH_ITEM_PREFIX,
  FOREACH_ITEM_SUFFIX,
  foreachItemVirtualId,
  describeItem,
  describeFailurePlace,
} from './services/WorkflowExecutionService';
export type {
  WorkflowExecutionContext,
  BlockFailure,
  SubWorkflowStep,
  SubWorkflowTrace,
  SubWorkflowRun,
  BlockNoteRecord,
} from './services/WorkflowExecutionService';
export type {
  AnalysisExecutionResult,
  WorkNodeExecutionResult,
  AnalysisRunOptions,
} from './services/AnalysisExecutionService';

// Execution-result serialization (JSON-safe): shared by the api-server execute route and
// spinal-organ-analysis so neither has to know how a block output (node, model, Excel
// workbook handle, …) turns into JSON.
export {
  serializeExecutionValue,
  serializeExecutionResult,
} from './services/serialization';

// Organ-analysis assignment: which analyses each organ manages (opt-in load splitting).
// Shared by spinal-organ-analysis (filters its own work) and the api-server (manages the
// per-organ hub files at /etc/Organs/Analysis/<ORGAN_NAME>).
export {
  AnalysisAssignmentModel,
  ANALYSIS_ASSIGNMENT_DIR,
  loadOrCreateAssignmentFile,
  loadAssignmentFile,
  listAssignmentOrganNames,
  readAssignment,
  setAssignmentEnabled,
  setAssignmentAnalytics,
  addAssignedAnalytic,
  removeAssignedAnalytic,
  isAnalyticAssigned,
  // An organ's sign of life, in its assignment record (written at each of its syncs)
  touchOrganHeartbeat,
  readOrganHeartbeat,
  isHeartbeatAlive,
  organStatusOf,
  listOrganStatuses,
  organsRunning,
  ORGAN_ALIVE_HEARTBEATS,
  ORGAN_ALIVE_MIN_MS,
} from './services/AnalysisAssignmentService';
export type { IAssignmentState, IOrganHeartbeat, IOrganStatus } from './services/AnalysisAssignmentService';

// Interfaces
export type {
  IWorkflowBlock,
  ISubWorkflow,
  IWorkflowDAG,
} from './interfaces/IWorkflowBlock';
export type { IAlgorithm } from './interfaces/IAlgorithm';
export type { IAlgorithmParameter } from './interfaces/IAlgorithmParameter';
export type { IAlgorithmInput } from './interfaces/IAlgorithmInput';
export type {
  IAnalysisConfigJSON,
  IWorkflowConfigJSON,
  IBlockConfigJSON,
  ITriggerConfigJSON,
  IConcurrencyConfig,
  ConcurrencyMode,
  AnalysisStatus,
  ErrorPolicy,
  IReportSettings,
} from './interfaces/IAnalysisConfigJSON';

// Execution reports kept per analysis (AnalysisReportService)
export type {
  ExecutionReport,
  ExecutionReportSummary,
  ExecutionReportListing,
  ExecutionReportSource,
  ExecutionReportStatus,
  ExecutionReportTrim,
} from './interfaces/IExecutionReport';
export type { ExecutionReportInput } from './services/AnalysisReportService';

// Runs that write nothing: a dry run of an analysis, a simulation of a config
export { AnalysisConfigError } from './services/AnalysisSimulationService';
export type { SimulationOptions } from './services/AnalysisSimulationService';
export { MAX_DRY_RUN_WRITES } from './services/AnalysisExecutionService';
// Runs that overlap: skipped (a run of the same analysis still in progress in this process)
export {
  AnalysisRunSkippedError,
  RUN_IN_PROGRESS_REASON,
  tryStartRun,
  wouldRunOverlap,
  isAnalysisRunning,
} from './services/AnalysisExecutionService';
export { DRY_RUN_INPUT_LIMITS } from './services/WorkflowExecutionService';
export { REPORT_LIMITS, DETAILED_REPORT_MAX_RUNS } from './services/AnalysisReportService';
export type { AnalysisRunState } from './services/AnalysisReportService';

// Run statistics kept per analysis, and the run health worked out from them (AnalysisHealthService)
export {
  RUN_STATS_RECENT,
  emptyRunStats,
  addRunToStats,
  encodeRunStats,
  decodeRunStats,
  runDurations,
} from './services/runStats';
export type { AnalysisRunStats, RunSample, RunDurations } from './services/runStats';
export { HEALTH_THRESHOLDS, diagnoseRunHealth, scheduleOf } from './services/runHealth';
export type {
  HealthProblem,
  HealthProblemCode,
  HealthSeverity,
  HealthState,
  HealthTrigger,
  HealthSchedule,
  HealthInput,
  HealthDiagnosis,
} from './services/runHealth';
export { buildHealthReport } from './services/AnalysisHealthService';
export type { IAnalysisHealth, IHealthReport, HealthCheckOptions } from './services/AnalysisHealthService';
export { createRunEffects, countRunEffects } from './algorithms/definitions/core';
export type { RunEffects } from './algorithms/definitions/core';

// Versions kept per analysis (AnalysisVersionService): one per save, to compare and to restore
export { default as AnalysisVersionService, versionConfigOf } from './services/AnalysisVersionService';
export type { RecordVersionOptions, RestoreVersionOptions } from './services/AnalysisVersionService';
export { diffAnalysisConfigs, isSameValue } from './services/versionDiff';
export type { AnalysisSaveOptions, AnalysisVersionRecorder } from './services/AnalysisFactoryService';
export type {
  AnalysisVersion,
  AnalysisVersionSummary,
  AnalysisVersionListing,
  AnalysisVersionOrigin,
  AnalysisVersionAnchor,
  AnalysisVersionDiff,
  AnalysisVersionComparison,
  AnalysisVersionRef,
  VersionChangeCounts,
  SettingChange,
  TriggerChange,
  BlockChange,
  BlockFieldChange,
} from './interfaces/IAnalysisVersion';

// Trigger types
export type {
  IResolvedTrigger,
  ICOVBindingResult,
  ICOVBindingSkip,
  ICOVBindingResolution,
} from './services/AnalysisTriggerService';
export { TRIGGER_TYPE } from './constants/analysisTrigger';

// Constants
export * from './constants/analysisContext';
export * from './constants/analysisNode';
export * from './constants/analysisAnchor';
export * from './constants/analysisExecutionWorkflow';
export * from './constants/analysisInput';
export * from './constants/analysisOutput';
export * from './constants/analysisReports';
export * from './constants/analysisVersions';
export * from './constants/analysisTrigger';
export * from './constants/analysisWorknodeResolver';
export * from './constants/analysisAlgorithm';
export * from './constants/analysisWorkflowBlock';

// Algorithms
export {
  ALGORITHM_DEFINITIONS,
  ALGORITHM_REGISTRY,
  ALGORITHMS,
  NUMBER_ALGORITHMS,
  NODE_ALGORITHMS,
  NODE_ATTRIBUTES_ALGORITHMS,
  FLOW_CONTROL_ALGORITHMS,
  REGISTER_ALGORITHMS,
  LIST_ALGORITHMS,
  BOOLEAN_ALGORITHMS,
  CONVERSION_ALGORITHMS,
  OBJECT_ALGORITHMS,
  STRING_ALGORITHMS,
  TIMESERIES_ALGORITHMS,
  HTTP_ALGORITHMS,
  TICKET_ALGORITHMS,
  EXCEL_ALGORITHMS,
  MAIL_ALGORITHMS,
  NETWORK_ALGORITHMS,
  NOTIFICATION_ALGORITHMS,
} from './algorithms/algorithms';
export { stepAlert, buildWebhookRequest, DEFAULT_ALERT_CATEGORY } from './algorithms/definitions/notification.algorithms';
export type { AlertState, AlertSettings, AlertStep, AlertEvent, WebhookRequest } from './algorithms/definitions/notification.algorithms';

export {
  AlgorithmDefinition,
  AlgorithmInputValue,
  AlgorithmParamValue,
  AlgorithmParams,
  AlgorithmParameters,
  AlgorithmResult,
  AlgorithmRunResult,
  AlgorithmRunContext,
  AlgorithmCost,
  AlgorithmCostLevel,
  BlockNote,
  ExecutionMetadata,
  ExecutionTriggerContext,
  PrimitiveValue,
  ReplayBehaviour,
  ReplayMode,
  ReplayWrite,
  ReplayJournal,
  ReplayExecution,
  DryRunBehaviour,
  DryRunWrite,
  DryRunJournal,
  DryRunExecution,
  RunStep,
  RunCache,
  createRunCache,
  createAlgorithm,
  replayBehaviourOf,
  isHeldBackInReplay,
  dryRunBehaviourOf,
  DEFAULT_TRACE_MAX_RUNS,
  AlgorithmRegistry,
} from './algorithms/definitions/core';

export { ALGORITHM_KEYWORDS } from './algorithms/definitions/keywords';

// The block catalog, ready to serve: user-facing categories (localized, ordered) and the
// algorithms of each. The api-server's /algorithms route is this, serialized.
export {
  ALGORITHM_CATEGORIES,
  getAlgorithmCatalog,
  getAlgorithmCategory,
} from './algorithms/catalog';
export type { IAlgorithmCatalog, IAlgorithmCategory, ICatalogAlgorithm } from './algorithms/catalog';

// Runtime capability probe: whether the installed documentation-service exposes the file API
// the file-backed Excel blocks need. Lets clients/organs report Excel availability without a
// branch fork (LOAD_EXCEL / SAVE_EXCEL_TO_NODE self-guard at runtime when it returns false).
export { docServiceSupportsFileApi } from './algorithms/definitions/excel.algorithms';

// Mail (SEND_MAIL): the SMTP account comes from the organ's environment; setMailSender lets an
// organ deliver another way, or a test capture the mails.
export { setMailSender } from './services/mailer';
export type { MailMessage, MailSendResult, MailSender } from './services/mailer';

// Algorithm metadata localization (i18n)
export {
  localizeAlgorithm,
  getLocaleTranslations,
  SUPPORTED_LOCALES,
} from './i18n/localize';
export type {
  Locale,
  IAlgorithmTranslation,
  LocaleTranslations,
  LocalizedAlgorithm,
} from './i18n/localize';

export default spinalAnalysisExecutionService;
