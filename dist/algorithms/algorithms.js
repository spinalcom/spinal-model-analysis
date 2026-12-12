"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALGORITHMS = exports.ALGORITHM_REGISTRY = exports.ALGORITHM_DEFINITIONS = exports.MACRO_ALGORITHMS = exports.NOTIFICATION_ALGORITHMS = exports.IPMVP_ALGORITHMS = exports.PREDICTIVE_ALGORITHMS = exports.NETWORK_ALGORITHMS = exports.MAIL_ALGORITHMS = exports.EXCEL_ALGORITHMS = exports.TICKET_ALGORITHMS = exports.STRING_ALGORITHMS = exports.HTTP_ALGORITHMS = exports.TIMESERIES_ALGORITHMS = exports.LIST_ALGORITHMS = exports.OBJECT_ALGORITHMS = exports.CONVERSION_ALGORITHMS = exports.BOOLEAN_ALGORITHMS = exports.REGISTER_ALGORITHMS = exports.FLOW_CONTROL_ALGORITHMS = exports.NODE_ATTRIBUTES_ALGORITHMS = exports.NODE_ALGORITHMS = exports.NUMBER_ALGORITHMS = exports.AlgorithmRegistry = exports.createAlgorithm = void 0;
var core_1 = require("./definitions/core");
Object.defineProperty(exports, "createAlgorithm", { enumerable: true, get: function () { return core_1.createAlgorithm; } });
Object.defineProperty(exports, "AlgorithmRegistry", { enumerable: true, get: function () { return core_1.AlgorithmRegistry; } });
const core_2 = require("./definitions/core");
const number_algorithms_1 = require("./definitions/number.algorithms");
Object.defineProperty(exports, "NUMBER_ALGORITHMS", { enumerable: true, get: function () { return number_algorithms_1.NUMBER_ALGORITHMS; } });
const node_algorithms_1 = require("./definitions/node.algorithms");
Object.defineProperty(exports, "NODE_ALGORITHMS", { enumerable: true, get: function () { return node_algorithms_1.NODE_ALGORITHMS; } });
const node_attributes_algorithms_1 = require("./definitions/node.attributes.algorithms");
Object.defineProperty(exports, "NODE_ATTRIBUTES_ALGORITHMS", { enumerable: true, get: function () { return node_attributes_algorithms_1.NODE_ATTRIBUTES_ALGORITHMS; } });
const flow_control_algorithms_1 = require("./definitions/flow-control.algorithms");
Object.defineProperty(exports, "FLOW_CONTROL_ALGORITHMS", { enumerable: true, get: function () { return flow_control_algorithms_1.FLOW_CONTROL_ALGORITHMS; } });
const register_algorithms_1 = require("./definitions/register.algorithms");
Object.defineProperty(exports, "REGISTER_ALGORITHMS", { enumerable: true, get: function () { return register_algorithms_1.REGISTER_ALGORITHMS; } });
const boolean_algorithms_1 = require("./definitions/boolean.algorithms");
Object.defineProperty(exports, "BOOLEAN_ALGORITHMS", { enumerable: true, get: function () { return boolean_algorithms_1.BOOLEAN_ALGORITHMS; } });
const conversion_algorithms_1 = require("./definitions/conversion.algorithms");
Object.defineProperty(exports, "CONVERSION_ALGORITHMS", { enumerable: true, get: function () { return conversion_algorithms_1.CONVERSION_ALGORITHMS; } });
const object_algorithms_1 = require("./definitions/object.algorithms");
Object.defineProperty(exports, "OBJECT_ALGORITHMS", { enumerable: true, get: function () { return object_algorithms_1.OBJECT_ALGORITHMS; } });
const list_algorithms_1 = require("./definitions/list.algorithms");
Object.defineProperty(exports, "LIST_ALGORITHMS", { enumerable: true, get: function () { return list_algorithms_1.LIST_ALGORITHMS; } });
const timeseries_algorithms_1 = require("./definitions/timeseries.algorithms");
Object.defineProperty(exports, "TIMESERIES_ALGORITHMS", { enumerable: true, get: function () { return timeseries_algorithms_1.TIMESERIES_ALGORITHMS; } });
const http_algorithms_1 = require("./definitions/http.algorithms");
Object.defineProperty(exports, "HTTP_ALGORITHMS", { enumerable: true, get: function () { return http_algorithms_1.HTTP_ALGORITHMS; } });
const string_algorithms_1 = require("./definitions/string.algorithms");
Object.defineProperty(exports, "STRING_ALGORITHMS", { enumerable: true, get: function () { return string_algorithms_1.STRING_ALGORITHMS; } });
const ticket_algorithms_1 = require("./definitions/ticket.algorithms");
Object.defineProperty(exports, "TICKET_ALGORITHMS", { enumerable: true, get: function () { return ticket_algorithms_1.TICKET_ALGORITHMS; } });
const excel_algorithms_1 = require("./definitions/excel.algorithms");
Object.defineProperty(exports, "EXCEL_ALGORITHMS", { enumerable: true, get: function () { return excel_algorithms_1.EXCEL_ALGORITHMS; } });
const mail_algorithms_1 = require("./definitions/mail.algorithms");
Object.defineProperty(exports, "MAIL_ALGORITHMS", { enumerable: true, get: function () { return mail_algorithms_1.MAIL_ALGORITHMS; } });
const network_algorithms_1 = require("./definitions/network.algorithms");
Object.defineProperty(exports, "NETWORK_ALGORITHMS", { enumerable: true, get: function () { return network_algorithms_1.NETWORK_ALGORITHMS; } });
const predictive_algorithms_1 = require("./definitions/predictive.algorithms");
Object.defineProperty(exports, "PREDICTIVE_ALGORITHMS", { enumerable: true, get: function () { return predictive_algorithms_1.PREDICTIVE_ALGORITHMS; } });
const ipmvp_algorithms_1 = require("./definitions/ipmvp.algorithms");
Object.defineProperty(exports, "IPMVP_ALGORITHMS", { enumerable: true, get: function () { return ipmvp_algorithms_1.IPMVP_ALGORITHMS; } });
const notification_algorithms_1 = require("./definitions/notification.algorithms");
Object.defineProperty(exports, "NOTIFICATION_ALGORITHMS", { enumerable: true, get: function () { return notification_algorithms_1.NOTIFICATION_ALGORITHMS; } });
const macro_algorithms_1 = require("./definitions/macro.algorithms");
Object.defineProperty(exports, "MACRO_ALGORITHMS", { enumerable: true, get: function () { return macro_algorithms_1.MACRO_ALGORITHMS; } });
exports.ALGORITHM_DEFINITIONS = [
    ...number_algorithms_1.NUMBER_ALGORITHMS,
    ...node_algorithms_1.NODE_ALGORITHMS,
    ...node_attributes_algorithms_1.NODE_ATTRIBUTES_ALGORITHMS,
    ...flow_control_algorithms_1.FLOW_CONTROL_ALGORITHMS,
    ...register_algorithms_1.REGISTER_ALGORITHMS,
    ...boolean_algorithms_1.BOOLEAN_ALGORITHMS,
    ...conversion_algorithms_1.CONVERSION_ALGORITHMS,
    ...object_algorithms_1.OBJECT_ALGORITHMS,
    ...list_algorithms_1.LIST_ALGORITHMS,
    ...timeseries_algorithms_1.TIMESERIES_ALGORITHMS,
    ...predictive_algorithms_1.PREDICTIVE_ALGORITHMS,
    ...ipmvp_algorithms_1.IPMVP_ALGORITHMS,
    ...http_algorithms_1.HTTP_ALGORITHMS,
    ...string_algorithms_1.STRING_ALGORITHMS,
    ...ticket_algorithms_1.TICKET_ALGORITHMS,
    ...excel_algorithms_1.EXCEL_ALGORITHMS,
    ...mail_algorithms_1.MAIL_ALGORITHMS,
    ...network_algorithms_1.NETWORK_ALGORITHMS,
    ...notification_algorithms_1.NOTIFICATION_ALGORITHMS,
    ...macro_algorithms_1.MACRO_ALGORITHMS,
];
exports.ALGORITHM_REGISTRY = new core_2.AlgorithmRegistry(exports.ALGORITHM_DEFINITIONS);
exports.ALGORITHMS = exports.ALGORITHM_REGISTRY.toObject();
//# sourceMappingURL=algorithms.js.map