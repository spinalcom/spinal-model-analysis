"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NETWORK_ALGORITHMS = void 0;
const child_process_1 = require("child_process");
const net = require("net");
const core_1 = require("./core");
const utils_1 = require("../../services/utils");
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_ATTEMPTS = 3;
const MAX_TIMEOUT_MS = 60000;
const MAX_ATTEMPTS = 10;
// An IP address or a host name: no spaces, and no leading "-" the ping command would read as an option.
const HOST_RE = /^(?!-)[A-Za-z0-9._:%-]{1,253}$/;
/** A whole-number parameter: the fallback when empty, else a value in [min, max]. */
const integerParam = (raw, name, min, max, fallback) => {
    if (raw === undefined || raw === null || String(raw).trim() === '')
        return fallback;
    const value = Number(String(raw).trim());
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`PING: "${name}" must be a whole number from ${min} to ${max}, got ${JSON.stringify(raw)}`);
    }
    return value;
};
/** One TCP connection attempt: null when the port accepts it, else why it failed. */
const tcpAttempt = (host, port, timeoutMs) => new Promise((resolve) => {
    let settled = false;
    const socket = net.connect({ host, port });
    const finish = (failure) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(failure);
    };
    const timer = setTimeout(() => finish(`no answer within ${timeoutMs} ms`), timeoutMs);
    socket.on('connect', () => finish(null));
    socket.on('error', (error) => finish(error.message));
});
/**
 * One ICMP echo through the system's ping command (Node has no ICMP of its own): null when the
 * host answers, else why not. -c 1 -W <seconds> reads the same with iputils and BusyBox.
 */
const icmpAttempt = (host, timeoutMs) => new Promise((resolve) => {
    const waitSeconds = Math.max(1, Math.ceil(timeoutMs / 1000));
    const noAnswer = `no answer within ${waitSeconds} s`;
    (0, child_process_1.execFile)('ping', ['-c', '1', '-W', String(waitSeconds), host], 
    // the margin covers resolving a host name, which -W does not bound; C locale for readable reasons
    { timeout: waitSeconds * 1000 + 5000, env: Object.assign(Object.assign({}, process.env), { LC_ALL: 'C' }) }, (error, stdout, stderr) => {
        var _a;
        if (!error)
            return resolve(null);
        if (error.code === 'ENOENT')
            return resolve('there is no "ping" command');
        if (error.killed)
            return resolve(noAnswer);
        const lines = `${stderr}\n${stdout}`.split('\n').map((line) => line.trim()).filter(Boolean);
        resolve((_a = lines.pop()) !== null && _a !== void 0 ? _a : noAnswer);
    });
});
exports.NETWORK_ALGORITHMS = [
    (0, core_1.createAlgorithm)({
        name: 'PING',
        replay: 'external',
        // It only checks a machine answers: an execution that writes nothing still runs it.
        dryRun: 'run',
        description: 'Checks that a machine answers on the network, seen from the machine the analytic runs on (the analysis ' +
            'organ): returns true if it answers, false if not. An unreachable host is a result, not an error, so an IF ' +
            'can turn it into an alert (e.g. SEND_MAIL). Without "port", an ICMP ping (the organ\'s machine needs the ' +
            'ping command); with a port, a TCP connection to that port (e.g. 22, 443 or 502) — for hosts or VPNs that ' +
            'block ping. Each attempt waits up to "timeoutMs"; the host counts as unreachable only when every attempt ' +
            'fails, so one lost packet does not raise an alert. The block fails only when the check cannot be made: ' +
            'no host, a bad port, or a ping command that does not work.',
        inputs: [
            { name: 'host', types: ['string'], description: 'Optional dynamic host; when wired, it overrides the "host" parameter.', required: false },
        ],
        outputType: 'boolean',
        parameters: [
            { name: 'host', type: 'string', description: 'IP address or host name to check, e.g. "10.8.0.1" (unless the host input is wired).', required: false },
            { name: 'port', type: 'number', description: 'TCP port to connect to, e.g. 443. Leave empty for an ICMP ping.', required: false },
            { name: 'timeoutMs', type: 'number', description: `How long each attempt waits for an answer, in milliseconds (default ${DEFAULT_TIMEOUT_MS}; whole seconds for a ping).`, default: DEFAULT_TIMEOUT_MS, required: false },
            { name: 'attempts', type: 'number', description: `Attempts before the host counts as unreachable (default ${DEFAULT_ATTEMPTS}, at most ${MAX_ATTEMPTS}).`, default: DEFAULT_ATTEMPTS, required: false },
        ],
        run: (input, params) => __awaiter(void 0, void 0, void 0, function* () {
            const rawHost = typeof input === 'string' && input.trim() !== '' ? input : params === null || params === void 0 ? void 0 : params.host;
            const host = typeof rawHost === 'string' ? rawHost.trim() : '';
            if (!host)
                throw new Error('PING needs a host: set the "host" parameter or wire the host input');
            if (!HOST_RE.test(host))
                throw new Error(`PING: ${JSON.stringify(host)} is not an IP address or a host name`);
            const port = integerParam(params === null || params === void 0 ? void 0 : params.port, 'port', 1, 65535);
            const timeoutMs = integerParam(params === null || params === void 0 ? void 0 : params.timeoutMs, 'timeoutMs', 100, MAX_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
            const attempts = integerParam(params === null || params === void 0 ? void 0 : params.attempts, 'attempts', 1, MAX_ATTEMPTS, DEFAULT_ATTEMPTS);
            const target = port === undefined ? host : `${host}:${port}`;
            let failure = null;
            for (let attempt = 0; attempt < attempts; attempt += 1) {
                failure = port === undefined ? yield icmpAttempt(host, timeoutMs) : yield tcpAttempt(host, port, timeoutMs);
                if (failure === null)
                    return true;
            }
            // Before reporting the host down, make sure ping itself works here: a missing command or a
            // forbidden ICMP socket would otherwise read as an outage on every run.
            if (port === undefined) {
                const loopback = yield icmpAttempt('127.0.0.1', 1000);
                if (loopback !== null) {
                    throw new Error(`PING: the ping command does not work on the machine the analytic runs on (${loopback}), ` +
                        `so ${host} cannot be checked — set "port" to check a TCP port instead`);
                }
            }
            (0, utils_1.logMessage)(`[PING] ${target} unreachable after ${attempts} attempt(s): ${failure}`);
            return false;
        }),
    }),
];
//# sourceMappingURL=network.algorithms.js.map