'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { Model } = require('spinal-core-connectorjs_type');
const { SpinalGraphService } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const AnalysisSimulationService = require('../dist/services/AnalysisSimulationService').default;
const { AnalysisConfigError } = require('../dist/services/AnalysisSimulationService');

/**
 * Runs that write nothing: a dry run of an analysis (executeAnalysis with dryRun), and the
 * simulation of a config that is not created (AnalysisSimulationService).
 */

let pings = 0;
const real = (name) => H.mod.ALGORITHM_DEFINITIONS.find((a) => a.name === name);
// A stand-in that keeps what the real block declares (its replay and dry-run behaviour).
const tagged = (name, run) => H.core.createAlgorithm({ ...real(name), run });

const rooms = [H.createAnchor('Salle 1').node, H.createAnchor('Salle 2').node];
let endpoint;
const registry = H.makeRegistry({
  GET_NODE_CHILDREN: H.fakeAlgorithm('GET_NODE_CHILDREN', async () => rooms),
  PING: tagged('PING', async () => { pings++; return true; }),
  SEND_MAIL: tagged('SEND_MAIL', async () => { throw new Error('mail sent'); }),
  ENDPOINT: H.fakeAlgorithm('ENDPOINT', async () => endpoint),
  RECIPIENT: H.fakeAlgorithm('RECIPIENT', async () => 'ops@example.com'),
  SAME: H.fakeAlgorithm('SAME', async (input) => input),
});
const factory = H.makeFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const simulations = new AnalysisSimulationService(H.manager, registry);
const graph = new H.SpinalGraph('dry-run');
const anchor = H.createAnchor('Bâtiment');

const blocks = [
  { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'hasRoom' } },
  { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'After flag', blocks: [
    { ref: 'Flag', algorithmName: 'SET_ATTRIBUTE_PARAM', inputs: ['room'], parameters: { categoryName: 'default', label: 'alerte', value: 'oui', createIfNotExist: true } },
    { ref: 'After flag', algorithmName: 'SAME', inputs: ['Flag'] },
  ] } },
  { ref: 'Meter', algorithmName: 'ENDPOINT' },
  { ref: 'Forty-two', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 42 } },
  { ref: 'Push', algorithmName: 'PUSH_ENDPOINT_VALUE', inputs: ['Meter', 'Forty-two'] },
  { ref: 'Ping', algorithmName: 'PING', parameters: { host: '127.0.0.1' } },
  { ref: 'To', algorithmName: 'RECIPIENT' },
  { ref: 'Mail', algorithmName: 'SEND_MAIL', inputs: ['To'], parameters: { subject: 'Alerte', body: 'Trop chaud' } },
];
let count = 0;
const config = (extra = {}) => ({ contextName: 'Ctx dry run', analysisName: `dry ${++count}`, anchorNodeId: anchor.id, executionWorkflow: { blocks }, ...extra });

async function freshEndpoint() {
  const element = new Model();
  element.add_attr({ currentValue: 20 });
  endpoint = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name: 'Temp', type: 'BmsEndpoint' }, element));
  return element;
}
const alerte = async (room) => (await attributeService.getAttributesByCategory(room, 'default'))
  .find((attribute) => attribute.label.get() === 'alerte')?.value?.get();
const failuresOf = (result) => result.results[0].blockFailures.map((f) => [f.blockName, f.reason]);

/** What a dry run and a simulation both give for `blocks`, checked the same way. */
async function checkWritesNothing(result, element, before) {
  // Nothing written: no attribute, the current value as it was, no mail, but the PING ran.
  for (const room of rooms) assert.equal(await alerte(room), undefined);
  assert.equal(element.currentValue.get(), 20);
  assert.equal(pings, before.pings + 1, 'PING only checks: it runs');

  assert.deepEqual(failuresOf(result), [
    ['Flag', 'dryRun'], ['After flag', 'skipped'], ['Flag', 'dryRun'], ['After flag', 'skipped'], ['Mail', 'dryRun'],
  ]);
  const [flag] = result.results[0].blockFailures;
  assert.equal(flag.dryRun.behaviour, 'held');
  assert.equal(flag.dryRun.input.name, 'Salle 1', 'what it would have been given, made JSON-safe');
  assert.deepEqual(flag.dryRun.parameters, { categoryName: 'default', label: 'alerte', value: 'oui', createIfNotExist: true });
  assert.deepEqual(flag.within.map((step) => [step.blockName, step.index, step.item]), [['Each', 0, 'Salle 1']]);
  const mail = result.results[0].blockFailures.find((f) => f.blockName === 'Mail');
  assert.equal(mail.dryRun.input, 'ops@example.com');

  assert.equal(result.dryRun.writes.length, 1);
  const [write] = result.dryRun.writes;
  assert.deepEqual(
    { target: write.target, count: write.count, currentValue: write.currentValue, block: write.block, workNode: write.workNode },
    { target: 'Temp', count: 1, currentValue: 42, block: 'Push', workNode: 'Bâtiment' }
  );
  assert.deepEqual(write.points, [{ date: result.referenceTime, value: 42 }]);
  assert.equal(result.results[0].executionOutputs.Push, 42, 'the history block still gives its value downstream');
}

