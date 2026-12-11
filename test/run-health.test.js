'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const {
  AnalysisAssignmentModel,
  AnalysisRunSkippedError,
  HEALTH_THRESHOLDS,
  RUN_STATS_RECENT,
  addRunToStats,
  decodeRunStats,
  diagnoseRunHealth,
  encodeRunStats,
  isHeartbeatAlive,
  organStatusOf,
  organsRunning,
  readOrganHeartbeat,
  runDurations,
  scheduleOf,
  touchOrganHeartbeat,
  wouldRunOverlap,
  isAnalysisRunning,
} = H.mod;

/**
 * The run health: the statistics an analysis keeps of its runs (runStats, beside its reports), what
 * a run wrote (RunEffects), the triggers skipped in a row kept as one report, the run in progress,
 * the organs' signs of life — and the diagnosis worked out from all that (runHealth,
 * AnalysisHealthService).
 */

let mode = 'ok';
const gates = [];
function openGate() {
  let release;
  const reached = new Promise((resolveReached) => {
    gates.push({ reached: resolveReached, done: new Promise((resolve) => { release = resolve; }) });
  });
  return { reached, release: () => release() };
}
/** A stand-in that writes: the executor reads `replay` to count what a run wrote. */
const writer = (name, replay, run = async (input) => input) => H.core.createAlgorithm({
  name, description: 'test stand-in', inputs: [{ name: 'values', types: ['any'], description: '', required: false, variadic: true }],
  outputType: 'any', parameters: [], replay, run,
});
const registry = H.makeRegistry({
  ROOMS: H.fakeAlgorithm('ROOMS', async () => (mode === 'no-rooms' ? [] : [1, 2, 3])),
  WRITE_POINT: writer('WRITE_POINT', 'history'),
  SET_STATE: writer('SET_STATE', 'state'),
  SEND: writer('SEND', 'external'),
  LEARN: writer('LEARN', 'learn'),
  MAYBE: H.fakeAlgorithm('MAYBE', async (input) => {
    if (mode === 'fail') throw new Error('sensor offline');
    return input;
  }),
  WAIT: H.fakeAlgorithm('WAIT', async () => {
    const gate = gates.shift();
    if (!gate) return 'no wait';
    gate.reached();
    await gate.done;
    return 'waited';
  }),
});
const factory = H.makeFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const reports = H.mod.spinalAnalysisReportService;
const health = H.mod.spinalAnalysisHealthService;
const graph = new H.SpinalGraph('run-health');
const anchor = H.createAnchor('Building');
const organ = { kind: 'organ', name: 'organ-test' };

let count = 0;
async function create(blocks, extra = {}) {
  return factory.createFromJSON({
    contextName: extra.contextName ?? 'Ctx health', analysisName: `health ${++count}`, anchorNodeId: anchor.id,
    executionWorkflow: { blocks }, ...extra,
  }, graph);
}
const writing = [
  { ref: 'Check', algorithmName: 'MAYBE', inputs: ['$node'] },
  { ref: 'Point', algorithmName: 'WRITE_POINT', inputs: ['Check'] },
];
const run = (node, extra = {}) => executions.executeAnalysis(node, { report: organ, trigger: { id: 'every', type: 'INTERVAL_TIME' }, ...extra });
const statsOf = async (node) => (await reports.getRunState(node)).stats;

