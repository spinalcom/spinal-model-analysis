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
exports.buildWebhookRequest = exports.NOTIFICATION_ALGORITHMS = exports.stepAlert = exports.DEFAULT_ALERT_CATEGORY = void 0;
/* eslint-disable @typescript-eslint/no-explicit-any */
const axios_1 = require("axios");
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const core_1 = require("./core");
const concurrency_1 = require("../../services/concurrency");
const utils_1 = require("../../services/utils");
const learning_1 = require("./learning");
/**
 * Alerts that notify once, not at every run.
 *
 * An analytic runs on its trigger — every 5 minutes, say. A condition that stays true would
 * create a ticket, send a mail or call a webhook at every run. ALERT_DEBOUNCE keeps, for each
 * node and alert, whether the alert is raised, and says when to notify: when it is raised (after
 * N runs in a row with the condition true), when it clears (optional), and as a reminder while it
 * lasts (optional). A cooldown keeps a flapping condition from notifying again too soon.
 *
 * The state is a small JSON in an attribute of the node (category « Alertes analytiques », one
 * attribute per alert), written only when it changes: a condition that stays the same writes
 * nothing. A simulation or a dry run computes the answer from the stored state and writes
 * nothing; a replay does not run the block (it would replay alerts of the past).
 *
 * SEND_WEBHOOK sends the notification to a chat (Teams, Slack, Mattermost, Google Chat — a
 * {"text": …} message) or to any service taking JSON.
 */
const isSpinalNode = (value) => Boolean(value) && typeof value === 'object' && typeof value.getId === 'function';
exports.DEFAULT_ALERT_CATEGORY = 'Alertes analytiques';
const EMPTY_STATE = {
    v: 1,
    active: false,
    since: null,
    trueRuns: 0,
    falseRuns: 0,
    notified: false,
    lastNotified: null,
    lastEvent: null,
};
/**
 * The alert after one run at `time` with the condition `condition`. Pure: the whole debounce
 * logic, tested on its own.
 */
