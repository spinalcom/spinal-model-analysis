"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/* eslint-disable @typescript-eslint/no-explicit-any */
const axios_1 = __importDefault(require("axios"));
const qs_1 = require("qs");
class TwilioManagerService {
    constructor(accountSid, authToken, fromNumber) {
        this.twilioAccountSid = accountSid;
        this.twilioAuthToken = authToken;
        this.twilioFromNumber = fromNumber;
    }
    async sendMessage(message, toNumber, entityName) {
        const url = `https://api.twilio.com/2010-04-01/Accounts/${this.twilioAccountSid}/Messages.json`;
        const data = {
            Body: `Analytic on ${entityName} triggered with the following message : ${message}`,
            From: this.twilioFromNumber,
            To: toNumber,
        };
        const config = {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            auth: {
                username: this.twilioAccountSid,
                password: this.twilioAuthToken,
            },
            data: (0, qs_1.stringify)(data),
            url,
        };
        const axiosResult = await (0, axios_1.default)(config);
        return axiosResult;
    }
}
exports.default = TwilioManagerService;
//# sourceMappingURL=AnalyticTwilioManagerService.js.map