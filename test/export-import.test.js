'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalContext } = require('spinal-model-graph');
const { FileSystem } = require('spinal-core-connectorjs_type');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const AnalysisMacroService = require('../dist/services/AnalysisMacroService').default;
const AnalysisExportService = require('../dist/services/AnalysisExportService').default;
const { AnalysisImportError } = require('../dist/services/AnalysisExportService');

/**
 * Taking an analysis from one BOS to another (AnalysisExportService): the export bundle — config,
 * macros, targets, layout — and its import on the nodes of another graph.
 */

const registry = H.makeRegistry({});
const factory = H.makeFactory(registry);
const macros = new AnalysisMacroService(H.manager, H.blockManager, factory);
const exporter = new AnalysisExportService(H.manager, factory, macros, registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);

const makeNode = (name, type) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, undefined));
/** As the hub gives a node its server id. */
let nextServerId = 9000;
function withServerId(node) {
  node._server_id = ++nextServerId;
  FileSystem._objects[node._server_id] = node;
  return node;
}

/** A BOS: a Spatial context → a building → floors (by name) → the rooms of the first floor. */
async function makeBos(name, floors) {
  const graph = new H.SpinalGraph(name);
  const spatial = new SpinalContext('Spatial', 'geographicContext');
  await graph.addContext(spatial);
  const building = withServerId(makeNode('Bâtiment A', 'geographicBuilding'));
  await spatial.addChildInContext(building, 'hasGeographicBuilding', PTR_LST, spatial);
  const floorNodes = [];
  for (const floorName of floors) {
    const floor = withServerId(makeNode(floorName, 'geographicFloor'));
    await building.addChildInContext(floor, 'hasGeographicFloor', PTR_LST, spatial);
    floorNodes.push(floor);
  }
  const rooms = [];
  for (const roomName of ['Salle 101', 'Salle 102']) {
    const room = withServerId(makeNode(roomName, 'geographicRoom'));
    await floorNodes[0].addChildInContext(room, 'hasGeographicRoom', PTR_LST, spatial);
    rooms.push(room);
  }
  return { graph, spatial, building, floors: floorNodes, rooms };
}

const inner = {
  name: 'Plus one',
  blocks: [
    { ref: 'V', algorithmName: 'MACRO_INPUT', parameters: { name: 'v', type: 'number' } },
    { ref: 'Out', algorithmName: 'ADD_PARAM', inputs: ['V'], parameters: { value: 1 } },
  ],
};
const outer = {
  name: 'Count plus one',
  description: 'How many nodes, plus one.',
  outputRef: 'Result',
  blocks: [
    { ref: 'Nodes', algorithmName: 'MACRO_INPUT', parameters: { name: 'nodes', type: 'SpinalNode[]' } },
    { ref: 'Count', algorithmName: 'COUNT', inputs: ['Nodes'] },
    { ref: 'Result', algorithmName: 'MACRO', macro: 'Plus one', macroInputs: { v: 'Count' } },
  ],
};
const LAYOUT = { version: 1, nodes: { Rooms: { x: 10, y: 20 } }, notes: [{ id: 'n1', text: 'Compte les salles de l\'étage' }] };

let source;
let destination;
let analysisNode;
let bundle;

before(async () => {
  source = await makeBos('source BOS', ['Étage 1', 'Étage 2']);
  // The other BOS: same building, two floors called « Étage 2 », no room 102.
  destination = await makeBos('destination BOS', ['Étage 1', 'Étage 2', 'Étage 2']);
  await SpinalGraphService.setGraph(source.graph);
  await macros.createMacro(source.graph, inner);
  await macros.createMacro(source.graph, outer);
  analysisNode = await factory.createFromJSON({
    contextName: 'Confort', analysisName: 'Salles par étage', description: 'Compte les salles.',
    anchorNodeId: source.floors[0].getId().get(), status: 'Active',
    triggers: [{ id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }],
    executionWorkflow: { blocks: [
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasGeographicRoom$' } },
      { ref: 'Counted', algorithmName: 'MACRO', macro: 'Count plus one', macroInputs: { nodes: 'Rooms' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Other', blocks: [
        { ref: 'Other', algorithmName: 'GET_NODE_BY_SERVER_ID', parameters: { serverId: source.rooms[1]._server_id } },
      ] } },
      { ref: 'Spatial', algorithmName: 'GET_CONTEXT', parameters: { name: 'Spatial' } },
      { ref: 'Tickets', algorithmName: 'GET_CONTEXT', parameters: { name: 'Tickets maintenance' } },
    ] },
  }, source.graph);
  bundle = await exporter.exportAnalysis(analysisNode, { layout: LAYOUT });
});

