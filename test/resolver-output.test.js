'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');

/**
 * The work node resolver's output: the block its "outputRef" names, else the one block no other
 * block uses. Several such blocks without "outputRef" are refused on save; an analysis saved so
 * before keeps running on the last of them, in the order its config lists them.
 */

const makeNode = (name, type) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, undefined));
const graph = new H.SpinalGraph('resolver-output');
const executions = new H.AnalysisExecutionService(H.manager, H.makeRegistry({}));
let building;
before(async () => {
  await SpinalGraphService.setGraph(graph);
  building = makeNode('Bâtiment', 'geographicBuilding');
  for (const floor of ['Étage 1', 'Étage 2']) await building.addChild(makeNode(floor, 'geographicFloor'), 'hasFloor', PTR_LST);
  await building.addChild(makeNode('Aile Nord', 'wing'), 'hasWing', PTR_LST);
});

const floors = { ref: 'Floors', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasFloor$' } };
const wings = { ref: 'Wings', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasWing$' } };
let count = 0;
const config = (worknodeResolver, extra = {}) => ({
  contextName: 'Ctx resolver output', analysisName: `resolver output ${++count}`, anchorNodeId: building.getId().get(),
  worknodeResolver, ...extra,
});

/** The work nodes, from both runners: a run, and the COV binding. */
async function workNodesOf(node) {
  const run = await executions.executeAnalysis(node);
  const bound = await H.mod.spinalAnalysisTriggerService.resolveCOVWorkNodes(node);
  return { run: run.results.map((r) => r.workNodeName), bound: bound.map((n) => n.getName().get()) };
}

describe('the work node resolver\'s output', () => {
  it('several last blocks without "outputRef" are refused, naming them', () => {
    assert.deepEqual(H.factory.validateConfig(config({ blocks: [floors, wings] })), [
      'worknodeResolver: 2 blocks are used by no other block ("Floors", "Wings") — set "outputRef" to the one whose output is the list of work nodes',
    ]);
  });

  it('"outputRef" picks the block, in both runners, and is kept by the config export and an update', async () => {
    const cfg = config({ outputRef: 'Floors', blocks: [floors, wings] });
    assert.deepEqual(H.factory.validateConfig(cfg), []);
    const node = await H.factory.createFromJSON(cfg, graph);
    assert.deepEqual(await workNodesOf(node), { run: ['Étage 1', 'Étage 2'], bound: ['Étage 1', 'Étage 2'] });

    const details = await H.manager.getAnalyticDetails(node);
    assert.equal(details.worknodeResolver.outputRef, 'Floors');
    await H.factory.updateFromJSON(node, { ...details, anchorNodeId: building.getId().get(), worknodeResolver: { ...details.worknodeResolver, outputRef: 'Wings' } });
    assert.equal((await H.manager.getAnalyticDetails(node)).worknodeResolver.outputRef, 'Wings');
    assert.deepEqual(await workNodesOf(node), { run: ['Aile Nord'], bound: ['Aile Nord'] });
  });

  it('"outputRef" may name a block that others use; without it a single last block is the output, as before', async () => {
    const named = await H.factory.createFromJSON(config({ outputRef: 'Floors', blocks: [
      floors,
      { ref: 'First', algorithmName: 'FIRST_NODE', inputs: ['Floors'] },
    ] }), graph);
    assert.deepEqual((await workNodesOf(named)).run, ['Étage 1', 'Étage 2']);

    const single = await H.factory.createFromJSON(config({ blocks: [floors, { ref: 'First', algorithmName: 'FIRST_NODE', inputs: ['Floors'] }] }), graph);
    assert.equal((await H.manager.getAnalyticDetails(single)).worknodeResolver.outputRef, undefined, 'not exported when not given');
    assert.deepEqual((await workNodesOf(single)).run, ['Étage 1']);
  });

  it('"outputRef" must be a block of the resolver — not of a container, not of another workflow', () => {
    const loop = { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Floors'], itemRef: 'floor', subWorkflow: { outputRef: 'Rooms', blocks: [
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['floor'] },
    ] } };
    assert.deepEqual(H.factory.validateConfig(config({ outputRef: 'Floor', blocks: [floors, wings] })), [
      'worknodeResolver: outputRef "Floor" does not match any block ref of the resolver — did you mean "Floors"?',
    ]);
    assert.deepEqual(H.factory.validateConfig(config({ outputRef: 'Rooms', blocks: [floors, loop] })), [
      'worknodeResolver: outputRef "Rooms" does not match any block ref of the resolver',
    ]);
    assert.deepEqual(H.factory.validateConfig(config(undefined, { executionWorkflow: { outputRef: 'Log', blocks: [
      { ref: 'Log', algorithmName: 'LOG', inputs: ['$node'] },
    ] } })), ['executionWorkflow: "outputRef" only applies to the worknodeResolver, whose output is the list of work nodes']);
  });

  it('a block read only from inside a container is not a last block: the container waits for it', () => {
    assert.deepEqual(H.factory.validateConfig(config({ blocks: [
      floors,
      { ref: 'Wing', algorithmName: 'FIRST_NODE', inputs: ['Wings'] },
      wings,
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Floors'], itemRef: 'floor', subWorkflow: { outputRef: 'Pair', blocks: [
        { ref: 'Pair', algorithmName: 'MERGE_NODES', inputs: ['floor', 'Wing'] },
      ] } },
    ] })), []);
  });

  it('saved before 3.5.0 with two last blocks and no "outputRef": the last one in the config\'s order, at every run', async () => {
    const node = await H.factory.createFromJSON(config({ blocks: [floors] }), graph);
    // What an older version let through: a second last block, added after the first.
    const resolver = await H.manager.getAnalysisWorknodeResolverNode(node);
    const contextNode = await H.manager.getContextOfAnalytic(node);
    const extra = await H.blockManager.createBlock(resolver, contextNode, 'GET_NODE_CHILDREN', { regex: '^hasWing$' }, { name: 'Wings' });
    extra.info.inputBlockIds.set(JSON.stringify([H.WORK_NODE_RESERVED_ID]));

    const listed = (await H.manager.getAnalyticDetails(node)).worknodeResolver.blocks.map((block) => block.ref);
    assert.deepEqual(listed, ['Floors', 'Wings']);
    for (let run = 0; run < 3; run++) {
      assert.deepEqual(await workNodesOf(node), { run: ['Aile Nord'], bound: ['Aile Nord'] }, 'the last of the config, "Wings"');
    }
  });
});
