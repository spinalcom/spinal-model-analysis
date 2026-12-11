/* eslint-disable @typescript-eslint/no-explicit-any */
import axios from 'axios';
import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { attributeService } from 'spinal-env-viewer-plugin-documentation-service';
import {
  AlgorithmDefinition,
  AlgorithmParams,
  AlgorithmRunContext,
  AlgorithmRunResult,
  ExecutionMetadata,
  createAlgorithm,
} from './core';
import { withKeyLock } from '../../services/concurrency';
import { resolveBooleanFlag } from '../../services/utils';
import { parseDuration, numberParam, choiceParam } from './learning';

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

const isSpinalNode = (value: unknown): value is SpinalNode<any> =>
  Boolean(value) && typeof value === 'object' && typeof (value as SpinalNode<any>).getId === 'function';

export const DEFAULT_ALERT_CATEGORY = 'Alertes analytiques';

export type AlertEvent = 'raised' | 'cleared' | 'reminder';

/** What ALERT_DEBOUNCE keeps for one node and alert. */
export interface AlertState {
  v: 1;
  /** Whether the alert is raised. */
  active: boolean;
  /** When it was raised (active) or cleared (not active); null before its first change. */
  since: number | null;
  /** Runs in a row with the condition true (counted up to raiseAfter) / false (up to clearAfter). */
  trueRuns: number;
  falseRuns: number;
  /** Whether this raise was notified (a cooldown may postpone it). */
  notified: boolean;
  /** The last notification: its time and what it was. */
  lastNotified: number | null;
  lastEvent: AlertEvent | null;
}

const EMPTY_STATE: AlertState = {
  v: 1,
  active: false,
  since: null,
  trueRuns: 0,
  falseRuns: 0,
  notified: false,
  lastNotified: null,
  lastEvent: null,
};

export interface AlertSettings {
  raiseAfter: number;
  clearAfter: number;
  cooldownMs: number;
  repeatMs: number;
  notifyOnClear: boolean;
}

/** One run of the alert: the state after it, and what to notify now (null: nothing). */
export interface AlertStep {
  state: AlertState;
  event: AlertEvent | null;
  /** Why a raise was not notified at this run. */
  postponed?: 'cooldown';
}

/**
 * The alert after one run at `time` with the condition `condition`. Pure: the whole debounce
 * logic, tested on its own.
 */
export function stepAlert(previous: AlertState | null, condition: boolean, time: number, settings: AlertSettings): AlertStep {
  const state: AlertState = { ...(previous ?? EMPTY_STATE) };
  if (condition) {
    state.trueRuns = Math.min(state.trueRuns + 1, settings.raiseAfter);
    state.falseRuns = 0;
  } else {
    state.falseRuns = Math.min(state.falseRuns + 1, settings.clearAfter);
    state.trueRuns = 0;
  }
  const coolingDown = (): boolean =>
    settings.cooldownMs > 0 && state.lastNotified !== null && time - state.lastNotified < settings.cooldownMs;

  let event: AlertEvent | null = null;
  let postponed: AlertStep['postponed'];
  if (!state.active && condition && state.trueRuns >= settings.raiseAfter) {
    state.active = true;
    state.since = time;
    state.notified = false;
    if (coolingDown()) postponed = 'cooldown';
    else event = 'raised';
  } else if (state.active && !condition && state.falseRuns >= settings.clearAfter) {
    // A clear is notified only when its raise was: no « fin d'alerte » for an alert no one heard of.
    const wasNotified = state.notified;
    state.active = false;
    state.since = time;
    state.notified = false;
    if (settings.notifyOnClear && wasNotified) event = 'cleared';
  } else if (state.active && !state.notified) {
    // A raise the cooldown postponed: notified once the cooldown is over, if the alert still holds.
    if (coolingDown()) postponed = 'cooldown';
    else event = 'raised';
  } else if (state.active && condition && settings.repeatMs > 0 && state.lastNotified !== null && time - state.lastNotified >= settings.repeatMs) {
    event = 'reminder';
  }

  if (event) {
    state.lastNotified = time;
    state.lastEvent = event;
    if (event !== 'cleared') state.notified = true;
  }
  return { state, event, ...(postponed ? { postponed } : {}) };
}