describe('exporting an analysis', () => {
  it('gives its config — Inactive, without its id —, the macros it calls, innermost first, and the layout given', () => {
    assert.equal(bundle.format, 'spinal-analysis-export');
    assert.equal(bundle.version, 1);
    assert.equal(bundle.moduleVersion, H.mod.VERSION);
    assert.equal(bundle.analysis.analysisName, 'Salles par étage');
    assert.equal(bundle.analysis.status, 'Inactive');
    assert.equal(bundle.analysis.analysisId, undefined);
    assert.deepEqual(bundle.analysis.triggers, [{ id: 'hourly', type: 'CRON', cronExpression: '0 * * * *' }]);
    assert.deepEqual(bundle.macros.map((macro) => macro.name), ['Plus one', 'Count plus one']);
    assert.deepEqual(bundle.macros[1].blocks.find((block) => block.ref === 'Result'), outer.blocks[2]);
    assert.deepEqual(bundle.layout, LAYOUT);
    // A bundle is plain JSON.
    assert.deepEqual(JSON.parse(JSON.stringify(bundle)), bundle);
  });

  it('lists what the config points at: its anchor with its path, the nodes named by server id, the contexts named', () => {
    assert.deepEqual(bundle.targets.map((target) => [target.key, target.kind]), [
      ['anchor', 'anchor'],
      [`node:${source.rooms[1]._server_id}`, 'node'],
      ['context:Spatial', 'context'],
      ['context:Tickets maintenance', 'context'],
    ]);
    const [anchor, node, spatial, tickets] = bundle.targets;
    assert.deepEqual(anchor.node, {
      serverId: source.floors[0]._server_id, staticId: source.floors[0].getId().get(), name: 'Étage 1', type: 'geographicFloor',
      paths: [{ context: { name: 'Spatial', type: 'geographicContext' }, steps: [
        { name: 'Bâtiment A', type: 'geographicBuilding' }, { name: 'Étage 1', type: 'geographicFloor' },
      ] }],
    });
    assert.equal(node.node.name, 'Salle 102');
    assert.deepEqual(node.node.paths[0].steps.map((step) => step.name), ['Bâtiment A', 'Étage 1', 'Salle 102']);
    assert.deepEqual(node.uses, [{ workflow: 'executionWorkflow', path: ['Each', 'subWorkflow', 'Other'], parameter: 'serverId' }]);
    assert.deepEqual([spatial.name, spatial.type], ['Spatial', 'geographicContext']);
    assert.deepEqual(spatial.uses, [{ workflow: 'executionWorkflow', path: ['Spatial'], parameter: 'name' }]);
    assert.deepEqual([tickets.name, tickets.type], ['Tickets maintenance', undefined]);
  });
});

describe('reading a bundle against the BOS it would be imported in', () => {
  it('finds the nodes by the names along their path, says which macros are missing, and what is not found', async () => {
    const plan = await exporter.planImport(bundle, destination.graph);
    assert.deepEqual(plan.problems, []);
    assert.equal(plan.analysisName, 'Salles par étage');
    assert.deepEqual(plan.macros, [
      { name: 'Plus one', status: 'missing', defaultAction: 'create' },
      { name: 'Count plus one', status: 'missing', defaultAction: 'create' },
    ]);
    const [anchor, node, spatial, tickets] = plan.targets;
    assert.equal(anchor.status, 'matched');
    assert.deepEqual(anchor.candidates, [{
      serverId: destination.floors[0]._server_id, staticId: destination.floors[0].getId().get(),
      name: 'Étage 1', type: 'geographicFloor', path: 'Spatial › Bâtiment A › Étage 1', by: 'path',
    }]);
    assert.equal(node.status, 'matched');
    assert.equal(node.candidates[0].serverId, destination.rooms[1]._server_id);
    assert.equal(spatial.status, 'matched');
    assert.equal(tickets.status, 'missing');
    assert.deepEqual(plan.warnings, [
      'this BOS has no context named "Tickets maintenance" (executionWorkflow.Tickets → name)',
    ]);
    assert.ok(plan.contexts.some((context) => context.name === 'Spatial'));
    // Nothing was created.
    assert.deepEqual(await macros.listMacros(destination.graph), []);
  });

  it('in the BOS it comes from, the very nodes answer', async () => {
    const plan = await exporter.planImport(bundle, source.graph);
    assert.deepEqual(plan.targets[0].candidates.map((candidate) => [candidate.staticId, candidate.by]), [[source.floors[0].getId().get(), 'staticId']]);
    assert.deepEqual(plan.macros.map((macro) => [macro.status, macro.defaultAction]), [['same', 'reuse'], ['same', 'reuse']]);
  });

  it('refuses what is not a bundle, a newer format, and a config a save would refuse', async () => {
    assert.deepEqual((await exporter.planImport({ analysisName: 'x' }, destination.graph)).problems, [
      'not an analysis export: "format" must be "spinal-analysis-export"',
    ]);
    assert.match((await exporter.planImport({ ...bundle, version: 2 }, destination.graph)).problems[0], /written in version 2 of the export format/);
    const unknown = JSON.parse(JSON.stringify(bundle));
    unknown.analysis.executionWorkflow.blocks.push({ ref: 'New', algorithmName: 'BLOCK_OF_A_LATER_MODULE' });
    unknown.macros[0].blocks[1].parameters = {};
    assert.deepEqual((await exporter.planImport(unknown, destination.graph)).problems, [
      'macro "Plus one": macro.Out: missing required parameter "value" of ADD_PARAM',
      'macro "Count plus one": macro.Result: unknown macro "Plus one"',
      'executionWorkflow.Counted: unknown macro "Count plus one"',
      'executionWorkflow.New: unknown algorithm "BLOCK_OF_A_LATER_MODULE"',
    ]);
  });
});

