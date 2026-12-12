import { LocaleTranslations } from './localize';

/**
 * English display labels for algorithms, keyed by the stable algorithm name.
 *
 * This bundle intentionally provides ONLY `label` (a human-friendly title). The
 * English `description`, input and parameter texts are canonical in the algorithm
 * definitions themselves, so they are NOT duplicated here — localizeAlgorithm falls
 * back to the definition for those, which keeps them from drifting. Add other locale
 * bundles (fr.ts, …) with full text; only English gets to lean on the definitions.
 */
export const EN: LocaleTranslations = {
  // ── number ──
  COPY_FIRST_NUMBER: { label: 'First Number' },
  SUM_NUMBERS: { label: 'Sum' },
  COMPACT_NUMBERS: { label: 'Compact Numbers' },
  SUBTRACT: { label: 'Subtract' },
  RANDOM_NUMBER: { label: 'Random Number' },
  CONSTANT_NUMBER: { label: 'Constant Number' },
  ADD_PARAM: { label: 'Add' },
  SUBTRACT_PARAM: { label: 'Subtract (by value)' },
  MULTIPLY_PARAM: { label: 'Multiply' },
  DIVIDE_PARAM: { label: 'Divide' },
  POLYNOMIAL: { label: 'Polynomial' },
  AVERAGE_NUMBERS: { label: 'Average' },
  MIN_NUMBERS: { label: 'Minimum' },
  MAX_NUMBERS: { label: 'Maximum' },
  ROUND: { label: 'Round' },
  ABS: { label: 'Absolute Value' },
  CLAMP: { label: 'Clamp' },

  // ── node ──
  FIRST_NODE: { label: 'First Node' },
  MERGE_NODES: { label: 'Merge Nodes' },
  GET_CONTEXT: { label: 'Get Context' },
  GET_NODE_SERVER_ID: { label: 'Node Server ID' },
  GET_NODE_BY_SERVER_ID: { label: 'Node by Server ID' },
  GET_NODE_INFO: { label: 'Node Info' },
  SET_NODE_INFO: { label: 'Set Node Info' },
  SET_NODE_INFO_PARAM: { label: 'Set Node Info (constant)' },
  GET_NODE_CHILDREN: { label: 'Node Children' },
  GET_NODE_PARENTS: { label: 'Node Parents' },
  FIND_IN_CONTEXT: { label: 'Find in Context' },
  GET_NODES_BY_PATH: { label: 'Follow a Path' },
  GET_NODE_CHILD: { label: 'Find Child Node' },
  GET_NODE_PARENT: { label: 'Find Parent Node' },
  FILTER_NODE: { label: 'Filter Nodes' },
  FIND_NODE: { label: 'Find Node' },
  ENDPOINT_NODE_CURRENT_VALUE: { label: 'Endpoint Current Value' },
  ENDPOINT_NODE_CURRENT_VALUE_MODEL: { label: 'Endpoint Current Value (Model)' },
  SET_ENDPOINT_VALUE: { label: 'Set Endpoint Value' },
  SET_ENDPOINT_VALUE_PARAM: { label: 'Set Endpoint Value (constant)' },
  CREATE_NODE: { label: 'Create Node' },
  LINK_NODES: { label: 'Link Nodes' },
  UNLINK_NODES: { label: 'Unlink Nodes' },
  SHARE_VALUE: { label: 'Share a Value' },

  // ── node attributes ──
  GET_ATTRIBUTE: { label: 'Get Attribute' },
  SET_ATTRIBUTE: { label: 'Set Attribute' },
  SET_ATTRIBUTE_PARAM: { label: 'Set Attribute (constant)' },
  GET_ALL_ATTRIBUTES: { label: 'Get All Attributes' },
  GET_ATTRIBUTE_MODEL: { label: 'Get Attribute (Model)' },
  GET_ALL_ATTRIBUTE_MODELS: { label: 'Get All Attributes (Models)' },

  // ── flow control ──
  DELAY: { label: 'Delay' },
  IF: { label: 'If / Else' },
  LOG: { label: 'Log' },

  // ── register / execution context ──
  CURRENT_NODE: { label: 'Current Work Node' },
  GET_EXECUTION_REFERENCE_TIME: { label: 'Execution Reference Time' },
  GET_CURRENT_DATE: { label: 'Current Date' },
  GET_EXECUTION_TRIGGER_TYPE: { label: 'Trigger Type' },
  GET_EXECUTION_TRIGGER_ID: { label: 'Trigger ID' },
  GET_EXECUTION_TRIGGER_BLOCK: { label: 'Trigger Block' },
  GET_EXECUTION_TRIGGER_INPUT_REGISTER: { label: 'Trigger Input Register' },
  GET_EXECUTION_TRIGGER_THRESHOLD: { label: 'Trigger Threshold' },
  SET_INPUT_REGISTER: { label: 'Set Input Register' },
  FETCH_INPUT_REGISTER: { label: 'Fetch Input Register' },
  ELEMENT: { label: 'Element' },
  FOREACH: { label: 'For Each' },
  FILTER: { label: 'Filter' },

  // ── boolean ──
  GREATER_THAN: { label: 'Greater Than' },
  LESS_THAN: { label: 'Less Than' },
  BETWEEN: { label: 'Between' },
  NOT_BETWEEN: { label: 'Not Between' },
  DIFFERENCE_THRESHOLD: { label: 'Difference Exceeds' },
  AND: { label: 'And' },
  OR: { label: 'Or' },
  NOT: { label: 'Not' },
  EXISTS: { label: 'Exists' },
  EQUALS: { label: 'Equals' },
  EQUALS_PARAM: { label: 'Equals (value)' },
  MATCHES_REGEX: { label: 'Matches Regex' },

  // ── conversion ──
  PARSE_NUMBER: { label: 'Parse Number' },
  BOOLEAN_TO_NUMBER: { label: 'Boolean to Number' },
  NUMBER_TO_BOOLEAN: { label: 'Number to Boolean' },

  // ── object ──
  CREATE_OBJECT: { label: 'Create Object' },
  GET_PROPERTY: { label: 'Get Property' },
  SET_PROPERTY: { label: 'Set Property' },
  SET_PROPERTY_DYNAMIC: { label: 'Set Property (dynamic)' },
  DELETE_PROPERTY: { label: 'Delete Property' },
  MERGE_OBJECTS: { label: 'Merge Objects' },
  HAS_PROPERTY: { label: 'Has Property' },
  GET_KEYS: { label: 'Get Keys' },

  // ── list ──
  CREATE_LIST: { label: 'Create List' },
  LIST_PUSH: { label: 'List Push' },
  LIST_PUSH_PARAM: { label: 'List Push (constant)' },
  LIST_POP: { label: 'List Pop' },
  LIST_SHIFT: { label: 'List Shift' },
  LIST_UNSHIFT: { label: 'List Unshift' },
  LIST_CONCAT: { label: 'List Concat' },
  LIST_GET: { label: 'List Get' },
  LIST_LENGTH: { label: 'List Length' },
  COUNT: { label: 'Count' },
  LIST_INCLUDES: { label: 'List Includes' },
  LIST_INDEX_OF: { label: 'List Index Of' },
  LIST_SLICE: { label: 'List Slice' },
  LIST_REVERSE: { label: 'List Reverse' },
  LIST_FLATTEN: { label: 'List Flatten' },
  LIST_UNIQUE: { label: 'List Unique' },

  // ── timeseries ──
  GET_ENDPOINT_TIMESERIES: { label: 'Endpoint Timeseries' },
  TIMESERIES_FIRST: { label: 'Timeseries First' },
  TIMESERIES_LAST: { label: 'Timeseries Last' },
  TIMESERIES_DELTA: { label: 'Timeseries Delta' },
  TIMESERIES_TIME_WEIGHTED_AVERAGE: { label: 'Time-Weighted Average' },
  TIMESERIES_MIN: { label: 'Timeseries Min' },
  TIMESERIES_MAX: { label: 'Timeseries Max' },
  TIMESERIES_AVERAGE: { label: 'Timeseries Average' },
  TIMESERIES_SUM: { label: 'Timeseries Sum' },
  TIMESERIES_COUNT: { label: 'Timeseries Count' },
  PUSH_ENDPOINT_VALUE: { label: 'Push Endpoint Value' },
  INSERT_TIMESERIES: { label: 'Insert Timeseries' },
  TIMESERIES_RESAMPLE: { label: 'Resample Timeseries' },

  // ── predictive maintenance ──
  TIMESERIES_TREND: { label: 'Trend' },
  TIMESERIES_FORECAST: { label: 'Forecast' },
  TIMESERIES_TIME_TO_THRESHOLD: { label: 'Time Before Limit' },
  TIMESERIES_ANOMALY_SCORE: { label: 'Anomaly Score (window)' },
  LOAD_PREDICTIVE_MODEL: { label: 'Load Model' },
  SAVE_PREDICTIVE_MODEL: { label: 'Save Model' },
  LEARN_BASELINE: { label: 'Learn Normal Behaviour' },
  LEARN_REGRESSION: { label: 'Learn Expected Behaviour' },
  MODEL_ANOMALY_SCORE: { label: 'Anomaly Score (model)' },
  MODEL_EXPECTED_VALUE: { label: 'Expected Value (model)' },

  // ── energy & IPMVP ──
  TIMESERIES_CONSUMPTION: { label: 'Energy per Interval' },
  TIMESERIES_DEGREE_DAYS: { label: 'Degree-Days' },
  TIMESERIES_DAY_TYPE: { label: 'Working Day' },
  IPMVP_LEARN_BASELINE: { label: 'Learn Baseline (IPMVP)' },
  IPMVP_BASELINE_STATISTICS: { label: 'Baseline Statistics (IPMVP)' },
  IPMVP_ADJUSTED_BASELINE: { label: 'Adjusted Baseline (IPMVP)' },
  IPMVP_TRACK_SAVINGS: { label: 'Track Savings (IPMVP)' },
  IPMVP_SAVINGS: { label: 'Savings (IPMVP)' },
  ALERT_DEBOUNCE: { label: 'Alert debounce' },
  ALERT_STATE: { label: 'Alert state' },
  SEND_WEBHOOK: { label: 'Send webhook' },
  GENERATE_TIMESTAMPS: { label: 'Generate Timestamps' },
  TIMESERIES_FILTER_RANGE: { label: 'Filter Timeseries by Range' },
  TIMESERIES_DESPIKE: { label: 'Despike Timeseries' },

  // ── http ──
  CURL_REQUEST: { label: 'cURL Request' },
  PING: { label: 'Ping' },

  // ── string ──
  FORMAT_STRING: { label: 'Format String' },

  // ── ticket ──
  CREATE_TICKET: { label: 'Create Ticket' },
  GET_TICKETS_FROM_NODE: { label: 'Get Node Tickets' },
  MOVE_TICKET_TO_NEXT_STEP: { label: 'Move Ticket to Next Step' },

  // ── mail ──
  SEND_MAIL: { label: 'Send Mail' },

  // ── excel ──
  LOAD_EXCEL: { label: 'Load Excel' },
  GET_EXCEL_VARIABLES: { label: 'Get Excel Variables' },
  GET_EXCEL_SHEETS: { label: 'Get Excel Sheets' },
  GET_EXCEL_CELL: { label: 'Get Excel Cell' },
  GET_EXCEL_COLUMN: { label: 'Get Excel Column' },
  GET_EXCEL_RANGE: { label: 'Get Excel Range' },
  GET_EXCEL_ROWS: { label: 'Get Excel Rows' },
  COLUMNS_TO_TIMESERIES: { label: 'Columns to Timeseries' },
  SET_EXCEL_VARIABLES: { label: 'Fill Excel Variables' },
  SET_EXCEL_CELLS: { label: 'Set Excel Cells' },
  SET_EXCEL_RANGE: { label: 'Fill Excel Range' },
  SET_EXCEL_COMMENTS: { label: 'Set Excel Comments' },
  ADD_EXCEL_SHEET: { label: 'Add Excel Sheet' },
  RENAME_EXCEL_SHEET: { label: 'Rename Excel Sheet' },
  DELETE_EXCEL_SHEET: { label: 'Delete Excel Sheet' },
  SAVE_EXCEL_TO_NODE: { label: 'Save Excel to Node' },
  EXCEL_TO_BASE64: { label: 'Excel to Base64' },

  // ── macros ──
  MACRO: { label: 'Macro' },
  MACRO_INPUT: { label: 'Macro Input' },
  MACRO_PARAMETER: { label: 'Macro Parameter' },
};