describe('what a run wrote (RunEffects)', () => {
  it('counts the blocks that write, by kind, once per run of the block — in loops too', async () => {
    const node = await create([
      { ref: 'Rooms', algorithmName: 'ROOMS', inputs: ['$node'] },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Point', blocks: [
        { ref: 'Point', algorithmName: 'WRITE_POINT', inputs: ['room'] },
      ] } },
      { ref: 'State', algorithmName: 'SET_STATE', inputs: ['$node'] },
      { ref: 'Mail', algorithmName: 'SEND', inputs: ['$node'] },
      { ref: 'Model', algorithmName: 'LEARN', inputs: ['$node'] },
    ]);
    const result = await run(node);
    assert.deepEqual(result.effects, { history: 3, state: 1, external: 1, learn: 1 });
    const [summary] = (await reports.listReports(node)).reports;
    assert.deepEqual(summary.effects, { history: 3, state: 1, external: 1, learn: 1 });
  });

  it('a dry run and the runs of a replay count nothing', async () => {
    const node = await create(writing);
    assert.equal((await executions.executeAnalysis(node, { dryRun: true })).effects, undefined);
    const replayed = await executions.executeAnalysis(node, {
      referenceTime: Date.now() - 3_600_000,
      replay: { mode: 'preview', journal: { write() {}, note() {} } },
    });
    assert.equal(replayed.effects, undefined);
  });

  it('a block that fails did not write', async () => {
    const node = await create(writing);
    mode = 'fail';
    try {
      const result = await run(node);
      assert.deepEqual(result.effects, { history: 0, state: 0, external: 0, learn: 0 });
    } finally {
      mode = 'ok';
    }
  });
});

describe('run statistics kept with the analysis', () => {
  it('every run counts: totals, the last run, the last success and failure, what it wrote', async () => {
    const node = await create(writing);
    assert.deepEqual(await reports.getRunState(node), {}, 'nothing before the first run');

    await run(node);
    await run(node);
    mode = 'fail';
    await run(node);
    mode = 'ok';

    const stats = await statsOf(node);
    assert.deepEqual(stats.totals, { runs: 3, success: 2, partial: 1, error: 0, skipped: 0 });
    assert.equal(stats.lastRun.status, 'partial');
    assert.equal(stats.lastRun.workNodes, 1);
    assert.equal(stats.lastRun.writes, 0);
    assert.equal(stats.lastRun.source, 'organ');
    assert.equal(stats.lastFailure.status, 'partial');
    assert.match(stats.lastFailure.error, /^Building: .*sensor offline/);
    assert.ok(stats.lastSuccessAt <= stats.lastRun.at);
    assert.equal(stats.lastWriteAt, stats.recent[1].at);
    assert.deepEqual(stats.recent.map((sample) => [sample.status, sample.writes]), [['success', 1], ['success', 1], ['partial', 0]]);
    assert.deepEqual(stats.streaks, { failed: 0, empty: 1, writingBefore: 2 });

    const [summary] = (await reports.listReports(node)).reports;
    assert.match(summary.firstFailure, /sensor offline/, 'a list can say why without loading the report');
  });

  it('a run that fails as a whole counts as an error, with its reason', async () => {
    const node = await factory.createFromJSON({
      contextName: 'Ctx health', analysisName: `health ${++count}`, executionWorkflow: { blocks: writing },
    }, graph);
    await assert.rejects(() => run(node), /anchor has no linked target node/);
    await assert.rejects(() => run(node), /anchor has no linked target node/);
    const stats = await statsOf(node);
    assert.deepEqual(stats.totals, { runs: 2, success: 0, partial: 0, error: 2, skipped: 0 });
    assert.equal(stats.streaks.failed, 2);
    assert.match(stats.lastFailure.error, /anchor has no linked target node/);
    assert.equal(stats.lastSuccessAt, undefined);
  });

  it('with no report kept (keep 0 and 0), the runs still count', async () => {
    const node = await create(writing, { reports: { keep: 0, keepFailed: 0 } });
    await run(node);
    await run(node);
    assert.deepEqual((await reports.listReports(node)).reports, []);
    assert.equal((await statsOf(node)).totals.runs, 2);
  });

  it('a run nobody asked the report of is not counted; resetRunStats starts over', async () => {
    const node = await create(writing);
    await executions.executeAnalysis(node);
    assert.equal(await statsOf(node), undefined);
    await run(node);
    assert.equal((await statsOf(node)).totals.runs, 1);
    assert.equal(await reports.resetRunStats(node), true);
    assert.equal(await statsOf(node), undefined);
    assert.equal(await reports.resetRunStats(node), false);
    await run(node);
    assert.equal((await statsOf(node)).totals.runs, 1);
  });

  it('keeps the last runs only, and reads back what it stored', () => {
    let stats;
    for (let index = 0; index < RUN_STATS_RECENT + 15; index++) {
      stats = addRunToStats(stats, {
        id: `r${index}`, analysisId: 'a', analysisName: 'A', startedAt: 1000 * index, finishedAt: 1000 * index + 100 + index,
        durationMs: 100 + index, referenceTime: 1000 * index, source: { kind: 'organ' }, revision: 1, moduleVersion: 'x',
        status: 'success', counts: { workNodes: 2, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 },
        effects: { history: 2, state: 0, external: 0, learn: 0 },
      });
    }
    assert.equal(stats.recent.length, RUN_STATS_RECENT);
    assert.equal(stats.totals.runs, RUN_STATS_RECENT + 15);
    assert.equal(stats.since, 0);
    const text = encodeRunStats(stats);
    assert.ok(text.length < 4000, `small enough to rewrite at every run (${text.length} characters)`);
    assert.deepEqual(decodeRunStats(text), stats);
    assert.equal(decodeRunStats('not json'), undefined);
    assert.equal(decodeRunStats(''), undefined);
    const durations = runDurations(stats);
    assert.equal(durations.count, RUN_STATS_RECENT);
    assert.equal(durations.lastMs, 100 + RUN_STATS_RECENT + 14);
    assert.equal(durations.maxMs, durations.lastMs);
    assert.ok(durations.p95Ms <= durations.maxMs && durations.p95Ms > durations.averageMs);
  });
});