describe('runs that write nothing', () => {
  it('a dry run: what writes does not run and says what it would have been given; points are listed', async () => {
    const element = await freshEndpoint();
    const node = await factory.createFromJSON(config(), graph);
    const before = { pings };
    const result = await executions.executeAnalysis(node, { dryRun: true });
    await checkWritesNothing(result, element, before);
  });

  it('a dry run keeps no report, and cannot be a replay', async () => {
    await freshEndpoint();
    const node = await factory.createFromJSON(config(), graph);
    await executions.executeAnalysis(node, { dryRun: true, report: { kind: 'api' } });
    assert.deepEqual((await H.mod.spinalAnalysisReportService.listReports(node)).reports, []);
    await assert.rejects(
      () => executions.executeAnalysis(node, { dryRun: true, replay: { mode: 'preview', journal: { write() {}, note() {} } } }),
      /A replay cannot also be a dry run/
    );
  });

  it('the same analysis, run for real, writes', async () => {
    await freshEndpoint();
    const node = await factory.createFromJSON(config(), graph);
    const result = await executions.executeAnalysis(node);
    for (const room of rooms) assert.equal(await alerte(room), 'oui');
    assert.equal(result.dryRun, undefined);
    assert.match(result.results[0].blockFailures.find((f) => f.blockName === 'Mail').error, /mail sent/);
  });

  it('a simulation runs a config that is not created, writes nothing, and leaves nothing behind', async () => {
    // Rooms the real run above has not flagged.
    const fresh = [H.createAnchor('Salle 1').node, H.createAnchor('Salle 2').node];
    rooms.splice(0, rooms.length, ...fresh);
    const element = await freshEndpoint();
    const indexBefore = Object.keys(SpinalGraphService.nodes).length;
    const relationsBefore = anchor.node.getRelationNames().join(',');
    const parentsBefore = (await anchor.node.getParents()).length;
    const contextsBefore = (await graph.getChildren()).length;
    const before = { pings };

    const result = await simulations.simulate(config());
    await checkWritesNothing(result, element, before);

    assert.equal(Object.keys(SpinalGraphService.nodes).length, indexBefore, 'the simulation\'s nodes are forgotten');
    assert.equal(anchor.node.getRelationNames().join(','), relationsBefore, 'the anchor is not linked to anything');
    assert.equal((await anchor.node.getParents()).length, parentsBefore);
    assert.equal((await graph.getChildren()).length, contextsBefore, 'no context created in the real graph');
  });

  it('a simulation refuses what creation would refuse, and needs a node to run on', async () => {
    const broken = config({ executionWorkflow: { blocks: [{ ref: 'X', algorithmName: 'NOPE' }] } });
    await assert.rejects(() => simulations.simulate(broken), (error) => {
      assert.ok(error instanceof AnalysisConfigError);
      assert.ok(error.errors.some((message) => /unknown algorithm "NOPE"/.test(message)), error.errors.join(' | '));
      return true;
    });
    assert.deepEqual(simulations.validate(broken), (await (async () => { try { await simulations.simulate(broken); } catch (e) { return e.errors; } })()));
    await assert.rejects(() => simulations.simulate(config({ anchorNodeId: undefined })), /No node to run on/);
    // An unfinished trigger does not stop a simulation: triggers do not change a run.
    await freshEndpoint();
    const result = await simulations.simulate(config({ triggers: [{ type: 'CRON' }] }));
    assert.equal(result.results.length, 1);
  });

  it('a simulation gives what the dry run of the created analysis gives', async () => {
    await freshEndpoint();
    const simulated = await simulations.simulate(config());
    const node = await factory.createFromJSON(config(), graph);
    const dry = await executions.executeAnalysis(node, { dryRun: true, trace: true });
    const outputs = (result) => H.mod.serializeExecutionResult(result).results[0].executionOutputs;
    assert.deepEqual(outputs(simulated), outputs(dry));
    assert.deepEqual(failuresOf(simulated), failuresOf(dry));
    assert.deepEqual(simulated.results[0].subWorkflows.map((t) => t.blockName), ['Each']);
  });
});