function stepAlert(previous, condition, time, settings) {
    const state = Object.assign({}, (previous !== null && previous !== void 0 ? previous : EMPTY_STATE));
    if (condition) {
        state.trueRuns = Math.min(state.trueRuns + 1, settings.raiseAfter);
        state.falseRuns = 0;
    }
    else {
        state.falseRuns = Math.min(state.falseRuns + 1, settings.clearAfter);
        state.trueRuns = 0;
    }
    const coolingDown = () => settings.cooldownMs > 0 && state.lastNotified !== null && time - state.lastNotified < settings.cooldownMs;
    let event = null;
    let postponed;
    if (!state.active && condition && state.trueRuns >= settings.raiseAfter) {
        state.active = true;
        state.since = time;
        state.notified = false;
        if (coolingDown())
            postponed = 'cooldown';
        else
            event = 'raised';
    }
    else if (state.active && !condition && state.falseRuns >= settings.clearAfter) {
        // A clear is notified only when its raise was: no « fin d'alerte » for an alert no one heard of.
        const wasNotified = state.notified;
        state.active = false;
        state.since = time;
        state.notified = false;
        if (settings.notifyOnClear && wasNotified)
            event = 'cleared';
    }
    else if (state.active && !state.notified) {
        // A raise the cooldown postponed: notified once the cooldown is over, if the alert still holds.
        if (coolingDown())
            postponed = 'cooldown';
        else
            event = 'raised';
    }
    else if (state.active && condition && settings.repeatMs > 0 && state.lastNotified !== null && time - state.lastNotified >= settings.repeatMs) {
        event = 'reminder';
    }
    if (event) {
        state.lastNotified = time;
        state.lastEvent = event;
        if (event !== 'cleared')
            state.notified = true;
    }
    return Object.assign({ state, event }, (postponed ? { postponed } : {}));
}
exports.stepAlert = stepAlert;
/** A condition as a boolean: true / false, "true" / "false", 1 / 0, a number (non-zero), null as false. */
function toCondition(value, name) {
    const raw = value && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value;
    if (raw === null || raw === undefined)
        return false;
    if (typeof raw === 'boolean')
        return raw;
    if (typeof raw === 'number' && Number.isFinite(raw))
        return raw !== 0;
    if (typeof raw === 'string') {
        const text = raw.trim().toLowerCase();
        if (text === 'true' || text === '1')
            return true;
        if (text === 'false' || text === '0' || text === '')
            return false;
    }
    throw new Error(`${name}: the condition must be true or false, got ${JSON.stringify(raw)}`);
}
function alertAttribute(params, name) {
    var _a, _b;
    const categoryName = String((_a = params === null || params === void 0 ? void 0 : params.categoryName) !== null && _a !== void 0 ? _a : '').trim() || exports.DEFAULT_ALERT_CATEGORY;
    const label = String((_b = params === null || params === void 0 ? void 0 : params.alertName) !== null && _b !== void 0 ? _b : '').trim();
    if (!label)
        throw new Error(`${name}: missing "alertName" — the name the alert's state is kept under`);
    return { categoryName, label };
}
function readState(text, label) {
    if (text === undefined || text === null || String(text).trim() === '')
        return null;
    try {
        const parsed = JSON.parse(String(text));
        if (parsed && typeof parsed === 'object' && parsed.v === 1 && typeof parsed.active === 'boolean') {
            return Object.assign(Object.assign({}, EMPTY_STATE), parsed);
        }
    }
    catch (_a) {
        // not JSON: below
    }
    throw new Error(`the attribute « ${label} » holds something else than an alert state: delete it to start again`);
}
function loadState(node, categoryName, label) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        let attribute = -1;
        try {
            attribute = yield spinal_env_viewer_plugin_documentation_service_1.attributeService.findOneAttributeInCategory(node, categoryName, label);
        }
        catch (_b) {
            // no such category yet
        }
        if (attribute === -1 || !attribute)
            return null;
        return readState((_a = attribute.value) === null || _a === void 0 ? void 0 : _a.get(), label);
    });
}
/**
 * The states ALERT_DEBOUNCE computed in an execution, so ALERT_STATE gives this run's — even in a
 * simulation, where nothing is stored. Keyed by the execution: nothing outlives it.
 */
