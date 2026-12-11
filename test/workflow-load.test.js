'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const H = require('./helpers');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');

const WorkflowBlockManagerService = require(path.join(__dirname, '..', 'dist', 'services', 'WorkflowBlockManagerService')).default;

const makeNode = (name, type) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, undefined));

// A floor with 5 rooms: the resolver gives the rooms, each room runs the input and execution workflows.
const graph = new H.SpinalGraph('workflow-load');
const ROOMS = 5;
let floor;
before(async () => {
  await SpinalGraphService.setGraph(graph);
  floor = makeNode('Floor', 'geographicFloor');
  for (let i = 1; i <= ROOMS; i++) await floor.addChild(makeNode(`Room ${i}`, 'geographicRoom'), 'hasGeographicRoom', PTR_LST);
});

/** Counts the workflow DAGs read from the graph while `run` runs. */
async function countLoads(run) {
  const original = WorkflowBlockManagerService.prototype.loadWorkflowDAG;
  let loads = 0;
  WorkflowBlockManagerService.prototype.loadWorkflowDAG = function (...args) {
    loads++;
    return original.apply(this, args);
  };
  try {
    const result = await run();
    return { loads, result };
  } finally {
    WorkflowBlockManagerService.prototype.loadWorkflowDAG = original;
  }
}

describe('workflows are read once per run, whatever the number of work nodes', () => {
  let analysis;
  before(async () => {
    // With an input workflow, as saved before 3.11.0 (a save refuses it since): it is still read once per run.
    analysis = await H.makeLegacyFactory().createFromJSON({
      contextName: 'Ctx workflow-load',
      analysisName: 'Room names',
      anchorNodeId: floor.getId().get(),
      worknodeResolver: { blocks: [
        { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'hasGeographicRoom' } },
      ] },
      inputWorkflow: { blocks: [
        { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'name' } },
        { ref: 'Set I0', algorithmName: 'SET_INPUT_REGISTER', inputs: ['Name'], registerAs: 'I0' },
      ] },
      executionWorkflow: { blocks: [
        { ref: 'I0', algorithmName: 'FETCH_INPUT_REGISTER', parameters: { registerName: 'I0' } },
        { ref: 'Upper', algorithmName: 'MATCHES_REGEX', inputs: ['I0'], parameters: { pattern: '^Room' } },
      ] },
    }, graph);
  });

  it('a full run reads the resolver, input and execution workflows once each', async () => {
    const service = new H.AnalysisExecutionService(H.manager, H.makeRegistry({}));
    const { loads, result } = await countLoads(() => service.executeAnalysis(analysis));
    assert.equal(result.totalWorkNodes, ROOMS);
    assert.ok(result.results.every((r) => r.success && r.executionOutputs.Upper === true));
    assert.deepEqual(result.results.map((r) => r.inputRegisters.I0).sort(), ['Room 1', 'Room 2', 'Room 3', 'Room 4', 'Room 5']);
    assert.equal(loads, 3);
  });

  it('a run on one work node reads the input and execution workflows once each', async () => {
    const service = new H.AnalysisExecutionService(H.manager, H.makeRegistry({}));
    const room = (await floor.getChildren('hasGeographicRoom'))[0];
    const { loads, result } = await countLoads(() => service.executeAnalysisForWorkNode(analysis, room));
    assert.equal(result.results[0].executionOutputs.Upper, true);
    assert.equal(loads, 2);
  });
});
