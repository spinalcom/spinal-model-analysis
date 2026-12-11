export {
  AlgorithmDefinition,
  AlgorithmInputValue,
  AlgorithmParamValue,
  AlgorithmParams,
  AlgorithmParameters,
  AlgorithmResult,
  AlgorithmRunResult,
  AlgorithmRunContext,
  ExecutionMetadata,
  ExecutionTriggerContext,
  PrimitiveValue,
  createAlgorithm,
  AlgorithmRegistry,
} from './definitions/core';

import { AlgorithmDefinition, AlgorithmRegistry } from './definitions/core';
import { NUMBER_ALGORITHMS } from './definitions/number.algorithms';
import { NODE_ALGORITHMS } from './definitions/node.algorithms';
import { NODE_ATTRIBUTES_ALGORITHMS } from './definitions/node.attributes.algorithms';
import { FLOW_CONTROL_ALGORITHMS } from './definitions/flow-control.algorithms';
import { REGISTER_ALGORITHMS } from './definitions/register.algorithms';
import { BOOLEAN_ALGORITHMS } from './definitions/boolean.algorithms';
import { CONVERSION_ALGORITHMS } from './definitions/conversion.algorithms';
import { OBJECT_ALGORITHMS } from './definitions/object.algorithms';
import { LIST_ALGORITHMS } from './definitions/list.algorithms';
import { TIMESERIES_ALGORITHMS } from './definitions/timeseries.algorithms';
import { HTTP_ALGORITHMS } from './definitions/http.algorithms';
import { STRING_ALGORITHMS } from './definitions/string.algorithms';
import { TICKET_ALGORITHMS } from './definitions/ticket.algorithms';
import { EXCEL_ALGORITHMS } from './definitions/excel.algorithms';
import { MAIL_ALGORITHMS } from './definitions/mail.algorithms';
import { NETWORK_ALGORITHMS } from './definitions/network.algorithms';
import { PREDICTIVE_ALGORITHMS } from './definitions/predictive.algorithms';
import { IPMVP_ALGORITHMS } from './definitions/ipmvp.algorithms';
import { NOTIFICATION_ALGORITHMS } from './definitions/notification.algorithms';
import { MACRO_ALGORITHMS } from './definitions/macro.algorithms';

export {
  NUMBER_ALGORITHMS,
  NODE_ALGORITHMS,
  NODE_ATTRIBUTES_ALGORITHMS,
  FLOW_CONTROL_ALGORITHMS,
  REGISTER_ALGORITHMS,
  BOOLEAN_ALGORITHMS,
  CONVERSION_ALGORITHMS,
  OBJECT_ALGORITHMS,
  LIST_ALGORITHMS,
  TIMESERIES_ALGORITHMS,
  HTTP_ALGORITHMS,
  STRING_ALGORITHMS,
  TICKET_ALGORITHMS,
  EXCEL_ALGORITHMS,
  MAIL_ALGORITHMS,
  NETWORK_ALGORITHMS,
  PREDICTIVE_ALGORITHMS,
  IPMVP_ALGORITHMS,
  NOTIFICATION_ALGORITHMS,
  MACRO_ALGORITHMS,
};

export const ALGORITHM_DEFINITIONS: AlgorithmDefinition[] = [
  ...NUMBER_ALGORITHMS,
  ...NODE_ALGORITHMS,
  ...NODE_ATTRIBUTES_ALGORITHMS,
  ...FLOW_CONTROL_ALGORITHMS,
  ...REGISTER_ALGORITHMS,
  ...BOOLEAN_ALGORITHMS,
  ...CONVERSION_ALGORITHMS,
  ...OBJECT_ALGORITHMS,
  ...LIST_ALGORITHMS,
  ...TIMESERIES_ALGORITHMS,
  ...PREDICTIVE_ALGORITHMS,
  ...IPMVP_ALGORITHMS,
  ...HTTP_ALGORITHMS,
  ...STRING_ALGORITHMS,
  ...TICKET_ALGORITHMS,
  ...EXCEL_ALGORITHMS,
  ...MAIL_ALGORITHMS,
  ...NETWORK_ALGORITHMS,
  ...NOTIFICATION_ALGORITHMS,
  ...MACRO_ALGORITHMS,
];

export const ALGORITHM_REGISTRY = new AlgorithmRegistry(
  ALGORITHM_DEFINITIONS
);

export const ALGORITHMS = ALGORITHM_REGISTRY.toObject();
