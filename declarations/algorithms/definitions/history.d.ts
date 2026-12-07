import { SpinalNode } from 'spinal-env-viewer-graph-service';
import { SpinalTimeSeries } from 'spinal-model-timeseries';
import { AlgorithmRunContext, DryRunWrite, ReplayExecution } from './core';
/** The endpoint's timeseries, or undefined while it has none. */
export declare function loadTimeSeries(endpoint: SpinalNode<any>): Promise<SpinalTimeSeries | undefined>;
/**
 * How many days of history the endpoint keeps: its timeseries' maxDay; before it has one, its
 * "timeSeries maxDay" attribute (category "default"), which the timeseries will be created with;
 * else the library default. 0 keeps nothing, a negative number keeps everything.
 */
export declare function historyDays(endpoint: SpinalNode<any>, series?: SpinalTimeSeries): Promise<number>;
/**
 * Whether a history keeping `days` days still holds a point dated `date`. The timeseries purges
 * whole days (UTC) once their start is more than `days` days old — the point goes with its day.
 */
export declare function historyKeeps(days: number, date: number, now?: number): boolean;
/** What a person should read about a history that does not keep a point. */
export declare function retentionNote(name: string, days: number): string;
/** The date of the existing point closest to `date` within ± `toleranceMs`, else `date` itself. */
export declare function snapToExistingPoint(series: SpinalTimeSeries, date: number, toleranceMs?: number): Promise<number>;
/** Whether the history holds a point dated after `date`. */
export declare function hasPointAfter(series: SpinalTimeSeries, date: number): Promise<boolean>;
/**
 * The value the endpoint had at `time`: its last point at or before it. Undefined when it has no
 * timeseries, or its history does not reach back that far.
 */
export declare function valueAt(endpoint: SpinalNode<any>, time: number): Promise<number | undefined>;
/** Points listed per block run by an execution that writes nothing (DryRunWrite.points); `count` says how many there were. */
export declare const DRY_RUN_MAX_POINTS = 20;
/**
 * What an execution that writes nothing reports for points the block running in `context` would
 * have written on `endpoint` — and the current value it would have set, if any.
 */
export declare function dryRunWrite(context: AlgorithmRunContext | undefined, endpoint: SpinalNode<any>, points: {
    date: number;
    value: number | boolean;
}[], currentValue?: number | boolean): DryRunWrite;
/**
 * Writes dated points on an endpoint's timeseries during a replay — or, in a preview, only lists
 * them. A point the history would delete at once is listed, not written. A point a live run
 * already wrote for the same slot (within replay.snapToleranceMs) is overwritten rather than
 * given a twin. Returns how many points were written and the latest one.
 */
export declare function writePointsInReplay(endpoint: SpinalNode<any>, points: {
    date: number;
    value: number | boolean;
}[], replay: ReplayExecution, context: AlgorithmRunContext | undefined): Promise<{
    written: number;
    latest?: {
        date: number;
        value: number | boolean;
    };
    series?: SpinalTimeSeries;
}>;
