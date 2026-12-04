'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { Model } = require('spinal-core-connectorjs_type');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const { SpinalServiceTimeseries, SpinalTimeSeries } = require('spinal-model-timeseries');

const HOUR = 3_600_000;
const QUARTER = 900_000;
const timeseries = new SpinalServiceTimeseries();
const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
const replays = new H.mod.AnalysisReplayService(H.manager, H.mod.ALGORITHM_REGISTRY);
const executions = new H.AnalysisExecutionService(H.manager, H.mod.ALGORITHM_REGISTRY);

// The last full hour: every replay below ends there, so a test crossing the hour still counts
// the same runs.
const BASE = Math.floor(Date.now() / HOUR) * HOUR;

/** A node shaped like a BMS endpoint, keeping `historyDays` days of history (-1: everything). */
async function makeEndpoint(name, currentValue = 0, historyDays = -1) {
  const element = new Model();
  element.add_attr({ currentValue, unit: 'kWh' });
  const node = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type: 'BmsEndpoint' }, element));
  await attributeService.addAttributeByCategoryName(node, 'default', 'timeSeries maxDay', String(historyDays));
  return node;
}

async function pointsOf(endpoint, from = 0, to = Date.now() + HOUR) {
  const children = await endpoint.getChildren([SpinalTimeSeries.relationName]);
  if (children.length === 0) return [];
  const series = await children[0].element.load();
  return series.getFromIntervalTime(from, to);
}

/**
 * A floor with an energy meter (an index, a point every 15 min for 4 days) and the point the
 * analytic writes the consumption of the past hour to. Returns them, and the index by time.
 */
async function makeFloor(name, outputHistoryDays = -1) {
  const floor = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type: 'geographicFloor' }, undefined));
  const meter = await makeEndpoint(`Compteur ${name}`);
  const output = await makeEndpoint(`Conso ${name}`, 0, outputHistoryDays);
  await floor.addChild(meter, 'hasBmsEndpoint', PTR_LST);
  await floor.addChild(output, 'hasBmsEndpoint', PTR_LST);

  const indexAt = new Map();
  let index = 1000;
  const first = BASE - 4 * 24 * HOUR;
  for (let time = first; time <= BASE + HOUR; time += QUARTER) {
    if (time > first) index += (10 + (Math.floor(time / HOUR) % 5)) / 4; // 10 to 14 kWh an hour
    indexAt.set(time, index);
    await timeseries.insertFromEndpoint(meter.getId().get(), index, time);
  }
  return { floor, meter, output, indexAt };
}

/** The analytic of the request: every hour, the consumption of the hour before, written to a point. */
const consumptionConfig = (floor, analysisName, triggers = [{ id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }]) => ({
  contextName: 'Ctx replay',
  analysisName,
  anchorNodeId: floor.getId().get(),
  triggers,
  executionWorkflow: { blocks: [
    { ref: 'Meter', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], parameters: { regex: 'hasBmsEndpoint', regexFilter: '^Compteur' } },
    { ref: 'Output', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], parameters: { regex: 'hasBmsEndpoint', regexFilter: '^Conso' } },
    { ref: 'Last hour', algorithmName: 'GET_ENDPOINT_TIMESERIES', inputs: ['Meter'], parameters: { lastHours: 1, includeValueAtBegin: true } },
    { ref: 'kWh', algorithmName: 'TIMESERIES_DELTA', inputs: ['Last hour'] },
    { ref: 'Write', algorithmName: 'PUSH_ENDPOINT_VALUE', inputs: ['Output', 'kWh'] },
    { ref: 'Stamp', algorithmName: 'SET_ATTRIBUTE', inputs: ['$node', 'kWh'], parameters: { categoryName: 'Conso', label: 'Dernière heure', createIfNotExist: true } },
    { ref: 'To', algorithmName: 'FORMAT_STRING', parameters: { template: 'ops@corp.com' } },
    { ref: 'Mail', algorithmName: 'SEND_MAIL', inputs: ['To'], parameters: { subject: 'Conso', body: 'Consommation calculée' } },
    { ref: 'Logged', algorithmName: 'LOG', inputs: ['Mail'] },
  ] },
});

async function createAnalysis(config) {
  assert.deepEqual(H.factory.validateConfig(config), []);
  const graph = new H.SpinalGraph(`replay-${config.analysisName}`);
  await H.SpinalGraphService.setGraph(graph);
  return (await H.createAndLoad(config, graph)).node;
}