const RUN_STATES = new WeakMap();
const stateKey = (node, categoryName, label) => `${node.getId().get()}|${categoryName}|${label}`;
const ALERT_STORE_PARAMS = [
    {
        name: 'alertName',
        type: 'string',
        description: 'The alert\'s name — its state is kept in an attribute of the node under this name, e.g. « Surchauffe ». Use the ' +
            'same name in ALERT_STATE; give each alert of a node its own.',
        required: true,
    },
    {
        name: 'categoryName',
        type: 'string',
        description: `The attribute category the alert states are kept in. Default « ${exports.DEFAULT_ALERT_CATEGORY} ».`,
        default: exports.DEFAULT_ALERT_CATEGORY,
        required: false,
    },
];
exports.NOTIFICATION_ALGORITHMS = [
    (0, core_1.createAlgorithm)({
        name: 'ALERT_DEBOUNCE',
        category: 'FLOW',
        // A replay would replay alerts of the past; a simulation computes without storing (below).
        replay: 'state',
        dryRun: 'run',
        description: 'Anti-bounce for alerts: says when to notify (true) instead of at every run while a condition holds. Wire the ' +
            'condition (true = the alert condition is met), then the node the alert is about (usually $node); put the ' +
            'output into an IF whose branch creates the ticket, sends the mail or calls the webhook. True when the alert is ' +
            'raised — after "raiseAfter" runs in a row with the condition true; when it clears — after "clearAfter" runs ' +
            'with it false, if "notifyOnClear"; and every "repeatEvery" while it lasts, if set. "cooldown" is the least ' +
            'time between two notifications: a condition that flaps notifies once, and a raise it postpones is notified ' +
            'when the cooldown is over, if the alert still holds. The state is kept in an attribute of the node (written ' +
            'only when it changes). A simulation computes from the stored state without storing anything; a replay does ' +
            'not run the block. ALERT_STATE gives the alert\'s state and what was notified, for the message.',
        inputs: [
            { name: 'condition', types: ['boolean'], description: 'Whether the alert condition is met at this run (e.g. from GREATER_THAN).', required: true },
            { name: 'node', types: ['SpinalNode'], description: 'The node the alert is about — its state is kept on it. Usually the work node ($node), or a FOREACH element.', required: true },
        ],
        outputType: 'boolean',
        parameters: [
            ...ALERT_STORE_PARAMS,
            { name: 'raiseAfter', type: 'number', description: 'Runs in a row with the condition true before the alert is raised (default 1: at once).', default: 1, required: false },
            { name: 'clearAfter', type: 'number', description: 'Runs in a row with the condition false before the alert clears (default 1).', default: 1, required: false },
            { name: 'notifyOnClear', type: 'boolean', description: 'Also true when the alert clears (default false) — ALERT_STATE says which.', default: false, required: false },
            { name: 'cooldown', type: 'string', description: 'Least time between two notifications of the alert, e.g. "1h" (default none).', required: false },
            { name: 'repeatEvery', type: 'string', description: 'While the alert lasts, notify again every so often, e.g. "1d" (default never).', required: false },
        ],
        keywords: ['anti-rebond', 'antirebond', 'debounce', 'hystérésis', 'hysteresis', 'alerte', 'alarme', 'alert', 'notification', 'une seule fois', 'once', 'changement d\'état', 'state change', 'cooldown', 'relance', 'rappel', 'reminder', 'flapping', 'ticket'],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _a, _b, _c;
            const name = 'ALERT_DEBOUNCE';
            if (!Array.isArray(input) || input.length < 2)
                throw new Error(`${name} expects 2 inputs: [condition, node]`);
            const [rawCondition, node] = input;
            if (!isSpinalNode(node))
                throw new Error(`${name}: the second input must be the node the alert is about`);
            const condition = toCondition(rawCondition, name);
            const { categoryName, label } = alertAttribute(params, name);
            const settings = {
                raiseAfter: Math.max(1, Math.floor((0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.raiseAfter, 'raiseAfter', 1))),
                clearAfter: Math.max(1, Math.floor((0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.clearAfter, 'clearAfter', 1))),
                notifyOnClear: (0, utils_1.resolveBooleanFlag)(params === null || params === void 0 ? void 0 : params.notifyOnClear, false),
                cooldownMs: isBlank(params === null || params === void 0 ? void 0 : params.cooldown) ? 0 : (0, learning_1.parseDuration)(params === null || params === void 0 ? void 0 : params.cooldown, 'cooldown'),
                repeatMs: isBlank(params === null || params === void 0 ? void 0 : params.repeatEvery) ? 0 : (0, learning_1.parseDuration)(params === null || params === void 0 ? void 0 : params.repeatEvery, 'repeatEvery'),
            };
            const time = (_b = (_a = context === null || context === void 0 ? void 0 : context.execution) === null || _a === void 0 ? void 0 : _a.referenceTime) !== null && _b !== void 0 ? _b : Date.now();
            const write = !((_c = context === null || context === void 0 ? void 0 : context.execution) === null || _c === void 0 ? void 0 : _c.dryRun);
            const step = yield (0, concurrency_1.withKeyLock)(`alert|${stateKey(node, categoryName, label)}`, () => __awaiter(void 0, void 0, void 0, function* () {
                const previous = yield loadState(node, categoryName, label);
                const next = stepAlert(previous, condition, time, settings);
                if (write && JSON.stringify(next.state) !== JSON.stringify(previous)) {
                    yield spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(node, categoryName, { [label]: JSON.stringify(next.state) });
                }
                return next;
            }));
            if (context === null || context === void 0 ? void 0 : context.execution) {
                let states = RUN_STATES.get(context.execution);
                if (!states)
                    RUN_STATES.set(context.execution, (states = new Map()));
                states.set(stateKey(node, categoryName, label), step);
            }
            return step.event !== null;
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'ALERT_STATE',
        category: 'FLOW',
        replay: 'present',
        description: 'The state of an alert kept by ALERT_DEBOUNCE, for the notification\'s text: { active, since, event, ' +
            'lastNotified, postponed }. "event" is what ALERT_DEBOUNCE notified at this run — "raised", "cleared", ' +
            '"reminder" — or null; "since" is when the alert was raised (or cleared), in ms. Run it after ALERT_DEBOUNCE ' +
            '(wire it in "after", or read it inside the IF the alert opens), with the same node and alertName; in a ' +
            'simulation it gives what ALERT_DEBOUNCE computed. An alert never raised gives { active: false, since: null }.',
        inputs: [
            { name: 'node', types: ['SpinalNode'], description: 'The node the alert is about — the one given to ALERT_DEBOUNCE.', required: true },
        ],
        outputType: 'object',
        parameters: ALERT_STORE_PARAMS,
        keywords: ['alerte', 'alarme', 'alert', 'état', 'state', 'depuis', 'since', 'fin d\'alerte', 'notification'],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _d, _e, _f;
            const name = 'ALERT_STATE';
            const node = Array.isArray(input) ? input[0] : input;
            if (!isSpinalNode(node))
                throw new Error(`${name}: expected the node the alert is about`);
            const { categoryName, label } = alertAttribute(params, name);
            const thisRun = (context === null || context === void 0 ? void 0 : context.execution) ? (_d = RUN_STATES.get(context.execution)) === null || _d === void 0 ? void 0 : _d.get(stateKey(node, categoryName, label)) : undefined;
            const state = (_f = (_e = thisRun === null || thisRun === void 0 ? void 0 : thisRun.state) !== null && _e !== void 0 ? _e : (yield loadState(node, categoryName, label))) !== null && _f !== void 0 ? _f : EMPTY_STATE;
            return Object.assign({ alertName: label, active: state.active, since: state.since, event: thisRun ? thisRun.event : null, lastEvent: state.lastEvent, lastNotified: state.lastNotified }, ((thisRun === null || thisRun === void 0 ? void 0 : thisRun.postponed) ? { postponed: thisRun.postponed } : {}));
        }),
    }),
    (0, core_1.createAlgorithm)({
        name: 'SEND_WEBHOOK',
        category: 'COMMUNICATION',
        replay: 'external',
        description: 'Sends a notification to a webhook: a chat channel (Teams, Slack, Mattermost, Google Chat — "format" text ' +
            'sends { "text": message }) or any service taking JSON ("format" json). {0} in "message" is replaced by the ' +
            'first wired input, {1} by the second, and so on; in json, each value is written as JSON (text in quotes), and ' +
            'without "message" the first input is the body. POST by default. The webhook URL usually holds its secret: it ' +
            'is kept in the analytic, readable by whoever can open it. Fails on a network error or an answer other than ' +
            '2xx. Put it behind ALERT_DEBOUNCE so it does not post at every run; set "dryRun" to build the request ' +
            'without sending it. Returns { sent, status, response }.',
        inputs: [
            { name: 'values', types: ['any'], description: 'Values for {0}, {1}, … in the message, in wiring order — or, in json without a message, the body.', required: false, variadic: true },
        ],
        outputType: 'object',
        parameters: [
            { name: 'url', type: 'string', description: 'The webhook\'s URL (https://…), given by the chat or the service.', required: true },
            { name: 'format', type: 'string', description: '"text" (default): { "text": message }, for chats. "json": the message is a JSON template, or the first input is the body.', options: ['text', 'json'], default: 'text', required: false },
            { name: 'message', type: 'string', description: 'The message, e.g. "Surchauffe dans {0} : {1} °C". In json, a JSON template: {"room": {0}, "value": {1}}.', multiline: true, required: false },
            { name: 'textField', type: 'string', description: 'In text, the field holding the message (default "text"; "content" for Discord).', default: 'text', required: false },
            { name: 'method', type: 'string', description: 'POST (default) or PUT.', options: ['POST', 'PUT'], default: 'POST', required: false },
            { name: 'headers', type: 'string', description: 'Extra headers, one "Name: value" per line (e.g. an Authorization the service asks for).', multiline: true, required: false },
            { name: 'timeoutMs', type: 'number', description: 'How long to wait for the answer, in milliseconds (default 10000).', default: 10000, required: false },
            { name: 'dryRun', type: 'boolean', description: 'Build the request without sending it (default false) — returns what would be sent.', default: false, required: false },
        ],
        keywords: ['webhook', 'notification', 'notifier', 'teams', 'slack', 'mattermost', 'google chat', 'discord', 'chat', 'message', 'alerte', 'post', 'http', 'api'],
        run: (input, params, context) => __awaiter(void 0, void 0, void 0, function* () {
            var _g, _h, _j;
            const name = 'SEND_WEBHOOK';
            const wired = (_g = context === null || context === void 0 ? void 0 : context.inputCount) !== null && _g !== void 0 ? _g : (input === undefined ? 0 : 1);
            const values = wired > 1 && Array.isArray(input) ? input : wired === 0 ? [] : [input];
            const request = buildWebhookRequest(values, params, name);
            if ((0, utils_1.resolveBooleanFlag)(params === null || params === void 0 ? void 0 : params.dryRun, false)) {
                return { sent: false, dryRun: true, method: request.method, url: hideSecret(request.url), body: request.data };
            }
            try {
                const response = yield (0, axios_1.default)({
                    method: request.method,
                    url: request.url,
                    headers: request.headers,
                    data: request.data,
                    timeout: request.timeout,
                    maxRedirects: 3,
                });
                return { sent: true, status: response.status, response: shortText(response.data) };
            }
            catch (error) {
                if (error === null || error === void 0 ? void 0 : error.response) {
                    throw new Error(`${name}: HTTP ${error.response.status} ${(_h = error.response.statusText) !== null && _h !== void 0 ? _h : ''} — ${shortText(error.response.data)}`.trim());
                }
                throw new Error(`${name}: request to ${hideSecret(request.url)} failed — ${(_j = error === null || error === void 0 ? void 0 : error.message) !== null && _j !== void 0 ? _j : String(error)}`);
            }
        }),
    }),
];
const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
/** A value as text in a message: a node by its name, a spinal Model by its value, objects as JSON. */
function valueAsText(value) {
    if (value === null || value === undefined)
        return '';
    if (typeof value === 'string')
        return value;
    if (typeof value !== 'object')
        return String(value);
    const model = value;
    if (typeof model.getName === 'function')
        return String(model.getName().get());
    if (typeof model.get === 'function')
        return valueAsText(model.get());
    try {
        return JSON.stringify(value);
    }
    catch (_a) {
        return String(value);
    }
}
/** A value as JSON in a json template: a node by its name, a spinal Model by its value. */
function valueAsJson(value) {
    var _a;
    if (value === undefined)
        return 'null';
    if (value && typeof value === 'object') {
        const model = value;
        if (typeof model.getName === 'function')
            return JSON.stringify(String(model.getName().get()));
        if (typeof model.get === 'function')
            return valueAsJson(model.get());
    }
    return (_a = JSON.stringify(value)) !== null && _a !== void 0 ? _a : 'null';
}
function fillTemplate(template, values, encode, name) {
    return template.replace(/\{(\d+)\}/g, (_match, digits) => {
        const index = Number(digits);
        if (index >= values.length) {
            throw new Error(`${name}: "message" uses {${index}} but only ${values.length} input(s) are wired`);
        }
        return encode(values[index]);
    });
}
/** "Name: value" lines (or a JSON object) as headers. */
function parseHeaders(text, name) {
    if (isBlank(text))
        return {};
    const raw = String(text).trim();
    if (raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)]));
        }
        catch (_a) {
            throw new Error(`${name}: "headers" is not valid JSON`);
        }
    }
    const headers = {};
    for (const line of raw.split(/\r?\n/)) {
        if (!line.trim())
            continue;
        const colon = line.indexOf(':');
        if (colon <= 0)
            throw new Error(`${name}: header line "${line.trim()}" must read "Name: value"`);
        headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
    return headers;
}
/** The request SEND_WEBHOOK sends. */
function buildWebhookRequest(values, params, name = 'SEND_WEBHOOK') {
    var _a, _b;
    const url = String((_a = params === null || params === void 0 ? void 0 : params.url) !== null && _a !== void 0 ? _a : '').trim();
    if (!url)
        throw new Error(`${name}: missing "url"`);
    let parsed;
    try {
        parsed = new URL(url);
    }
    catch (_c) {
        throw new Error(`${name}: "url" is not a URL: ${JSON.stringify(hideSecret(url))}`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
        throw new Error(`${name}: "url" must start with https:// or http://`);
    const format = (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.format, 'format', ['text', 'json'], 'text');
    const method = (0, learning_1.choiceParam)(params === null || params === void 0 ? void 0 : params.method, 'method', ['POST', 'PUT'], 'POST');
    const message = typeof (params === null || params === void 0 ? void 0 : params.message) === 'string' ? params.message : '';
    let data;
    if (format === 'text') {
        if (!message.trim())
            throw new Error(`${name}: "message" is empty — the text to send`);
        const field = String((_b = params === null || params === void 0 ? void 0 : params.textField) !== null && _b !== void 0 ? _b : '').trim() || 'text';
        data = { [field]: fillTemplate(message, values, valueAsText, name) };
    }
    else if (message.trim()) {
        const text = fillTemplate(message, values, valueAsJson, name);
        try {
            data = JSON.parse(text);
        }
        catch (error) {
            throw new Error(`${name}: the json message is not valid JSON once filled — ${error.message}: ${text.slice(0, 200)}`);
        }
    }
    else {
        if (values.length === 0)
            throw new Error(`${name}: format json without "message" sends the first input, and none is wired`);
        const body = values[0];
        if (typeof body === 'string') {
            try {
                data = JSON.parse(body);
            }
            catch (_d) {
                throw new Error(`${name}: the first input is text that is not JSON`);
            }
        }
        else {
            data = JSON.parse(valueAsJson(body));
        }
    }
    const timeout = Math.max(1, (0, learning_1.numberParam)(params === null || params === void 0 ? void 0 : params.timeoutMs, 'timeoutMs', 10000));
    return {
        method,
        url,
        headers: Object.assign({ 'Content-Type': 'application/json' }, parseHeaders(params === null || params === void 0 ? void 0 : params.headers, name)),
        data,
        timeout,
    };
}
exports.buildWebhookRequest = buildWebhookRequest;
/** A URL for a message: its path past the host is a webhook's secret (Slack, Teams). */
function hideSecret(url) {
    try {
        const parsed = new URL(url);
        return `${parsed.protocol}//${parsed.host}/…`;
    }
    catch (_a) {
        return '(invalid URL)';
    }
}
function shortText(value) {
    const text = typeof value === 'string' ? value : (() => {
        var _a;
        try {
            return (_a = JSON.stringify(value)) !== null && _a !== void 0 ? _a : '';
        }
        catch (_b) {
            return String(value);
        }
    })();
    return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}
//# sourceMappingURL=notification.algorithms.js.map