/** A condition as a boolean: true / false, "true" / "false", 1 / 0, a number (non-zero), null as false. */
function toCondition(value: unknown, name: string): boolean {
  const raw = value && typeof value === 'object' && typeof (value as any).get === 'function' ? (value as any).get() : value;
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw !== 0;
  if (typeof raw === 'string') {
    const text = raw.trim().toLowerCase();
    if (text === 'true' || text === '1') return true;
    if (text === 'false' || text === '0' || text === '') return false;
  }
  throw new Error(`${name}: the condition must be true or false, got ${JSON.stringify(raw)}`);
}

function alertAttribute(params: AlgorithmParams | undefined, name: string): { categoryName: string; label: string } {
  const categoryName = String(params?.categoryName ?? '').trim() || DEFAULT_ALERT_CATEGORY;
  const label = String(params?.alertName ?? '').trim();
  if (!label) throw new Error(`${name}: missing "alertName" — the name the alert's state is kept under`);
  return { categoryName, label };
}

function readState(text: unknown, label: string): AlertState | null {
  if (text === undefined || text === null || String(text).trim() === '') return null;
  try {
    const parsed = JSON.parse(String(text));
    if (parsed && typeof parsed === 'object' && parsed.v === 1 && typeof parsed.active === 'boolean') {
      return { ...EMPTY_STATE, ...parsed };
    }
  } catch {
    // not JSON: below
  }
  throw new Error(`the attribute « ${label} » holds something else than an alert state: delete it to start again`);
}

async function loadState(node: SpinalNode<any>, categoryName: string, label: string): Promise<AlertState | null> {
  let attribute: any = -1;
  try {
    attribute = await attributeService.findOneAttributeInCategory(node, categoryName, label);
  } catch {
    // no such category yet
  }
  if (attribute === -1 || !attribute) return null;
  return readState(attribute.value?.get(), label);
}

/**
 * The states ALERT_DEBOUNCE computed in an execution, so ALERT_STATE gives this run's — even in a
 * simulation, where nothing is stored. Keyed by the execution: nothing outlives it.
 */
const RUN_STATES = new WeakMap<ExecutionMetadata, Map<string, AlertStep>>();
const stateKey = (node: SpinalNode<any>, categoryName: string, label: string) =>
  `${node.getId().get()}|${categoryName}|${label}`;

const ALERT_STORE_PARAMS = [
  {
    name: 'alertName',
    type: 'string',
    description:
      'The alert\'s name — its state is kept in an attribute of the node under this name, e.g. « Surchauffe ». Use the ' +
      'same name in ALERT_STATE; give each alert of a node its own.',
    required: true,
  },
  {
    name: 'categoryName',
    type: 'string',
    description: `The attribute category the alert states are kept in. Default « ${DEFAULT_ALERT_CATEGORY} ».`,
    default: DEFAULT_ALERT_CATEGORY,
    required: false,
  },
];