const sent = [];
before(() => H.mod.setMailSender(async (message) => {
  sent.push(message);
  return { messageId: `<m${sent.length}@test>` };
}));
after(() => H.mod.setMailSender());

describe('replay: catch up the hourly consumption of the last 3 days', () => {
  let floor;
  let analysis;
  const from = BASE - 72 * HOUR;
  const expected = (time) => floor.indexAt.get(time) - floor.indexAt.get(time - HOUR);

  before(async () => {
    floor = await makeFloor('Étage 1');
    analysis = await createAnalysis(consumptionConfig(floor.floor, 'Conso étage 1'));
  });

  it('plans one run per hour, and names the blocks a replay treats apart', async () => {
    const plan = await replays.planReplay(analysis, { from, to: BASE });
    assert.deepEqual(plan.problems, []);
    assert.equal(plan.runs.length, 73);
    assert.equal(plan.runs[0].time, from);
    assert.equal(plan.runs.at(-1).time, BASE);
    assert.ok(plan.runs.every((run, i) => run.time === from + i * HOUR && run.triggerId === 'hourly' && run.triggerType === 'CRON'));
    assert.deepEqual(plan.triggers, [{ id: 'hourly', type: 'CRON', schedule: '0 * * * *', runs: 73 }]);
    assert.deepEqual(
      plan.blocks.map((note) => [note.block, note.algorithm, note.behaviour]),
      [['Write', 'PUSH_ENDPOINT_VALUE', 'history'], ['Stamp', 'SET_ATTRIBUTE', 'state'], ['Mail', 'SEND_MAIL', 'external']]
    );
  });

  it('a preview computes each hour and lists the points, but writes, sets and sends nothing', async () => {
    const result = await replays.replay(analysis, { from, to: BASE, mode: 'preview' });
    assert.equal(result.done, 73);
    assert.equal(result.cancelled, false);
    assert.deepEqual(result.writes.map((write) => [write.date, write.value]), result.runs.map((run) => [run.time, expected(run.time)]));
    assert.ok(result.writes.every((write) => write.written === false && write.target === 'Conso Étage 1' && write.block === 'Write' && write.workNode === 'Étage 1'));
    assert.ok(result.runs.every((run) => run.heldBack === 2 && run.blockErrors === 0 && run.failedWorkNodes === 0));
    assert.deepEqual(await pointsOf(floor.output), []);
    assert.equal((await floor.output.getElement()).currentValue.get(), 0);
    assert.equal(await attributeService.findOneAttributeInCategory(floor.floor, 'Conso', 'Dernière heure'), -1);
    assert.equal(sent.length, 0);
  });

  it('a catch-up writes each hour\'s point at its time; the newest becomes the current value', async () => {
    const runs = [];
    const result = await replays.replay(analysis, { from, to: BASE, mode: 'write', onRun: (run, done, total) => runs.push([done, total]) });
    assert.deepEqual(runs.at(-1), [73, 73]);
    const points = await pointsOf(floor.output);
    assert.deepEqual(points.map((p) => [p.date, p.value]), result.runs.map((run) => [run.time, expected(run.time)]));
    assert.ok(result.writes.every((write) => write.written));
    assert.equal((await floor.output.getElement()).currentValue.get(), expected(BASE));
    assert.equal(sent.length, 0, 'no mail from the past');
  });

  it('a second catch-up over the same period overwrites the same points: no duplicates', async () => {
    await replays.replay(analysis, { from, to: BASE, mode: 'write' });
    assert.equal((await pointsOf(floor.output)).length, 73);
  });
});