describe('triggers skipped while a run is in progress', () => {
  it('skips in a row are one report that counts them, and the next run tells how many it outlasted', async () => {
    const node = await create([{ ref: 'Wait', algorithmName: 'WAIT', inputs: ['$node'] }]);
    await run(node);
    const gate = openGate();
    const long = run(node);
    await gate.reached;
    assert.equal(isAnalysisRunning(node.getId().get()), true);
    assert.equal(wouldRunOverlap(node.getId().get()), true);
    assert.equal(wouldRunOverlap(node.getId().get(), 'some-work-node'), true, 'a run on all the work nodes overlaps any other');
    for (let index = 0; index < 4; index++) await assert.rejects(() => run(node), AnalysisRunSkippedError);
    gate.release();
    await long;
    assert.equal(isAnalysisRunning(node.getId().get()), false);
    assert.equal(wouldRunOverlap(node.getId().get()), false);

    const listing = (await reports.listReports(node)).reports;
    assert.deepEqual(listing.map((r) => [r.status, r.skippedCount]), [['success', undefined], ['skipped', 4], ['success', undefined]]);
    const skipped = listing[1];
    assert.ok(skipped.startedAt <= skipped.finishedAt);
    const full = await reports.getReport(node, skipped.id);
    assert.equal(full.skippedCount, 4, 'the report itself is rewritten with the count');

    const stats = await statsOf(node);
    assert.deepEqual(stats.totals, { runs: 2, success: 2, partial: 0, error: 0, skipped: 4 });
    assert.equal(stats.lastRun.skips, 4);
    assert.equal(stats.pendingSkips, 0);
    assert.ok(stats.lastSkippedAt <= stats.lastRun.at);
  });

  it('a skip after a run that happened starts a new report', async () => {
    const node = await create([{ ref: 'Wait', algorithmName: 'WAIT', inputs: ['$node'] }]);
    for (let round = 0; round < 2; round++) {
      const gate = openGate();
      const long = run(node);
      await gate.reached;
      await assert.rejects(() => run(node), AnalysisRunSkippedError);
      await assert.rejects(() => run(node), AnalysisRunSkippedError);
      gate.release();
      await long;
    }
    const listing = (await reports.listReports(node)).reports;
    assert.deepEqual(listing.map((r) => [r.status, r.skippedCount]), [['success', undefined], ['skipped', 2], ['success', undefined], ['skipped', 2]]);
  });

  it('the run in progress is noted while it lasts, for the runs that keep their report', async () => {
    const node = await create([{ ref: 'Wait', algorithmName: 'WAIT', inputs: ['$node'] }]);
    const before = Date.now();
    const gate = openGate();
    const long = run(node);
    await gate.reached;
    const { runningSince } = await reports.getRunState(node);
    assert.ok(runningSince >= before && runningSince <= Date.now());
    gate.release();
    await long;
    assert.equal((await reports.getRunState(node)).runningSince, undefined);

    const quietGate = openGate();
    const quiet = executions.executeAnalysis(node);
    await quietGate.reached;
    assert.equal((await reports.getRunState(node)).runningSince, undefined, 'not for a run nobody keeps the report of');
    quietGate.release();
    await quiet;
  });
});