export const NOTIFICATION_ALGORITHMS: AlgorithmDefinition[] = [
  createAlgorithm({
    name: 'ALERT_DEBOUNCE',
    category: 'FLOW',
    // A replay would replay alerts of the past; a simulation computes without storing (below).
    replay: 'state',
    dryRun: 'run',
    description:
      'Anti-bounce for alerts: says when to notify (true) instead of at every run while a condition holds. Wire the ' +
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
    run: async (input, params, context?: AlgorithmRunContext): AlgorithmRunResult => {
      const name = 'ALERT_DEBOUNCE';
      if (!Array.isArray(input) || input.length < 2) throw new Error(`${name} expects 2 inputs: [condition, node]`);
      const [rawCondition, node] = input as unknown[];
      if (!isSpinalNode(node)) throw new Error(`${name}: the second input must be the node the alert is about`);
      const condition = toCondition(rawCondition, name);
      const { categoryName, label } = alertAttribute(params, name);
      const settings: AlertSettings = {
        raiseAfter: Math.max(1, Math.floor(numberParam(params?.raiseAfter, 'raiseAfter', 1))),
        clearAfter: Math.max(1, Math.floor(numberParam(params?.clearAfter, 'clearAfter', 1))),
        notifyOnClear: resolveBooleanFlag(params?.notifyOnClear, false),
        cooldownMs: isBlank(params?.cooldown) ? 0 : parseDuration(params?.cooldown, 'cooldown'),
        repeatMs: isBlank(params?.repeatEvery) ? 0 : parseDuration(params?.repeatEvery, 'repeatEvery'),
      };
      const time = context?.execution?.referenceTime ?? Date.now();
      const write = !context?.execution?.dryRun;

      const step = await withKeyLock(`alert|${stateKey(node, categoryName, label)}`, async () => {
        const previous = await loadState(node, categoryName, label);
        const next = stepAlert(previous, condition, time, settings);
        if (write && JSON.stringify(next.state) !== JSON.stringify(previous)) {
          await (attributeService as any).createOrUpdateAttrsAndCategories(node, categoryName, { [label]: JSON.stringify(next.state) });
        }
        return next;
      });
      if (context?.execution) {
        let states = RUN_STATES.get(context.execution);
        if (!states) RUN_STATES.set(context.execution, (states = new Map()));
        states.set(stateKey(node, categoryName, label), step);
      }
      return step.event !== null;
    },
  }),

  createAlgorithm({
    name: 'ALERT_STATE',
    category: 'FLOW',
    replay: 'present',
    description:
      'The state of an alert kept by ALERT_DEBOUNCE, for the notification\'s text: { active, since, event, ' +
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
    run: async (input, params, context?: AlgorithmRunContext): AlgorithmRunResult => {
      const name = 'ALERT_STATE';
      const node = Array.isArray(input) ? input[0] : input;
      if (!isSpinalNode(node)) throw new Error(`${name}: expected the node the alert is about`);
      const { categoryName, label } = alertAttribute(params, name);
      const thisRun = context?.execution ? RUN_STATES.get(context.execution)?.get(stateKey(node, categoryName, label)) : undefined;
      const state = thisRun?.state ?? (await loadState(node, categoryName, label)) ?? EMPTY_STATE;
      return {
        alertName: label,
        active: state.active,
        since: state.since,
        event: thisRun ? thisRun.event : null,
        lastEvent: state.lastEvent,
        lastNotified: state.lastNotified,
        ...(thisRun?.postponed ? { postponed: thisRun.postponed } : {}),
      } as any;
    },
  }),

  createAlgorithm({
    name: 'SEND_WEBHOOK',
    category: 'COMMUNICATION',
    replay: 'external',
    description:
      'Sends a notification to a webhook: a chat channel (Teams, Slack, Mattermost, Google Chat — "format" text ' +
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
    run: async (input, params, context?: AlgorithmRunContext): AlgorithmRunResult => {
      const name = 'SEND_WEBHOOK';
      const wired = context?.inputCount ?? (input === undefined ? 0 : 1);
      const values: unknown[] = wired > 1 && Array.isArray(input) ? (input as unknown[]) : wired === 0 ? [] : [input];
      const request = buildWebhookRequest(values, params, name);
      if (resolveBooleanFlag(params?.dryRun, false)) {
        return { sent: false, dryRun: true, method: request.method, url: hideSecret(request.url), body: request.data } as any;
      }
      try {
        const response = await axios({
          method: request.method,
          url: request.url,
          headers: request.headers,
          data: request.data,
          timeout: request.timeout,
          maxRedirects: 3,
        });
        return { sent: true, status: response.status, response: shortText(response.data) } as any;
      } catch (error: any) {
        if (error?.response) {
          throw new Error(`${name}: HTTP ${error.response.status} ${error.response.statusText ?? ''} — ${shortText(error.response.data)}`.trim());
        }
        throw new Error(`${name}: request to ${hideSecret(request.url)} failed — ${error?.message ?? String(error)}`);
      }
    },
  }),
];

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/** A value as text in a message: a node by its name, a spinal Model by its value, objects as JSON. */
function valueAsText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return String(value);
  const model = value as { getName?: () => { get: () => unknown }; get?: () => unknown };
  if (typeof model.getName === 'function') return String(model.getName().get());
  if (typeof model.get === 'function') return valueAsText(model.get());
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** A value as JSON in a json template: a node by its name, a spinal Model by its value. */
function valueAsJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value && typeof value === 'object') {
    const model = value as { getName?: () => { get: () => unknown }; get?: () => unknown };
    if (typeof model.getName === 'function') return JSON.stringify(String(model.getName().get()));
    if (typeof model.get === 'function') return valueAsJson(model.get());
  }
  return JSON.stringify(value) ?? 'null';
}