describe('replay: what is already there', () => {
  it('overwrites the point a live run stamped a few ms after its slot, instead of adding a twin', async () => {
    const { floor, output, indexAt } = await makeFloor('Étage 2');
    const analysis = await createAnalysis(consumptionConfig(floor, 'Conso étage 2'));
    // The live organ stamps "now": its run of the BASE slot fired 15 ms late.
    await executions.executeAnalysis(analysis, { referenceTime: BASE + 15 });
    sent.length = 0;
    assert.deepEqual((await pointsOf(output)).map((p) => p.date), [BASE + 15]);

    await replays.replay(analysis, { from: BASE - 2 * HOUR, to: BASE, mode: 'write' });
    const points = await pointsOf(output);
    assert.deepEqual(points.map((p) => p.date), [BASE - 2 * HOUR, BASE - HOUR, BASE + 15]);
    assert.equal(points.at(-1).value, indexAt.get(BASE) - indexAt.get(BASE - HOUR));
  });

  it('leaves the current value alone when the history already has a newer point', async () => {
    const { floor, output } = await makeFloor('Étage 3');
    const analysis = await createAnalysis(consumptionConfig(floor, 'Conso étage 3'));
    await timeseries.insertFromEndpoint(output.getId().get(), 42, BASE + 60_000);
    (await output.getElement()).currentValue.set(42);
    await replays.replay(analysis, { from: BASE - 3 * HOUR, to: BASE - HOUR, mode: 'write' });
    assert.equal((await pointsOf(output)).length, 4);
    assert.equal((await output.getElement()).currentValue.get(), 42);
  });

  it('does not write what the point\'s history would delete at once, and says why', async () => {
    const { floor, output } = await makeFloor('Étage 4', 2);
    const analysis = await createAnalysis(consumptionConfig(floor, 'Conso étage 4'));
    const result = await replays.replay(analysis, { from: BASE - 72 * HOUR, to: BASE, mode: 'write' });
    const cutoff = Date.now() - 2 * 24 * HOUR;
    const dayStart = (time) => new Date(time).setUTCHours(0, 0, 0, 0);
    const kept = result.writes.filter((write) => write.written);
    const dropped = result.writes.filter((write) => !write.written);
    assert.ok(dropped.length > 0 && kept.length > 0);
    assert.ok(dropped.every((write) => dayStart(write.date) <= cutoff && write.reason === 'history kept: 2 day(s)'));
    assert.ok(kept.every((write) => dayStart(write.date) > cutoff));
    assert.deepEqual((await pointsOf(output)).map((p) => p.date), kept.map((write) => write.date));
    assert.ok(result.notes.some((note) => note.message.startsWith('« Conso Étage 4 » keeps 2 day(s) of history')));
  });
});

describe('replay: reading values in the past', () => {
  it('an endpoint\'s current value reads, in a replay, the value it had at the run\'s time', async () => {
    const sensor = await makeEndpoint('Sonde', 99);
    for (const [hoursAgo, value] of [[3, 20], [2, 25], [1, 30]]) {
      await timeseries.insertFromEndpoint(sensor.getId().get(), value, BASE - hoursAgo * HOUR);
    }
    const notes = [];
    const journal = { write() {}, note: (message) => notes.push(message) };
    const read = (referenceTime) =>
      algo('ENDPOINT_NODE_CURRENT_VALUE').run(sensor, {}, { execution: { referenceTime, replay: { mode: 'preview', journal } } });
    assert.equal(await read(BASE - 90 * 60_000), 25);
    assert.equal(await read(BASE - 2 * HOUR), 25);
    assert.equal(await algo('ENDPOINT_NODE_CURRENT_VALUE').run(sensor, {}, { execution: { referenceTime: BASE - 90 * 60_000 } }), 99, 'a live run reads the current value');
    assert.equal(await read(BASE - 10 * HOUR), 99, 'no history that far back: the current value');
    assert.deepEqual(notes, ['ENDPOINT_NODE_CURRENT_VALUE: « Sonde » has no history at the time of some replayed runs — they read its current value.']);
  });

  it('a boolean endpoint reads back true / false (its history keeps 1 / 0); text has no history', async () => {
    const door = await makeEndpoint('Porte', false);
    await timeseries.insertFromEndpoint(door.getId().get(), true, BASE - 2 * HOUR);
    await timeseries.insertFromEndpoint(door.getId().get(), false, BASE - HOUR);
    const mode = await makeEndpoint('Mode', 'ECO');
    const notes = [];
    const context = (referenceTime) => ({ execution: { referenceTime, replay: { mode: 'preview', journal: { write() {}, note: (m) => notes.push(m) } } } });
    const read = (node, referenceTime) => algo('ENDPOINT_NODE_CURRENT_VALUE').run(node, {}, context(referenceTime));
    assert.equal(await read(door, BASE - 90 * 60_000), true);
    assert.equal(await read(door, BASE - 30 * 60_000), false);
    assert.equal(await read(mode, BASE - 90 * 60_000), 'ECO');
    assert.deepEqual(notes, ['ENDPOINT_NODE_CURRENT_VALUE: « Mode » holds text, which a timeseries does not keep — replayed runs read its current value.']);
  });

  it('an HTTP GET runs in a replay (it reads), any other method does not (it acts)', () => {
    const curl = algo('CURL_REQUEST');
    assert.equal(H.core.replayBehaviourOf(curl, { curl: 'curl https://api.example.com/weather?at=1' }), 'present');
    assert.equal(H.core.replayBehaviourOf(curl, {}, 'curl -X HEAD https://example.com'), 'present');
    assert.equal(H.core.replayBehaviourOf(curl, { curl: 'curl -d "a=1" https://example.com/hook' }), 'external');
    assert.equal(H.core.replayBehaviourOf(curl, {}, undefined), 'external', 'unknown command: held back');
  });
});

