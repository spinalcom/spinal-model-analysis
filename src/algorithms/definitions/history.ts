/* eslint-disable @typescript-eslint/no-explicit-any */
import { SpinalNode, SpinalGraphService } from 'spinal-env-viewer-graph-service';
import { SpinalTimeSeries, SpinalTimeSeriesConfig } from 'spinal-model-timeseries';
import { attributeService } from 'spinal-env-viewer-plugin-documentation-service';
import { AlgorithmRunContext, DryRunWrite, ReplayExecution, ReplayWrite } from './core';
import { SingletonServiceTimeseries } from '../../services/SingletonTimeSeries';

/**
 * An endpoint's timeseries seen from a replay (an analysis run again at past times): whether its
 * history keeps a past point, where a point may land, and what the endpoint read at a past time.
 */

const DAY_MS = 86_400_000;
/** The latest date a JavaScript Date holds: "no end" for a timeseries read. */
const END_OF_TIME = 8.64e15;

/** The endpoint's timeseries, or undefined while it has none. */
export async function loadTimeSeries(endpoint: SpinalNode<any>): Promise<SpinalTimeSeries | undefined> {
  const children = await endpoint.getChildren([SpinalTimeSeries.relationName]);
  if (children.length === 0) return undefined;
  return (await children[0].element?.load()) as SpinalTimeSeries | undefined;
}

/**
 * How many days of history the endpoint keeps: its timeseries' maxDay; before it has one, its
 * "timeSeries maxDay" attribute (category "default"), which the timeseries will be created with;
 * else the library default. 0 keeps nothing, a negative number keeps everything.
 */
export async function historyDays(endpoint: SpinalNode<any>, series?: SpinalTimeSeries): Promise<number> {
  const own = (series as any)?.maxDay?.get?.();
  if (typeof own === 'number') return own;
  try {
    const attributes = await attributeService.getAttributesByCategory(endpoint, 'default');
    const attribute = attributes.find((a: any) => a.label?.get() === 'timeSeries maxDay');
    const days = parseInt(String(attribute?.value?.get()), 10);
    if (!isNaN(days)) return days;
  } catch {
    // no "default" category: the library default applies
  }
  return SpinalTimeSeriesConfig.MAX_DAY;
}

/**
 * Whether a history keeping `days` days still holds a point dated `date`. The timeseries purges
 * whole days (UTC) once their start is more than `days` days old — the point goes with its day.
 */
export function historyKeeps(days: number, date: number, now = Date.now()): boolean {
  if (days === 0) return false;
  if (days < 0) return true;
  return new Date(date).setUTCHours(0, 0, 0, 0) > now - days * DAY_MS;
}

/** What a person should read about a history that does not keep a point. */
export function retentionNote(name: string, days: number): string {
  return days === 0
    ? `« ${name} » keeps no history ("timeSeries maxDay" = 0): nothing can be written to it.`
    : `« ${name} » keeps ${days} day(s) of history: older points are deleted at once, so they were ` +
      'not written. Its "timeSeries maxDay" attribute (category "default") sets that; -1 keeps everything.';
}

/** The date of the existing point closest to `date` within ± `toleranceMs`, else `date` itself. */
export async function snapToExistingPoint(
  series: SpinalTimeSeries,
  date: number,
  toleranceMs?: number
): Promise<number> {
  if (!toleranceMs || toleranceMs <= 0) return date;
  const points = await series.getFromIntervalTime(date - toleranceMs, date + toleranceMs);
  let closest: number | undefined;
  for (const point of points) {
    const distance = Math.abs(point.date - date);
    if (distance <= toleranceMs && (closest === undefined || distance < Math.abs(closest - date))) {
      closest = point.date;
    }
  }
  return closest ?? date;
}

/** Whether the history holds a point dated after `date`. */
export async function hasPointAfter(series: SpinalTimeSeries, date: number): Promise<boolean> {
  const points = await series.getFromIntervalTimeGen(date + 1, END_OF_TIME);
  return !(await points.next()).done;
}

/**
 * The value the endpoint had at `time`: its last point at or before it. Undefined when it has no
 * timeseries, or its history does not reach back that far.
 */