function fillTemplate(template: string, values: unknown[], encode: (value: unknown) => string, name: string): string {
  return template.replace(/\{(\d+)\}/g, (_match, digits: string) => {
    const index = Number(digits);
    if (index >= values.length) {
      throw new Error(`${name}: "message" uses {${index}} but only ${values.length} input(s) are wired`);
    }
    return encode(values[index]);
  });
}

/** "Name: value" lines (or a JSON object) as headers. */
function parseHeaders(text: unknown, name: string): Record<string, string> {
  if (isBlank(text)) return {};
  const raw = String(text).trim();
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value)]));
    } catch {
      throw new Error(`${name}: "headers" is not valid JSON`);
    }
  }
  const headers: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) throw new Error(`${name}: header line "${line.trim()}" must read "Name: value"`);
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return headers;
}

export interface WebhookRequest {
  method: 'POST' | 'PUT';
  url: string;
  headers: Record<string, string>;
  data: unknown;
  timeout: number;
}

/** The request SEND_WEBHOOK sends. */
export function buildWebhookRequest(values: unknown[], params: AlgorithmParams | undefined, name = 'SEND_WEBHOOK'): WebhookRequest {
  const url = String(params?.url ?? '').trim();
  if (!url) throw new Error(`${name}: missing "url"`);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${name}: "url" is not a URL: ${JSON.stringify(hideSecret(url))}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(`${name}: "url" must start with https:// or http://`);

  const format = choiceParam(params?.format, 'format', ['text', 'json'] as const, 'text');
  const method = choiceParam(params?.method, 'method', ['POST', 'PUT'] as const, 'POST');
  const message = typeof params?.message === 'string' ? params.message : '';
  let data: unknown;
  if (format === 'text') {
    if (!message.trim()) throw new Error(`${name}: "message" is empty — the text to send`);
    const field = String(params?.textField ?? '').trim() || 'text';
    data = { [field]: fillTemplate(message, values, valueAsText, name) };
  } else if (message.trim()) {
    const text = fillTemplate(message, values, valueAsJson, name);
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error(`${name}: the json message is not valid JSON once filled — ${(error as Error).message}: ${text.slice(0, 200)}`);
    }
  } else {
    if (values.length === 0) throw new Error(`${name}: format json without "message" sends the first input, and none is wired`);
    const body = values[0];
    if (typeof body === 'string') {
      try {
        data = JSON.parse(body);
      } catch {
        throw new Error(`${name}: the first input is text that is not JSON`);
      }
    } else {
      data = JSON.parse(valueAsJson(body));
    }
  }
  const timeout = Math.max(1, numberParam(params?.timeoutMs, 'timeoutMs', 10000));
  return {
    method,
    url,
    headers: { 'Content-Type': 'application/json', ...parseHeaders(params?.headers, name) },
    data,
    timeout,
  };
}

/** A URL for a message: its path past the host is a webhook's secret (Slack, Teams). */
function hideSecret(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}/…`;
  } catch {
    return '(invalid URL)';
  }
}

function shortText(value: unknown): string {
  const text = typeof value === 'string' ? value : (() => {
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return String(value);
    }
  })();
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}