describe('replay: blocks held back', () => {
  it('a held-back block\'s dependents are skipped, under the "stop" policy too', async () => {
    const config = {
      contextName: 'Ctx replay', analysisName: 'Held back', anchorNodeId: H.createAnchor('Salle').id,
      executionWorkflow: { blocks: [
        { ref: 'Ten', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 10 } },
        { ref: 'Set', algorithmName: 'SET_ATTRIBUTE', inputs: ['$node', 'Ten'], parameters: { categoryName: 'C', label: 'L', createIfNotExist: true } },
        { ref: 'After set', algorithmName: 'LOG', inputs: ['Set'] },
        { ref: 'Double', algorithmName: 'MULTIPLY_PARAM', inputs: ['Ten'], parameters: { value: 2 } },
      ] },
    };
    const { dag } = await H.createAndLoad(config, new H.SpinalGraph('held-back'));
    const context = {
      workNode: { fake: 'workNode' },
      failures: [],
      inputRegisters: new Map(),
      blockOutputs: new Map(),
      execution: { referenceTime: BASE, errorPolicy: 'stop', replay: { mode: 'write', journal: { write() {}, note() {} } } },
    };
    await H.makeExecutor(H.mod.ALGORITHM_REGISTRY).executeDAG(dag, context);
    assert.deepEqual(
      context.failures.map((f) => [f.blockName, f.reason, f.replay ?? (f.blockedBy === H.blockByName(dag, 'Set').id)]),
      [['Set', 'replay', 'state'], ['After set', 'skipped', true]]
    );
    assert.equal(H.outputOf(dag, context, 'Double'), 20);
  });
});

describe('replay: what cannot be replayed', () => {
  let floor;
  before(async () => {
    floor = (await makeFloor('Étage 5')).floor;
  });
  const plan = async (triggers, request) =>
    replays.planReplay(await createAnalysis(consumptionConfig(floor, `Plan ${JSON.stringify(triggers)}`, triggers)), request);

  it('COV triggers: they fire on changes, not on a schedule', async () => {
    const result = await plan([{ type: 'COV', inputRegister: 'I0' }], { from: BASE - HOUR });
    assert.deepEqual(result.runs, []);
    assert.equal(result.ignoredTriggers.length, 1);
    assert.match(result.problems.join(' '), /only has COV triggers/);
  });

  it('a period in the future, backwards, or giving too many runs', async () => {
    const hourly = [{ type: 'CRON', cronExpression: '0 * * * *' }];
    assert.match((await plan(hourly, { from: Date.now() + HOUR })).problems.join(' '), /in the future/);
    assert.match((await plan(hourly, { from: BASE, to: BASE - HOUR })).problems.join(' '), /"from" must be before "to"/);
    assert.match((await plan(hourly, { from: 'not a date' })).problems.join(' '), /"from" is not a date/);
    const everyMinute = await plan([{ type: 'CRON', cronExpression: '* * * * *' }], { from: BASE - 72 * HOUR, to: BASE });
    assert.match(everyMinute.problems.join(' '), /More than 2000 runs/);
    assert.equal(everyMinute.runs.length, 2000);
    await assert.rejects(
      replays.replay(await createAnalysis(consumptionConfig(floor, 'Too many', [{ type: 'CRON', cronExpression: '* * * * *' }])), { from: BASE - 72 * HOUR, to: BASE, mode: 'preview' }),
      /More than 2000 runs/
    );
  });

  it('an invalid cron expression, an unknown trigger id', async () => {
    assert.match((await plan([{ id: 'bad', type: 'CRON', cronExpression: '61 * * * *' }], { from: BASE - HOUR })).problems.join(' '), /CRON trigger "bad": invalid cron expression "61 \* \* \* \*"/);
    assert.match((await plan([{ id: 'a', type: 'CRON', cronExpression: '0 * * * *' }], { from: BASE - HOUR, triggerIds: ['b'] })).problems.join(' '), /no trigger "b"/);
  });

  it('reads a CRON expression in the time zone asked, else in the process\'s, like the organ', async () => {
    const daily = [{ type: 'CRON', cronExpression: '0 9 * * *' }];
    const newYork = await plan(daily, { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 3), timeZone: 'America/New_York' });
    assert.equal(newYork.timeZone, 'America/New_York');
    assert.deepEqual(newYork.runs.map((run) => new Date(run.time).toISOString()), ['2026-12-01T14:00:00.000Z', '2026-12-02T14:00:00.000Z']);
    const local = await plan(daily, { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 3) });
    assert.equal(local.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.ok(local.runs.every((run) => new Date(run.time).getHours() === 9));
  });

  it('INTERVAL_TIME runs on whole multiples of the interval; two schedules at the same time run once', async () => {
    const result = await plan(
      [{ id: 'quarter', type: 'INTERVAL_TIME', intervalTimeMs: QUARTER }, { id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }],
      { from: BASE - HOUR + 1, to: BASE }
    );
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.runs.map((run) => [run.time - BASE, run.triggerId]), [
      [-45 * 60_000, 'quarter'], [-30 * 60_000, 'quarter'], [-15 * 60_000, 'quarter'], [0, 'quarter'],
    ]);
  });
});