export async function valueAt(endpoint: SpinalNode<any>, time: number): Promise<number | undefined> {
  const series = await loadTimeSeries(endpoint);
  if (!series) return undefined;
  // The last point before `time` (includeLastBeforeStart), and any point exactly at it.
  const points = await series.getFromIntervalTime(time, time, true);
  let value: number | undefined;
  for (const point of points) {
    if (point.date <= time) value = point.value;
  }
  return value;
}

/** Points listed per block run by an execution that writes nothing (DryRunWrite.points); `count` says how many there were. */
export const DRY_RUN_MAX_POINTS = 20;

/**
 * What an execution that writes nothing reports for points the block running in `context` would
 * have written on `endpoint` — and the current value it would have set, if any.
 */
export function dryRunWrite(
  context: AlgorithmRunContext | undefined,
  endpoint: SpinalNode<any>,
  points: { date: number; value: number | boolean }[],
  currentValue?: number | boolean
): DryRunWrite {
  return {
    workNode: context?.selfNode?.getName?.()?.get?.(),
    workNodeId: context?.selfNode?.getId?.()?.get?.(),
    block: context?.blockName,
    ...(context?.within?.length ? { within: context.within } : {}),
    target: endpoint.getName().get(),
    targetId: endpoint.getId().get(),
    points: points.slice(0, DRY_RUN_MAX_POINTS),
    count: points.length,
    ...(currentValue !== undefined ? { currentValue } : {}),
  };
}

/** What a replay records about a point written on `endpoint` by the block running in `context`. */
function writeEntry(
  context: AlgorithmRunContext | undefined,
  endpoint: SpinalNode<any>,
  date: number,
  value: number | boolean
): ReplayWrite {
  return {
    runTime: context?.execution?.referenceTime ?? date,
    workNode: context?.selfNode?.getName?.()?.get?.(),
    block: context?.blockName,
    target: endpoint.getName().get(),
    targetId: endpoint.getId().get(),
    date,
    value,
    written: false,
  };
}

/**
 * Writes dated points on an endpoint's timeseries during a replay — or, in a preview, only lists
 * them. A point the history would delete at once is listed, not written. A point a live run
 * already wrote for the same slot (within replay.snapToleranceMs) is overwritten rather than
 * given a twin. Returns how many points were written and the latest one.
 */
export async function writePointsInReplay(
  endpoint: SpinalNode<any>,
  points: { date: number; value: number | boolean }[],
  replay: ReplayExecution,
  context: AlgorithmRunContext | undefined
): Promise<{ written: number; latest?: { date: number; value: number | boolean }; series?: SpinalTimeSeries }> {
  // The timeseries service finds the endpoint by id through SpinalGraphService.
  SpinalGraphService._addNode(endpoint);
  const endpointId = endpoint.getId().get();
  const name = endpoint.getName().get();
  const service = SingletonServiceTimeseries.getInstance();

  // A preview reads the history but never creates one.
  let series = await loadTimeSeries(endpoint);
  const days = await historyDays(endpoint, series);
  let written = 0;
  let latest: { date: number; value: number | boolean } | undefined;

  for (const point of points) {
    const entry = writeEntry(context, endpoint, point.date, point.value);
    if (!historyKeeps(days, point.date)) {
      replay.journal.write({ ...entry, reason: days === 0 ? 'no history kept' : `history kept: ${days} day(s)` });
      replay.journal.note(retentionNote(name, days));
      continue;
    }
    if (replay.mode === 'preview') {
      replay.journal.write(entry);
      continue;
    }
    series ??= await service.getOrCreateTimeSeries(endpointId);
    const date = await snapToExistingPoint(series, point.date, replay.snapToleranceMs);
    if (!(await service.insertFromEndpoint(endpointId, point.value, date))) {
      throw new Error(`failed to write to the timeseries of "${name}"`);
    }
    replay.journal.write({ ...entry, date, written: true });
    written++;
    if (latest === undefined || date > latest.date) latest = { date, value: point.value };
  }
  return { written, latest, series };
}
