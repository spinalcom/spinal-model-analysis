'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const {
  SpinalGraphService, SpinalNode, SpinalContext, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST,
} = require('spinal-env-viewer-graph-service');
const { parseNodePath } = require('../dist/algorithms/definitions/nodePath');

const makeNode = (name, type) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, undefined));
const names = (nodes) => nodes.map((n) => n.getName().get());
const algo = H.mod.ALGORITHM_REGISTRY.get('GET_NODES_BY_PATH');
const path = (start, lines, params = {}) => algo.run(start, { path: lines.join('\n'), ...params });

// Building → Étage 1, Étage 2 → rooms (Bureau 1, Bureau 2, Couloir) → one equipment each.
// Every room also holds 5 "noise" children through another relation, never on the path.
const graph = new H.SpinalGraph('node-path');
let building;
let spatial;
before(async () => {
  spatial = new SpinalContext('Spatial path', 'geographicContext');
  await graph.addContext(spatial);
  await SpinalGraphService.setGraph(graph);
  building = makeNode('Bâtiment', 'geographicBuilding');
  await spatial.addChildInContext(building, 'hasGeographicBuilding', PTR_LST, spatial);
  for (const floorName of ['Étage 1', 'Étage 2']) {
    const floor = makeNode(floorName, 'geographicFloor');
    await building.addChildInContext(floor, 'hasGeographicFloor', PTR_LST, spatial);
    for (const roomName of ['Bureau 1', 'Bureau 2', 'Couloir']) {
      const room = makeNode(`${roomName} (${floorName})`, 'geographicRoom');
      await floor.addChildInContext(room, 'hasGeographicRoom', PTR_LST, spatial);
      await room.addChild(makeNode(`Clim ${roomName} (${floorName})`, 'BIMObject'), 'hasBimObject', PTR_LST);
      for (let i = 0; i < 5; i++) await room.addChild(makeNode(`noise ${i}`, 'noise'), 'hasNoise', PTR_LST);
    }
  }
});

/** Records which nodes had which relations loaded while `run` runs. */
async function recordLoads(run) {
  const loads = [];
  const originals = { getChildren: SpinalNode.prototype.getChildren, getChildrenInContext: SpinalNode.prototype.getChildrenInContext };
  for (const method of Object.keys(originals)) {
    SpinalNode.prototype[method] = function (...args) {
      const relation = method === 'getChildren' ? args[0] : args[1];
      loads.push(`${this.getName().get()} ${Array.isArray(relation) ? relation.join('|') || '*' : String(relation)}`);
      return originals[method].apply(this, args);
    };
  }
  try {
    return { result: await run(), loads };
  } finally {
    Object.assign(SpinalNode.prototype, originals);
  }
}

describe('GET_NODES_BY_PATH', () => {
  it('goes down three levels in one block, loading only the named relations of the kept nodes', async () => {
    const { result, loads } = await recordLoads(() => path(building, [
      'hasGeographicFloor [name = Étage 2]',
      'hasGeographicRoom [name ~ ^Bureau]',
      'hasBimObject',
    ]));
    assert.deepEqual(names(result), ['Clim Bureau 1 (Étage 2)', 'Clim Bureau 2 (Étage 2)']);
    assert.deepEqual(loads.sort(), [
      'Bureau 1 (Étage 2) hasBimObject',
      'Bureau 2 (Étage 2) hasBimObject',
      'Bâtiment hasGeographicFloor',
      'Étage 2 hasGeographicRoom',
    ], 'Étage 1, the corridor and the noise relations are never loaded');
  });

  it('[first] stops at the first match; output "first" gives one node', async () => {
    const { result, loads } = await recordLoads(() => path(building, [
      'hasGeographicFloor [first]',
      'hasGeographicRoom [type = geographicRoom] [name !~ ^Bureau]',
    ], { output: 'first' }));
    assert.equal(result.getName().get(), 'Couloir (Étage 1)');
    assert.deepEqual(loads.sort(), ['Bâtiment hasGeographicFloor', 'Étage 1 hasGeographicRoom']);
  });

  it('goes up with "^", merges several start nodes without duplicates, and follows a context', async () => {
    const floor2 = (await building.getChildren('hasGeographicFloor')).find((f) => f.getName().get() === 'Étage 2');
    const rooms = await floor2.getChildren('hasGeographicRoom');
    const up = await path(rooms, ['^hasGeographicRoom', '^hasGeographicFloor']);
    assert.deepEqual(names(up), ['Bâtiment']);

    const inContext = await path(building, ['/^hasGeographic/', '* [type = geographicRoom] [name ~ Couloir]'], { contextName: 'Spatial path' });
    assert.deepEqual(names(inContext), ['Couloir (Étage 1)', 'Couloir (Étage 2)']);
  });

  it('nothing found: an empty list by default, else an error naming the step that reached nothing', async () => {
    assert.deepEqual(await path(building, ['hasGeographicFloor [name = Étage 9]', 'hasGeographicRoom']), []);
    await assert.rejects(
      () => path(building, ['hasGeographicFloor [name = Étage 9]', 'hasGeographicRoom'], { ifNotFound: 'error' }),
      /step 1 "hasGeographicFloor \[name = Étage 9\]" reached no node \(nodes kept per step: 0 → 0\)/
    );
    await assert.rejects(() => path(building, ['hasNothing'], { output: 'first' }), /nothing found/);
    assert.equal(await path(building, ['hasNothing'], { output: 'first', ifNotFound: 'null' }), null);
  });

  it('reads the path syntax and names the line it cannot read', () => {
    const steps = parseNodePath('# comment\n\n^hasRoom [name ~ ^Bureau [0-9]$] [first]\n/^has(Floor|Level)$/i [type != x]\n*');
    assert.deepEqual(steps.map((s) => [s.line, s.up, String(s.relation), s.first, s.filters.map((f) => `${f.key}${f.op}${f.value}`)]), [
      [3, true, 'hasRoom', true, ['name~^Bureau [0-9]$']],
      [4, false, '/^has(Floor|Level)$/i', false, ['type!=x']],
      [5, false, 'undefined', false, []],
    ]);
    assert.throws(() => parseNodePath('hasRoom [name ~ (]'), /path line 1 .*invalid regex/);
    assert.throws(() => parseNodePath('hasRoom name'), /path line 1 .*expected a filter in brackets/);
    assert.throws(() => parseNodePath('\n# only a comment'), /no step/);
  });

  it('runs in an analytic, the path given by a block (parameterInputs)', async () => {
    const node = await H.factory.createFromJSON({
      contextName: 'Ctx node path', analysisName: 'Bureaux', anchorNodeId: building.getId().get(),
      executionWorkflow: { blocks: [
        { ref: 'Path', algorithmName: 'FORMAT_STRING', parameters: { template: 'hasGeographicFloor\nhasGeographicRoom [name ~ ^Bureau 1]' } },
        { ref: 'Bureaux', algorithmName: 'GET_NODES_BY_PATH', inputs: ['$node'], parameterInputs: { path: 'Path' } },
      ] },
    }, graph);
    const run = await new H.AnalysisExecutionService(H.manager, H.makeRegistry({})).executeAnalysis(node);
    assert.deepEqual(run.results[0].blockFailures, undefined);
    assert.deepEqual(names(run.results[0].executionOutputs.Bureaux), ['Bureau 1 (Étage 1)', 'Bureau 1 (Étage 2)']);
  });
});