describe('replay jobs: start, follow, cancel', () => {
  let analysis;
  before(async () => {
    const { floor } = await makeFloor('Étage 6');
    analysis = await createAnalysis(consumptionConfig(floor, 'Conso étage 6'));
  });
  const settle = async (id) => {
    for (let i = 0; i < 200; i++) {
      const job = replays.getReplayJob(id);
      if (job.status !== 'running') return job;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('the job never finished');
  };

  it('runs in the background; a client can fetch only the runs and writes it does not have', async () => {
    const started = await replays.startReplay(analysis, { from: BASE - 5 * HOUR, to: BASE, mode: 'preview' });
    assert.equal(started.status, 'running');
    assert.equal(started.total, 6);
    const done = await settle(started.id);
    assert.equal(done.status, 'done');
    assert.equal(done.done, 6);
    const tail = replays.getReplayJob(started.id, { runsFrom: 4, writesFrom: 5 });
    assert.deepEqual(tail.runs.map((run) => run.time), [BASE - HOUR, BASE]);
    assert.deepEqual(tail.writes.map((write) => write.date), [BASE]);
    assert.equal(tail.writesListed, 6);
  });

  it('one replay of an analysis at a time; a cancelled job stops after the run in progress', async () => {
    const started = await replays.startReplay(analysis, { from: BASE - 48 * HOUR, to: BASE, mode: 'preview' });
    await assert.rejects(replays.startReplay(analysis, { from: BASE - HOUR, mode: 'preview' }), /already running/);
    replays.cancelReplay(started.id);
    const job = await settle(started.id);
    assert.equal(job.status, 'cancelled');
    assert.ok(job.done < job.total, `${job.done} of ${job.total}`);
  });

  it('lets the server answer between runs: a timer set at the start fires long before the end', async () => {
    const started = await replays.startReplay(analysis, { from: BASE - 48 * HOUR, to: BASE, mode: 'preview' });
    const doneWhenTimerFired = await new Promise((resolve) => setTimeout(() => resolve(replays.getReplayJob(started.id).done), 0));
    const job = await settle(started.id);
    assert.equal(job.status, 'done');
    assert.ok(doneWhenTimerFired < job.total / 2, `the timer fired after ${doneWhenTimerFired} of ${job.total} runs`);
  });

  it('refuses to start what cannot run, and keeps no job for it', async () => {
    await assert.rejects(replays.startReplay(analysis, { from: Date.now() + HOUR, mode: 'preview' }), /in the future/);
    assert.equal(replays.getReplayJob('nope'), undefined);
  });
});

describe('replay: the catalog says what each block does in a replay', () => {
  it('tags the blocks that write, act, or read the present', () => {
    const catalog = H.mod.getAlgorithmCatalog('en');
    const byName = new Map(Object.values(catalog.algorithms).flat().map((algorithm) => [algorithm.name, algorithm]));
    assert.equal(byName.get('PUSH_ENDPOINT_VALUE').replay, 'history');
    assert.equal(byName.get('SEND_MAIL').replay, 'external');
    assert.equal(byName.get('SET_ATTRIBUTE').replay, 'state');
    assert.equal(byName.get('GET_ATTRIBUTE').replay, 'present');
    assert.equal(byName.get('ENDPOINT_NODE_CURRENT_VALUE').replay, 'rewind');
    assert.equal(byName.get('CURL_REQUEST').replay, 'depends');
    assert.equal('replay' in byName.get('TIMESERIES_DELTA'), false);
  });
});