describe('importing a bundle', () => {
  let imported;

  it('creates the macros and the analysis — Inactive — on the nodes that match, and it runs there', async () => {
    imported = await exporter.importAnalysis(bundle, destination.graph, { contextName: 'Importées' });
    assert.deepEqual(imported.macros, [
      { name: 'Plus one', importedAs: 'Plus one', action: 'created' },
      { name: 'Count plus one', importedAs: 'Count plus one', action: 'created' },
    ]);
    assert.deepEqual(imported.targets, [
      { key: 'anchor', resolvedTo: 'Étage 1' },
      { key: `node:${source.rooms[1]._server_id}`, resolvedTo: 'Salle 102' },
      { key: 'context:Spatial', resolvedTo: 'Spatial' },
      { key: 'context:Tickets maintenance', resolvedTo: 'Tickets maintenance' },
    ]);
    assert.deepEqual(imported.layout, LAYOUT);
    assert.deepEqual((await macros.listMacros(destination.graph)).map((macro) => macro.name), ['Count plus one', 'Plus one']);

    const details = await H.manager.getAnalyticDetails(imported.analysisNode);
    assert.equal(details.contextName, 'Importées');
    assert.equal(details.status, 'Inactive');
    assert.deepEqual(details.triggers, bundle.analysis.triggers);
    // The node named by its server id is the destination's.
    assert.equal(details.executionWorkflow.blocks.find((block) => block.ref === 'Each').subWorkflow.blocks[0].parameters.serverId, destination.rooms[1]._server_id);

    await SpinalGraphService.setGraph(destination.graph);
    const run = await executions.executeAnalysis(imported.analysisNode, { dryRun: true });
    assert.deepEqual(run.results.map((result) => result.workNodeName), ['Étage 1']);
    assert.equal(run.results[0].executionOutputs.Counted, 3);
    // The source's analysis and macros are untouched.
    assert.equal((await H.manager.getAnalyticDetails(analysisNode)).status, 'Active');
  });

  it('a second import reuses the macros the BOS now has; another name can be given', async () => {
    const again = await exporter.importAnalysis(bundle, destination.graph, { contextName: 'Importées', analysisName: 'Salles par étage (2)' });
    assert.deepEqual(again.macros.map((macro) => macro.action), ['reused', 'reused']);
    assert.equal(again.analysisNode.getName().get(), 'Salles par étage (2)');
    assert.equal((await macros.listMacros(destination.graph)).length, 2);
  });

  it('a macro the BOS has with other blocks is imported under another name, unless told to reuse or replace it', async () => {
    const node = await macros.findMacroNode(destination.graph, 'Plus one');
    const changed = await macros.getMacroConfig(node);
    changed.blocks.find((block) => block.ref === 'Out').parameters.value = 100;
    await macros.updateMacro(destination.graph, node, changed);
    const plan = await exporter.planImport(bundle, destination.graph);
    assert.deepEqual(plan.macros, [
      { name: 'Plus one', status: 'different', defaultAction: 'rename' },
      // The same blocks, but reused it would call this BOS's « Plus one », not the bundle's: it follows.
      { name: 'Count plus one', status: 'same', defaultAction: 'rename', callsRenamed: ['Plus one'] },
    ]);

    const renamed = await exporter.importAnalysis(bundle, destination.graph, { contextName: 'Importées', analysisName: 'Renommée' });
    assert.deepEqual(renamed.macros, [
      { name: 'Plus one', importedAs: 'Plus one (import)', action: 'renamed' },
      { name: 'Count plus one', importedAs: 'Count plus one (import)', action: 'renamed' },
    ]);
    assert.ok(await macros.findMacroNode(destination.graph, 'Plus one (import)'));
    // It computes what it computed where it comes from, and this BOS's macros still compute theirs.
    assert.equal((await executions.executeAnalysis(renamed.analysisNode, { dryRun: true })).results[0].executionOutputs.Counted, 3);
    const calls = await H.manager.getAnalyticDetails(renamed.analysisNode);
    assert.equal(calls.executionWorkflow.blocks.find((block) => block.ref === 'Counted').macro, 'Count plus one (import)');

    const reused = await exporter.importAnalysis(bundle, destination.graph, { contextName: 'Importées', analysisName: 'Réutilisée', macros: { 'Plus one': 'reuse' } });
    assert.deepEqual(reused.macros.map((macro) => macro.action), ['reused', 'reused']);
    assert.equal((await executions.executeAnalysis(reused.analysisNode, { dryRun: true })).results[0].executionOutputs.Counted, 102);

    const replaced = await exporter.importAnalysis(bundle, destination.graph, { contextName: 'Importées', analysisName: 'Remplacée', macros: { 'Plus one': 'replace' } });
    assert.deepEqual(replaced.macros.map((macro) => macro.action), ['replaced', 'reused']);
    assert.equal((await executions.executeAnalysis(replaced.analysisNode, { dryRun: true })).results[0].executionOutputs.Counted, 3);
  });

  it('a target that matches several nodes, or none, must be chosen — or the import told to go without', async () => {
    const onSecondFloor = JSON.parse(JSON.stringify(bundle));
    onSecondFloor.targets[0].node = await exporter.describeNode(source.floors[1], await source.graph.getChildren());
    const plan = await exporter.planImport(onSecondFloor, destination.graph);
    assert.equal(plan.targets[0].status, 'ambiguous');
    assert.equal(plan.targets[0].candidates.length, 2);
    await assert.rejects(() => exporter.importAnalysis(onSecondFloor, destination.graph, { contextName: 'Importées', analysisName: 'Ambiguë' }), (error) => {
      assert.ok(error instanceof AnalysisImportError);
      assert.deepEqual(error.errors, ['the anchor matches 2 nodes of this BOS: choose one (target "anchor")']);
      return true;
    });
    const chosen = await exporter.importAnalysis(onSecondFloor, destination.graph, {
      contextName: 'Importées', analysisName: 'Choisie', targets: { anchor: destination.floors[2] },
    });
    assert.equal((await executions.executeAnalysis(chosen.analysisNode, { dryRun: true })).results[0].workNodeId, destination.floors[2].getId().get());

    const gone = JSON.parse(JSON.stringify(bundle));
    gone.targets[1].node.paths[0].steps[2].name = 'Salle 999';
    await assert.rejects(() => exporter.importAnalysis(gone, destination.graph, { contextName: 'Importées', analysisName: 'Sans salle' }), (error) => {
      assert.deepEqual(error.errors, [
        'the node "Salle 102" (executionWorkflow.Each.subWorkflow.Other → serverId) was not found in this BOS: choose the node to use (target "' + gone.targets[1].key + '")',
      ]);
      return true;
    });
    const without = await exporter.importAnalysis(gone, destination.graph, { contextName: 'Importées', analysisName: 'Sans salle', allowUnresolved: true });
    assert.match(without.warnings.join('\n'), /the node "Salle 102" .* has no node here: the parameter is left empty/);
    const details = await H.manager.getAnalyticDetails(without.analysisNode);
    assert.equal(details.executionWorkflow.blocks.find((block) => block.ref === 'Each').subWorkflow.blocks[0].parameters, undefined);
  });

  it('a context can be named otherwise at import, and the import needs a context to land in', async () => {
    const renamed = await exporter.importAnalysis(bundle, destination.graph, {
      contextName: 'Importées', analysisName: 'Autre contexte', targets: { 'context:Tickets maintenance': 'Spatial' },
    });
    const details = await H.manager.getAnalyticDetails(renamed.analysisNode);
    assert.equal(details.executionWorkflow.blocks.find((block) => block.ref === 'Tickets').parameters.name, 'Spatial');
    await assert.rejects(() => exporter.importAnalysis(bundle, destination.graph, {}), /"contextName"\) is missing/);
  });

  it('what a failed import created is removed', async () => {
    const fresh = await makeBos('third BOS', ['Étage 1']);
    const broken = JSON.parse(JSON.stringify(bundle));
    // Passes the plan, fails at the creation: the anchor chosen is a node the factory cannot find.
    const unknown = { getId: () => ({ get: () => 'not-in-the-index' }), getName: () => ({ get: () => 'Fantôme' }), info: {}, _server_id: 1 };
    const original = SpinalGraphService._addNode;
    SpinalGraphService._addNode = (node) => (node === unknown ? undefined : original.call(SpinalGraphService, node));
    try {
      await assert.rejects(() => exporter.importAnalysis(broken, fresh.graph, { contextName: 'Importées', targets: { anchor: unknown } }), /Target node "not-in-the-index" not found/);
    } finally {
      SpinalGraphService._addNode = original;
    }
    assert.deepEqual(await macros.listMacros(fresh.graph), []);
  });
});
