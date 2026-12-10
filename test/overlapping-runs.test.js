'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { AnalysisRunSkippedError, RUN_IN_PROGRESS_REASON, tryStartRun } = H.mod;

/**
 * A trigger that fires while a run of the same analysis is still in progress (in this process) is
 * skipped, and its report says so. Dry runs and replays do not take part.
 */

/** A block that waits until the test lets it go: a run in progress, for as long as the test wants. */
const gates = [];
function openGate() {
  let release;
  const reached = new Promise((resolveReached) => {
    gates.push({ reached: resolveReached, done: new Promise((resolve) => { release = resolve; }) });
  });
  return { reached, release: () => release() };
}
const registry = H.makeRegistry({
  WAIT: H.fakeAlgorithm('WAIT', async () => {
    const gate = gates.shift();
    if (!gate) return 'no wait';
    gate.reached();
    await gate.done;
    return 'waited';
  }),
  BREAKS: H.fakeAlgorithm('BREAKS', async () => { throw new Error('boom'); }),
});
const factory = H.makeFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const reports = H.mod.spinalAnalysisReportService;
const graph = new H.SpinalGraph('overlapping-runs');
const organ = { kind: 'organ', name: 'organ-test' };
const hourly = { id: 'hourly', type: 'CRON' };

let count = 0;
async function create(extra = {}) {
  const anchor = H.createAnchor('Building');
  const rooms = [H.createAnchor('Room A').node, H.createAnchor('Room B').node];
  return {
    rooms,
    node: await factory.createFromJSON({
      contextName: 'Ctx overlap', analysisName: `overlap ${++count}`, anchorNodeId: anchor.id,
      executionWorkflow: { blocks: [{ ref: 'Wait', algorithmName: 'WAIT', inputs: ['$node'] }] },
      ...extra,
    }, graph),
  };
}

const statuses = async (node) => (await reports.listReports(node)).reports.map((r) => [r.status, r.error ?? '']);

