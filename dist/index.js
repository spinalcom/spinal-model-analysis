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
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VERSION = exports.ALGORITHMS = exports.algos = exports.isGChatOrganCardResult = exports.isGChatMessageResult = exports.isResultSuccess = exports.CONSTANTS = exports.TrackingMethodModel = exports.AnalyticModel = exports.spinalAnalyticOutputManagerService = exports.spinalAnalyticInputManagerService = exports.spinalAnalyticNodeManagerService = exports.spinalAnalyticExecutionService = void 0;
const AnalyticModel_1 = require("./models/AnalyticModel");
Object.defineProperty(exports, "AnalyticModel", { enumerable: true, get: function () { return AnalyticModel_1.AnalyticModel; } });
const TrackingMethodModel_1 = require("./models/TrackingMethodModel");
Object.defineProperty(exports, "TrackingMethodModel", { enumerable: true, get: function () { return TrackingMethodModel_1.TrackingMethodModel; } });
const version_1 = require("./version");
Object.defineProperty(exports, "VERSION", { enumerable: true, get: function () { return version_1.VERSION; } });
const IAnalyticResult_1 = require("./interfaces/IAnalyticResult");
Object.defineProperty(exports, "isResultSuccess", { enumerable: true, get: function () { return IAnalyticResult_1.isResultSuccess; } });
Object.defineProperty(exports, "isGChatMessageResult", { enumerable: true, get: function () { return IAnalyticResult_1.isGChatMessageResult; } });
Object.defineProperty(exports, "isGChatOrganCardResult", { enumerable: true, get: function () { return IAnalyticResult_1.isGChatOrganCardResult; } });
const CONSTANTS = __importStar(require("./constants"));
exports.CONSTANTS = CONSTANTS;
const algos = __importStar(require("./algorithms/algorithms"));
exports.algos = algos;
const algorithms_1 = require("./algorithms/algorithms");
Object.defineProperty(exports, "ALGORITHMS", { enumerable: true, get: function () { return algorithms_1.ALGORITHMS; } });
const AnalyticExecutionManagerService_1 = __importDefault(require("./services/AnalyticExecutionManagerService"));
const AnalyticNodeManagerService_1 = __importDefault(require("./services/AnalyticNodeManagerService"));
const AnalyticInputManagerService_1 = __importDefault(require("./services/AnalyticInputManagerService"));
const AnalyticOutputManagerService_1 = __importDefault(require("./services/AnalyticOutputManagerService"));
const spinalAnalyticNodeManagerService = new AnalyticNodeManagerService_1.default();
exports.spinalAnalyticNodeManagerService = spinalAnalyticNodeManagerService;
const spinalAnalyticInputManagerService = new AnalyticInputManagerService_1.default(spinalAnalyticNodeManagerService);
exports.spinalAnalyticInputManagerService = spinalAnalyticInputManagerService;
const spinalAnalyticOutputManagerService = new AnalyticOutputManagerService_1.default(spinalAnalyticNodeManagerService, spinalAnalyticInputManagerService);
exports.spinalAnalyticOutputManagerService = spinalAnalyticOutputManagerService;
const spinalAnalyticExecutionService = new AnalyticExecutionManagerService_1.default(spinalAnalyticNodeManagerService, spinalAnalyticInputManagerService, spinalAnalyticOutputManagerService);
exports.spinalAnalyticExecutionService = spinalAnalyticExecutionService;
exports.default = spinalAnalyticExecutionService;
//# sourceMappingURL=index.js.map