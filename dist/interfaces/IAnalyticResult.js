"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isResultSuccess = isResultSuccess;
exports.isGChatMessageResult = isGChatMessageResult;
exports.isGChatOrganCardResult = isGChatOrganCardResult;
const constants_1 = require("../constants");
function isResultSuccess(result) {
    return (result.success = true);
}
function isGChatMessageResult(result) {
    return result.resultType === constants_1.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE;
}
function isGChatOrganCardResult(result) {
    return result.resultType === constants_1.ANALYTIC_RESULT_TYPE.GCHAT_ORGAN_CARD;
}
//# sourceMappingURL=IAnalyticResult.js.map