describe('the organs give signs of life', () => {
  it('a heartbeat is written in the organ record, read back, and tells whether the organ is alive', () => {
    const record = new AnalysisAssignmentModel();
    assert.equal(readOrganHeartbeat(record), undefined);
    assert.deepEqual(organStatusOf('organ-a', record, 1_000_000), { name: 'organ-a', enabled: false, analytics: [] });

    touchOrganHeartbeat(record, { at: 1_000_000, everyMs: 30_000, startedAt: 900_000, moduleVersion: '3.12.0', handling: 4 });
    assert.deepEqual(readOrganHeartbeat(record), { at: 1_000_000, everyMs: 30_000, startedAt: 900_000, moduleVersion: '3.12.0', handling: 4 });
    touchOrganHeartbeat(record, { at: 1_030_000, everyMs: 30_000 });
    assert.deepEqual(readOrganHeartbeat(record), { at: 1_030_000, everyMs: 30_000 }, 'overwritten in place');

    const heartbeat = readOrganHeartbeat(record);
    assert.equal(isHeartbeatAlive(heartbeat, 1_030_000 + 119_000), true, 'a busy sync is late, not dead');
    assert.equal(isHeartbeatAlive(heartbeat, 1_030_000 + 121_000), false);
    assert.equal(isHeartbeatAlive({ at: 0, everyMs: 600_000 }, 2_300_000), true, 'a slow organ gets four of its intervals');
    assert.equal(organStatusOf('organ-a', record, 1_030_000 + 200_000).alive, false);
  });

  it('an analysis is run by the organs in run-all mode and by those it is assigned to', () => {
    const organs = [
      { name: 'all', enabled: false, analytics: [] },
      { name: 'mine', enabled: true, analytics: ['42'] },
      { name: 'other', enabled: true, analytics: ['7'] },
    ];
    assert.deepEqual(organsRunning(organs, '42').map((o) => o.name), ['all', 'mine']);
    assert.deepEqual(organsRunning(organs.slice(1), '99'), []);
  });
});

// ─────────────────────────────────────────────────────
//  THE DIAGNOSIS
// ─────────────────────────────────────────────────────

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 11, 10, 30, 0);
const every = (ms) => [{ id: 'every', type: 'INTERVAL_TIME', intervalTimeMs: ms }];
const hourly = [{ id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }];
const cov = [{ id: 'cov', type: 'COV', blockRef: 'Temp' }];
/** Statistics after runs ending at these times ago: each `{ ago, status?, writes?, workNodes?, durationMs?, skipsBefore? }`. */
function statsAfter(runs) {
  let stats;
  for (const r of runs) {
    for (let index = 0; index < (r.skipsBefore ?? 0); index++) {
      stats = addRunToStats(stats, {
        id: 's', analysisId: 'a', analysisName: 'A', startedAt: NOW - r.ago - 10, finishedAt: NOW - r.ago - 10, durationMs: 0,
        referenceTime: NOW - r.ago, source: { kind: 'organ' }, revision: 1, moduleVersion: 'x', status: 'skipped',
        counts: { workNodes: 0, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 }, error: 'skipped: the previous run is still in progress',
      });
    }
    const status = r.status ?? 'success';
    stats = addRunToStats(stats, {
      id: 'r', analysisId: 'a', analysisName: 'A', startedAt: NOW - r.ago - (r.durationMs ?? 1000), finishedAt: NOW - r.ago,
      durationMs: r.durationMs ?? 1000, referenceTime: NOW - r.ago, source: { kind: 'organ' }, revision: 1, moduleVersion: 'x', status,
      counts: { workNodes: r.workNodes ?? 3, failedWorkNodes: 0, blockErrors: status === 'partial' ? 1 : 0, skippedBlocks: 0 },
      ...(status === 'error' ? { error: 'boom' } : {}),
      ...(status === 'partial' ? { firstFailure: 'Room: no data' } : {}),
      effects: { history: r.writes ?? 3, state: 0, external: 0, learn: 0 },
      ...(r.single ? { workNode: 'Room' } : {}),
    });
  }
  return stats;
}
const diagnose = (input) => diagnoseRunHealth({ now: NOW, active: true, since: NOW - 24 * HOUR, triggers: every(10 * MIN), ...input });
const codes = (diagnosis) => diagnosis.problems.map((problem) => problem.code);