describe('overlapping runs of an analysis', () => {
  it('a run that starts while the previous one is in progress is skipped, and kept as such', async () => {
    const { node } = await create();
    const gate = openGate();
    const first = executions.executeAnalysis(node, { report: organ, trigger: hourly });
    await gate.reached;

    await assert.rejects(
      () => executions.executeAnalysis(node, { report: organ, trigger: hourly }),
      (error) => error instanceof AnalysisRunSkippedError && error.message === 'skipped: the previous run is still in progress'
    );
    gate.release();
    const done = await first;
    assert.equal(done.results[0].executionOutputs.Wait, 'waited', 'the first run went on to its end');

    // Newest first: the first run finished after the skip.
    assert.deepEqual(await statuses(node), [['success', ''], ['skipped', `skipped: ${RUN_IN_PROGRESS_REASON}`]]);
    const skipped = (await reports.listReports(node)).reports[1];
    assert.deepEqual(skipped.trigger, hourly);
    assert.deepEqual(skipped.counts, { workNodes: 0, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 });
  });

  it('the next trigger runs once the previous run is over — even one that failed', async () => {
    const { node } = await create();
    await executions.executeAnalysis(node, { report: organ });
    await executions.executeAnalysis(node, { report: organ });

    const broken = await factory.createFromJSON({
      contextName: 'Ctx overlap', analysisName: `overlap ${++count}`,
      executionWorkflow: { blocks: [{ ref: 'Wait', algorithmName: 'WAIT', inputs: ['$node'] }] },
    }, graph);
    await assert.rejects(() => executions.executeAnalysis(broken), /anchor has no linked target node/);
    await assert.rejects(() => executions.executeAnalysis(broken), /anchor has no linked target node/, 'not "skipped"');
  });

  it('without a report asked for, the run is skipped all the same, and nothing is kept', async () => {
    const { node } = await create();
    const gate = openGate();
    const first = executions.executeAnalysis(node);
    await gate.reached;
    await assert.rejects(() => executions.executeAnalysis(node), AnalysisRunSkippedError);
    gate.release();
    await first;
    assert.deepEqual(await statuses(node), []);
  });

  it('dry runs do not take part: they run beside a run in progress, and do not stop one', async () => {
    const { node } = await create();
    const gate = openGate();
    const first = executions.executeAnalysis(node, { report: organ });
    await gate.reached;
    const dry = await executions.executeAnalysis(node, { dryRun: true });
    assert.equal(dry.results[0].executionOutputs.Wait, 'no wait');
    // Nor do the runs of a replay (a catch-up of past times).
    const replayed = await executions.executeAnalysis(node, {
      referenceTime: Date.now() - 3_600_000,
      replay: { mode: 'preview', journal: { write() {}, note() {} } },
    });
    assert.equal(replayed.results[0].success, true);
    gate.release();
    await first;

    const dryGate = openGate();
    const longDry = executions.executeAnalysis(node, { dryRun: true });
    await dryGate.reached;
    const live = await executions.executeAnalysis(node, { report: organ });
    assert.equal(live.results[0].success, true);
    dryGate.release();
    await longDry;
  });

  it('a COV run on one work node: skipped beside a full run or a run on the same work node, not beside another work node', async () => {
    // Six runs: keep them all.
    const { node, rooms: [roomA, roomB] } = await create({ reports: { keep: 10 } });
    const cov = { type: 'COV', inputRegister: 'I0' };

    const gate = openGate();
    const full = executions.executeAnalysis(node, { report: organ, trigger: hourly });
    await gate.reached;
    await assert.rejects(() => executions.executeAnalysisForWorkNode(node, roomA, { report: organ, trigger: cov }), AnalysisRunSkippedError);
    gate.release();
    await full;

    const gateA = openGate();
    const onA = executions.executeAnalysisForWorkNode(node, roomA, { report: organ, trigger: cov });
    await gateA.reached;
    const onB = await executions.executeAnalysisForWorkNode(node, roomB, { report: organ, trigger: cov });
    assert.equal(onB.results[0].workNodeName, 'Room B', 'another work node runs');
    await assert.rejects(() => executions.executeAnalysisForWorkNode(node, roomA, { report: organ, trigger: cov }), AnalysisRunSkippedError);
    await assert.rejects(() => executions.executeAnalysis(node, { report: organ, trigger: hourly }), AnalysisRunSkippedError);
    gateA.release();
    await onA;

    const skippedOn = (await reports.listReports(node)).reports.filter((r) => r.status === 'skipped').map((r) => r.workNode ?? '(all)');
    assert.deepEqual(skippedOn.sort(), ['(all)', 'Room A', 'Room A']);
  });

  it('a skipped run is not a failed run: keepFailed does not keep it', async () => {
    const { node } = await create({ reports: { keep: 0, keepFailed: 5 } });
    const gate = openGate();
    const first = executions.executeAnalysis(node, { report: organ });
    await gate.reached;
    await assert.rejects(() => executions.executeAnalysis(node, { report: organ }), AnalysisRunSkippedError);
    gate.release();
    await first;
    assert.deepEqual(await statuses(node), []);
  });

  it('tryStartRun: the rule, on its own', () => {
    const full = tryStartRun('analysis-x');
    assert.equal(tryStartRun('analysis-x'), undefined);
    assert.equal(tryStartRun('analysis-x', 'room-a'), undefined);
    const other = tryStartRun('analysis-y');
    assert.ok(other, 'another analysis is free');
    full();
    full(); // a second call changes nothing
    const onA = tryStartRun('analysis-x', 'room-a');
    const onB = tryStartRun('analysis-x', 'room-b');
    assert.ok(onA && onB);
    assert.equal(tryStartRun('analysis-x'), undefined);
    onA();
    onB();
    other();
    const again = tryStartRun('analysis-x');
    assert.ok(again);
    again();
  });
});
