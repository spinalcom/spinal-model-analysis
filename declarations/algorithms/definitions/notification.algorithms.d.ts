import { AlgorithmDefinition, AlgorithmParams } from './core';
export declare const DEFAULT_ALERT_CATEGORY = "Alertes analytiques";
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
export declare function stepAlert(previous: AlertState | null, condition: boolean, time: number, settings: AlertSettings): AlertStep;
export declare const NOTIFICATION_ALGORITHMS: AlgorithmDefinition[];
export interface WebhookRequest {
    method: 'POST' | 'PUT';
    url: string;
    headers: Record<string, string>;
    data: unknown;
    timeout: number;
}
/** The request SEND_WEBHOOK sends. */
export declare function buildWebhookRequest(values: unknown[], params: AlgorithmParams | undefined, name?: string): WebhookRequest;