describe('the diagnosis (runHealth)', () => {
  it('an analysis that runs on time, succeeds and writes is ok', () => {
    const diagnosis = diagnose({ stats: statsAfter([{ ago: 25 * MIN }, { ago: 15 * MIN }, { ago: 5 * MIN }]) });
    assert.equal(diagnosis.state, 'ok');
    assert.equal(diagnosis.severity, 'ok');
    assert.deepEqual(diagnosis.problems, []);
    assert.equal(diagnosis.schedule.trigger.everyMs, 10 * MIN);
    assert.deepEqual(diagnosis.durations, { count: 3, lastMs: 1000, averageMs: 1000, p95Ms: 1000, maxMs: 1000 });
  });

  it('an Inactive analysis has no problem, whatever its last runs', () => {
    const diagnosis = diagnose({ active: false, stats: statsAfter([{ ago: 50 * HOUR, status: 'error' }]) });
    assert.equal(diagnosis.state, 'inactive');
    assert.deepEqual(diagnosis.problems, []);
  });

  it('failing: its last run is in error — the reason and the streak come with it', () => {
    const diagnosis = diagnose({ stats: statsAfter([{ ago: 25 * MIN }, { ago: 15 * MIN, status: 'error' }, { ago: 5 * MIN, status: 'error' }]) });
    assert.equal(diagnosis.state, 'failing');
    assert.equal(diagnosis.severity, 'error');
    assert.equal(diagnosis.problems[0].data.error, 'boom');
    assert.equal(diagnosis.problems[0].data.failedRuns, 2);
    assert.equal(diagnosis.problems[0].data.lastSuccessAt, NOW - 25 * MIN);
  });

  it('late (interval): no run since more than twice the interval, plus a grace', () => {
    const grace = HEALTH_THRESHOLDS.lateGraceMs;
    assert.equal(diagnose({ stats: statsAfter([{ ago: 20 * MIN + grace - 1000 }]) }).state, 'ok');
    const late = diagnose({ stats: statsAfter([{ ago: 20 * MIN + grace + 1000 }]) });
    assert.equal(late.state, 'late');
    assert.equal(late.problems[0].data.expectedAt, NOW - (20 * MIN + grace + 1000) + 10 * MIN);
    assert.equal(late.problems[0].data.everyMs, 10 * MIN);
  });

  it('late: a skipped trigger is an attempt, and a run in progress is not late', () => {
    const old = statsAfter([{ ago: 3 * HOUR }]);
    assert.equal(diagnose({ stats: old }).state, 'late');
    assert.equal(diagnose({ stats: old, runningSince: NOW - 5 * MIN }).state, 'ok');
    const skippedSince = addRunToStats(old, {
      id: 's', analysisId: 'a', analysisName: 'A', startedAt: NOW - MIN, finishedAt: NOW - MIN, durationMs: 0, referenceTime: NOW - MIN,
      source: { kind: 'organ' }, revision: 1, moduleVersion: 'x', status: 'skipped',
      counts: { workNodes: 0, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 }, error: 'skipped: x',
    });
    assert.deepEqual(codes(diagnose({ stats: skippedSince })), []);
  });

  it('late: nothing was due before the analysis was updated or activated', () => {
    const old = statsAfter([{ ago: 3 * HOUR }]);
    assert.equal(diagnose({ stats: old, since: NOW - 5 * MIN }).state, 'ok', 'activated five minutes ago');
    assert.equal(diagnose({ stats: old, since: NOW - HOUR }).state, 'late');
    // Long runs get a longer grace: three times what they usually take.
    const slow = statsAfter([{ ago: 40 * MIN, durationMs: 9 * MIN }]);
    assert.equal(diagnose({ stats: slow }).state, 'ok', '2 × 10 min + 3 × 9 min of grace');
  });

  it('late (CRON): the run due at the last CRON time did not happen', () => {
    const lastHour = Date.UTC(2026, 11, 11, 10, 0, 0);
    const onTime = diagnose({ triggers: hourly, stats: statsAfter([{ ago: NOW - lastHour - 2000 }]) });
    assert.equal(onTime.state, 'ok');
    assert.equal(onTime.schedule.lastDueAt, lastHour);
    assert.equal(onTime.schedule.nextDueAt, lastHour + HOUR);
    assert.equal(onTime.schedule.trigger.everyMs, HOUR);

    const missed = diagnose({ triggers: hourly, stats: statsAfter([{ ago: NOW - lastHour + HOUR - 2000 }]) });
    assert.equal(missed.state, 'late');
    assert.equal(missed.problems[0].data.expectedAt, lastHour);

    assert.equal(diagnose({ triggers: hourly, since: lastHour + MIN, stats: statsAfter([{ ago: 3 * HOUR }]) }).state, 'ok', 'activated after that time');
    // Within the grace after the CRON time, the run may still be on its way.
    assert.equal(diagnoseRunHealth({ now: lastHour + MIN, active: true, since: lastHour - 24 * HOUR, triggers: hourly, stats: statsAfter([{ ago: NOW - lastHour + HOUR - 2000 }]) }).state, 'ok');
  });

  it('a report newer than the statistics is a run all the same (an organ on an older module)', () => {
    assert.equal(diagnose({ stats: undefined, latestReportAt: NOW - 5 * MIN }).state, 'ok');
    assert.equal(diagnose({ stats: undefined, latestReportAt: NOW - 5 * HOUR }).state, 'late');
  });

  it('never ran: told as such, late once its first run is overdue, a warning when nothing says since when', () => {
    const fresh = diagnose({ stats: undefined, since: NOW - 5 * MIN });
    assert.deepEqual([fresh.state, fresh.severity], ['never-ran', 'info']);
    assert.equal(diagnose({ stats: undefined, since: NOW - 5 * HOUR }).state, 'late');
    const unknown = diagnose({ stats: undefined, since: 0 });
    assert.deepEqual([unknown.state, unknown.severity], ['never-ran', 'warning']);
    const waiting = diagnose({ stats: undefined, triggers: cov, since: NOW - 50 * HOUR });
    assert.deepEqual([waiting.state, waiting.severity], ['never-ran', 'info']);
    assert.equal(waiting.schedule.cov, true);
    assert.equal(waiting.schedule.trigger, undefined, 'a COV trigger gives no time to be late for');
  });

  it('no trigger: Active, and nothing triggers it', () => {
    const diagnosis = diagnose({ triggers: [], stats: undefined });
    assert.deepEqual(codes(diagnosis), ['no-trigger']);
    assert.equal(diagnosis.severity, 'warning');
  });

  it('no work node: its last run found nothing to run on', () => {
    const diagnosis = diagnose({ stats: statsAfter([{ ago: 15 * MIN }, { ago: 5 * MIN, workNodes: 0, writes: 0 }]) });
    assert.deepEqual(codes(diagnosis), ['no-work-node']);
  });

  it('stopped writing: it wrote at each run, and no longer does — but an analysis that writes now and then is left alone', () => {
    const writes = (list) => statsAfter(list.map((w, index) => ({ ago: (list.length - index) * 5 * MIN, writes: w })));
    const stopped = diagnose({ stats: writes([2, 2, 2, 0, 0, 0]) });
    assert.deepEqual(codes(stopped), ['stopped-writing']);
    assert.equal(stopped.problems[0].data.emptyRuns, 3);
    assert.equal(stopped.problems[0].data.lastWriteAt, NOW - 4 * 5 * MIN);
    assert.equal(diagnose({ stats: writes([2, 2, 2, 0, 0]) }).state, 'ok', 'two empty runs are not a streak yet');
    assert.equal(diagnose({ stats: writes([0, 0, 1, 0, 0, 0, 0]) }).state, 'ok', 'a ticket now and then: it never wrote at each run');
    assert.equal(diagnose({ stats: writes([2, 2, 2, 0, 0, 0, 1]) }).state, 'ok', 'it writes again');
    assert.equal(diagnose({ stats: writes([0, 0, 0, 0]) }).state, 'ok', 'it never wrote: nothing stopped');
  });

  it('partial: its last run had blocks in error', () => {
    const diagnosis = diagnose({ stats: statsAfter([{ ago: 5 * MIN, status: 'partial' }]) });
    assert.deepEqual(codes(diagnosis), ['partial']);
    assert.equal(diagnosis.problems[0].data.error, 'Room: no data');
  });

  it('overlapping: its triggers are skipped again and again', () => {
    const diagnosis = diagnose({ stats: statsAfter([{ ago: 25 * MIN }, { ago: 15 * MIN, skipsBefore: 2 }, { ago: 5 * MIN, skipsBefore: 2 }]) });
    assert.deepEqual(codes(diagnosis), ['overlapping']);
    assert.equal(diagnosis.problems[0].data.skips, 4);
    assert.equal(diagnose({ stats: statsAfter([{ ago: 15 * MIN }, { ago: 5 * MIN, skipsBefore: 1 }]) }).state, 'ok', 'one skip is an accident');
  });

  it('stuck: a run in progress since far longer than its runs take', () => {
    const stats = statsAfter([{ ago: 5 * HOUR, durationMs: 2 * MIN }]);
    assert.equal(diagnose({ stats, runningSince: NOW - 30 * MIN }).state, 'ok', 'under an hour is never stuck');
    const stuck = diagnose({ stats, runningSince: NOW - 2 * HOUR });
    assert.equal(stuck.state, 'stuck');
    assert.equal(stuck.problems[0].data.runningForMs, 2 * HOUR);
    const slow = statsAfter([{ ago: 5 * HOUR, durationMs: 10 * MIN }]);
    assert.equal(diagnose({ stats: slow, runningSince: NOW - 2 * HOUR }).state, 'ok', 'twenty times its longest run first');
  });

  it('nobody runs it: unassigned, or its organ gives no sign of life — which also explains why it is late', () => {
    const old = statsAfter([{ ago: 3 * HOUR }]);
    const down = diagnose({ stats: old, organs: { known: 1, running: [{ name: 'organ-a', alive: false, lastSeenAt: NOW - 3 * HOUR }] } });
    assert.deepEqual(codes(down), ['organ-down']);
    assert.deepEqual(down.problems[0].data, { organs: ['organ-a'], lastSeenAt: NOW - 3 * HOUR });

    const unassigned = diagnose({ stats: old, organs: { known: 2, running: [] } });
    assert.deepEqual(codes(unassigned), ['unassigned']);

    // An organ that never wrote a heartbeat (an older one): nothing is claimed, the lateness is told.
    assert.deepEqual(codes(diagnose({ stats: old, organs: { known: 1, running: [{ name: 'old-organ' }] } })), ['late']);
    assert.deepEqual(codes(diagnose({ stats: old, organs: { known: 2, running: [{ name: 'a', alive: false }, { name: 'b', alive: true }] } })), ['late']);
    assert.deepEqual(codes(diagnose({ stats: old, organs: { known: 0, running: [] } })), ['late'], 'no organ record at all: nothing is known');
  });

  it('the most serious problem gives the state; the others follow', () => {
    const diagnosis = diagnose({
      stats: statsAfter([{ ago: 9 * HOUR }, { ago: 8 * HOUR, skipsBefore: 3, status: 'error' }]),
    });
    assert.deepEqual(codes(diagnosis), ['failing', 'late', 'overlapping']);
    assert.equal(diagnosis.state, 'failing');
  });

  it('the schedule is the most frequent time trigger; an unreadable CRON is told', () => {
    const schedule = scheduleOf([...hourly, ...every(5 * MIN), ...cov, { id: 'bad', type: 'CRON', cronExpression: 'not a cron' }], NOW);
    assert.equal(schedule.trigger.id, 'every');
    assert.equal(schedule.trigger.everyMs, 5 * MIN);
    assert.equal(schedule.cov, true);
    assert.deepEqual(schedule.unreadable, ['bad']);
    assert.equal(schedule.lastDueAt, undefined, 'the interval trigger has no due time');
  });
});