describe('GET_NODES_BY_PATH: how many nodes each step kept, in a traced run', () => {
  const AnalysisSimulationService = require('../dist/services/AnalysisSimulationService').default;
  const executions = new H.AnalysisExecutionService(H.manager, H.makeRegistry({}));
  let count = 0;
  const config = (blocks) => ({
    contextName: 'Ctx path counts', analysisName: `counts ${++count}`, anchorNodeId: building.getId().get(),
    executionWorkflow: { blocks },
  });
  const bureaux = { ref: 'Bureaux', algorithmName: 'GET_NODES_BY_PATH', inputs: ['$node'], parameters: { path: 'hasGeographicFloor\nhasGeographicRoom [name ~ ^Bureau]\n\nhasBimObject' } };

  it('a traced run notes each step of the path, as written, with its count', async () => {
    const node = await H.factory.createFromJSON(config([bureaux]), graph);
    const run = await executions.executeAnalysis(node, { trace: true });
    assert.deepEqual(run.results[0].blockNotes, [{
      blockName: 'Bureaux',
      algorithmName: 'GET_NODES_BY_PATH',
      pathSteps: [
        { step: 'hasGeographicFloor', count: 2 },
        { step: 'hasGeographicRoom [name ~ ^Bureau]', count: 4 },
        { step: 'hasBimObject', count: 4 },
      ],
    }]);
  });

  it('a path that reaches nothing notes the step where it stopped; an untraced run keeps no note', async () => {
    const lost = { ...bureaux, parameters: { path: 'hasGeographicFloor [name = Étage 9]\nhasGeographicRoom' } };
    const node = await H.factory.createFromJSON(config([lost]), graph);
    const traced = await executions.executeAnalysis(node, { trace: true });
    assert.deepEqual(traced.results[0].blockNotes[0].pathSteps, [
      { step: 'hasGeographicFloor [name = Étage 9]', count: 0 },
      { step: 'hasGeographicRoom', count: 0 },
    ]);
    const untraced = await executions.executeAnalysis(node);
    assert.equal(untraced.results[0].blockNotes, undefined);
  });

  it('inside a FOREACH, each run notes its place, as many runs as the trace keeps', async () => {
    const node = await H.factory.createFromJSON(config([
      { ref: 'Floors', algorithmName: 'GET_NODES_BY_PATH', inputs: ['$node'], parameters: { path: 'hasGeographicFloor' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Floors'], itemRef: 'floor', subWorkflow: { outputRef: 'Rooms', blocks: [
        { ref: 'Rooms', algorithmName: 'GET_NODES_BY_PATH', inputs: ['floor'], parameters: { path: 'hasGeographicRoom' } },
      ] } },
    ]), graph);
    const run = await executions.executeAnalysis(node, { trace: { maxRuns: 1 } });
    const notes = run.results[0].blockNotes;
    assert.deepEqual(notes.map((note) => [note.blockName, note.within?.map((step) => `${step.blockName} #${step.index} ${step.item}`), note.pathSteps]), [
      ['Floors', undefined, [{ step: 'hasGeographicFloor', count: 2 }]],
      ['Rooms', ['Each #0 Étage 1'], [{ step: 'hasGeographicRoom', count: 3 }]],
    ], 'maxRuns 1: the first run of the FOREACH only');
  });

  it('a simulation gives the counts (it is traced)', async () => {
    const result = await new AnalysisSimulationService(H.manager, H.makeRegistry({})).simulate(config([bureaux]));
    assert.deepEqual(result.results[0].blockNotes[0].pathSteps.map((step) => step.count), [2, 4, 4]);
  });
});