describe('the health of the analyses (AnalysisHealthService)', () => {
  it('reads each analysis and lists the most serious first', async () => {
    const contextName = 'Ctx health listing';
    const fine = await create(writing, { contextName, status: 'Active', triggers: [{ id: 'every', type: 'INTERVAL_TIME', intervalTimeMs: 600_000 }] });
    const failing = await create(writing, { contextName, status: 'Active', triggers: [{ id: 'every', type: 'INTERVAL_TIME', intervalTimeMs: 600_000 }] });
    const parked = await create(writing, { contextName });
    const idle = await create(writing, { contextName, status: 'Active' });
    await run(fine);
    await factory.updateFromJSON(failing, {
      contextName, analysisName: failing.getName().get(), status: 'Active',
      triggers: [{ id: 'every', type: 'INTERVAL_TIME', intervalTimeMs: 600_000 }], executionWorkflow: { blocks: writing },
    });
    await assert.rejects(() => run(failing), /anchor has no linked target node/);

    const context = await H.manager.getContext(contextName, graph);
    const report = await health.checkAnalyses(undefined, { contexts: [context], organs: null });
    assert.deepEqual(report.counts, { error: 1, warning: 1, info: 0, ok: 1, inactive: 1 });
    assert.deepEqual(report.analytics.map((a) => [a.analysisName, a.state]), [
      [failing.getName().get(), 'failing'],
      [idle.getName().get(), 'no-trigger'],
      [fine.getName().get(), 'ok'],
      [parked.getName().get(), 'inactive'],
    ]);
    assert.equal(report.organs, null);
    assert.equal(report.moduleVersion, H.mod.VERSION);

    const ok = report.analytics[2];
    assert.equal(ok.active, true);
    assert.equal(ok.contextName, contextName);
    assert.equal(ok.nodeId, fine.getId().get());
    assert.deepEqual(ok.triggers, [{ id: 'every', type: 'INTERVAL_TIME', intervalTimeMs: 600_000 }]);
    assert.equal(ok.stats.totals.runs, 1);
    assert.equal(ok.lastReport.status, 'success');
    assert.equal(ok.durations.count, 1);
    assert.equal(ok.organs, undefined);
    assert.match(report.analytics[0].problems[0].data.error, /anchor has no linked target node/);

    // With the organs' records: an organ that stopped explains what does not run.
    const organs = [{ name: 'organ-a', enabled: false, analytics: [], heartbeat: { at: report.now - 3_600_000, everyMs: 30_000 }, alive: false }];
    const one = await health.checkAnalysis(fine, { organs, contextNode: context });
    assert.equal(one.organs, undefined, 'without a server id, which organ runs it cannot be told');
  });

  it('the status change is stamped only when the status changes', async () => {
    const node = await create(writing);
    assert.equal(H.manager.getStatusChangedAt(node), 0, 'created Inactive: never changed');
    await factory.patchAnalysis(node, { status: 'Inactive' });
    assert.equal(H.manager.getStatusChangedAt(node), 0);
    const before = Date.now();
    await factory.patchAnalysis(node, { status: 'Active' });
    const stamped = H.manager.getStatusChangedAt(node);
    assert.ok(stamped >= before);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await factory.patchAnalysis(node, { status: 'Active' });
    assert.equal(H.manager.getStatusChangedAt(node), stamped, 'the same status again is not a change');
    const active = await create(writing, { status: 'Active' });
    assert.ok(H.manager.getStatusChangedAt(active) > 0, 'created Active: activated then');
  });
});
