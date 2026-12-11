'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const { Model } = require('spinal-core-connectorjs_type');

const triggers = H.mod.spinalAnalysisTriggerService;
const makeNode = (name, type, element) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, element));
const names = (nodes) => nodes.map((n) => n.getName().get()).sort();

/** An endpoint node: its element holds the current value a COV watches. */
const makeEndpoint = (name, currentValue) => {
  const element = new Model();
  element.add_attr({ currentValue });
  return makeNode(name, 'BmsEndpoint', element);
};

// Tickets under a container; each ticket's step lives in a "step" attribute the COV trigger binds on.
const graph = new H.SpinalGraph('cov');
let container;
const addTicket = async (name, step) => {
  const ticket = makeNode(name, 'SpinalSystemServiceTicket');
  await container.addChild(ticket, 'hasTicket', PTR_LST);
  if (step !== undefined) await attributeService.createOrUpdateAttrsAndCategories(ticket, 'default', { step });
  return ticket;
};
const ticketAnalysis = (analysisName, resolverBlocks) => ({
  contextName: 'Ctx cov',
  analysisName,
  anchorNodeId: container.getId().get(),
  triggers: [{ type: 'COV', id: 'step', blockRef: 'Step attribute' }],
  worknodeResolver: { blocks: resolverBlocks },
  executionWorkflow: { blocks: [
    { ref: 'Step attribute', algorithmName: 'GET_ATTRIBUTE_MODEL', inputs: ['$node'], parameters: { categoryName: 'default', label: 'step' } },
    { ref: 'Step', algorithmName: 'GET_ATTRIBUTE', inputs: ['$node'], parameters: { categoryName: 'default', label: 'step' } },
  ] },
});
const TICKETS = [{ ref: 'Tickets', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'hasTicket' } }];

let analysis;
before(async () => {
  container = makeNode('Tickets', 'ticketContainer');
  await addTicket('T1', 'Ouvert');
  await addTicket('T2', 'En cours');
  analysis = await H.factory.createFromJSON(ticketAnalysis('Notify on step change', TICKETS), graph);
});

describe('COV bindings follow the work nodes', () => {
  it('resolveCOVWorkNodes returns the current work nodes — including tickets created since', async () => {
    assert.deepEqual(names(await triggers.resolveCOVWorkNodes(analysis)), ['T1', 'T2']);
    await addTicket('T3', 'Ouvert');
    assert.deepEqual(names(await triggers.resolveCOVWorkNodes(analysis)), ['T1', 'T2', 'T3']);
  });

  it('resolveCOVBindings binds every work node on what the named block gives, and reports the ones it cannot', async () => {
    await addTicket('T4 (no step yet)');
    const { bindings, skipped } = await triggers.resolveCOVBindings(analysis);
    assert.deepEqual(names(bindings.map((b) => b.workNode)), ['T1', 'T2', 'T3']);
    for (const binding of bindings) {
      assert.equal(binding.blockRef, 'Step attribute');
      assert.equal(binding.inputRegister, 'Step attribute', 'the name an organ that only knows inputRegister binds under');
      assert.equal(binding.triggerId, 'step');
      assert.equal(typeof binding.model.bind, 'function', 'a bindable model');
    }
    assert.deepEqual(skipped.map((s) => s.workNode.getName().get()), ['T4 (no step yet)']);
    assert.match(skipped[0].reason, /block "Step attribute": it gave nothing \("Step attribute" failed: /);
  });

  it('given work nodes, only those are bound — how an organ binds just the new tickets', async () => {
    const fresh = await addTicket('T5', 'Ouvert');
    const { bindings, skipped } = await triggers.resolveCOVBindings(analysis, [fresh]);
    assert.deepEqual(bindings.map((b) => b.workNode.getName().get()), ['T5']);
    assert.deepEqual(skipped, []);
  });

  it('the legacy one-shot API still returns the same bindings', async () => {
    const bindings = await triggers.resolveInputRegistersForBinding(analysis);
    assert.deepEqual(names(bindings.map((b) => b.workNode)), ['T1', 'T2', 'T3', 'T5']);
  });

  it('the trigger, read back, names its block — and gives it as inputRegister too, for the organs that read only that', async () => {
    assert.deepEqual(await triggers.getTriggerConfig(analysis), [
      { id: 'step', type: 'COV', blockRef: 'Step attribute', inputRegister: 'Step attribute', threshold: undefined },
    ]);
    const details = await H.manager.getAnalyticDetails(analysis);
    assert.deepEqual(details.triggers, [{ type: 'COV', id: 'step', blockRef: 'Step attribute' }]);
  });

  it('a failing resolver fails — it no longer falls back to binding the anchor node', async () => {
    const broken = await H.factory.createFromJSON(ticketAnalysis('Broken resolver', [
      { ref: 'Tickets', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], parameters: { regexFilter: '^Nothing$' } },
    ]), graph);
    await assert.rejects(() => triggers.resolveCOVWorkNodes(broken), /no child found/);
  });
});

describe('a COV trigger names a block (blockRef)', () => {
  const room = () => {
    const node = makeNode(`Room ${Math.random().toString(36).slice(2, 6)}`, 'geographicRoom');
    return node;
  };
  const roomAnalysis = (anchor, name, blocks, trigger) => ({
    contextName: 'Ctx cov block', analysisName: name, anchorNodeId: anchor.getId().get(),
    triggers: [{ type: 'COV', id: 'cov', ...trigger }],
    executionWorkflow: { blocks },
  });
  const SENSOR = { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], parameters: { regex: 'hasEndpoint', regexFilter: 'Temp' } };

  it('a block that gives an endpoint node binds on its current value', async () => {
    const anchor = room();
    const endpoint = makeEndpoint('Temp', 21);
    await anchor.addChild(endpoint, 'hasEndpoint', PTR_LST);
    const node = await H.factory.createFromJSON(roomAnalysis(anchor, 'endpoint node', [SENSOR], { blockRef: 'Sensor' }), graph);
    const { bindings, skipped } = await triggers.resolveCOVBindings(node);
    assert.deepEqual(skipped, []);
    assert.equal(bindings.length, 1);
    assert.equal(bindings[0].model, (await endpoint.element.load()).currentValue, "the endpoint's current value model");
  });

  it('"$node" binds on the work node itself, when it is an endpoint', async () => {
    const endpoint = makeEndpoint('Pressure', 3);
    const node = await H.factory.createFromJSON(roomAnalysis(endpoint, 'work node', [], { blockRef: '$node' }), graph);
    const { bindings, skipped } = await triggers.resolveCOVBindings(node);
    assert.deepEqual(skipped, []);
    assert.equal(bindings[0].model, (await endpoint.element.load()).currentValue);
    assert.equal(bindings[0].blockRef, '$node');
  });

  it('a node that is not an endpoint is reported, not bound', async () => {
    const anchor = room();
    await anchor.addChild(makeNode('Temp', 'BIMObject'), 'hasEndpoint', PTR_LST);
    const node = await H.factory.createFromJSON(roomAnalysis(anchor, 'not an endpoint', [SENSOR], { blockRef: 'Sensor' }), graph);
    const { bindings, skipped } = await triggers.resolveCOVBindings(node);
    assert.deepEqual(bindings, []);
    assert.match(skipped[0].reason, /block "Sensor": the block gives a node that is not an endpoint/);
  });

  it('only the named block and those it depends on run to bind — the others do not', async () => {
    const ran = [];
    const registry = H.makeRegistry({
      COUNTED: H.fakeAlgorithm('COUNTED', async (input, params) => { ran.push(params?.tag ?? 'COUNTED'); return input; }, {
        parameters: [{ name: 'tag', type: 'string', description: 'test', required: false }],
      }),
    });
    const factory = H.makeFactory(registry);
    const service = new H.mod.AnalysisTriggerService(H.manager, registry);
    const anchor = room();
    await anchor.addChild(makeEndpoint('Temp', 20), 'hasEndpoint', PTR_LST);
    const node = await factory.createFromJSON(roomAnalysis(anchor, 'cone only', [
      { ref: 'Before', algorithmName: 'COUNTED', inputs: ['$node'], parameters: { tag: 'before' } },
      { ...SENSOR, inputs: ['Before'] },
      { ref: 'Elsewhere', algorithmName: 'COUNTED', inputs: ['$node'], parameters: { tag: 'elsewhere' } },
      { ref: 'After', algorithmName: 'COUNTED', inputs: ['Sensor'], parameters: { tag: 'after' } },
    ], { blockRef: 'Sensor' }), graph);
    const { bindings } = await service.resolveCOVBindings(node);
    assert.equal(bindings.length, 1);
    assert.deepEqual(ran, ['before']);
  });

  it('binding writes nothing: a block before the named one that writes does not run, and the skip says so', async () => {
    const anchor = room();
    await anchor.addChild(makeEndpoint('Temp', 20), 'hasEndpoint', PTR_LST);
    // Refused at save (see the checks below); saved as an older module would have, to see the binding hold.
    const node = await H.makeLegacyFactory().createFromJSON(roomAnalysis(anchor, 'writes before', [
      { ref: 'Mark', algorithmName: 'SET_ATTRIBUTE_PARAM', inputs: ['$node'], parameters: { categoryName: 'default', label: 'seen', value: 'yes' } },
      { ...SENSOR, after: ['Mark'] },
    ], { blockRef: 'Sensor' }), graph);
    const { bindings, skipped } = await triggers.resolveCOVBindings(node);
    assert.deepEqual(bindings, []);
    assert.match(skipped[0].reason, /"Mark" writes or acts, and does not run while binding/);
    assert.deepEqual(await attributeService.getAttributesByCategory(anchor, 'default'), [], 'nothing written');
  });

  it('GET_EXECUTION_TRIGGER_BLOCK tells which block a COV run fired on', async () => {
    const block = H.mod.ALGORITHM_REGISTRY.get('GET_EXECUTION_TRIGGER_BLOCK');
    assert.equal(await block.run([], {}, { execution: { referenceTime: 0, trigger: { type: 'COV', blockRef: 'Sensor' } } }), 'Sensor');
    // An organ that only passes inputRegister (it holds the blockRef, see getTriggerConfig).
    assert.equal(await block.run([], {}, { execution: { referenceTime: 0, trigger: { type: 'COV', inputRegister: 'Sensor' } } }), 'Sensor');
  });
});

describe('saving checks what a COV trigger names', () => {
  const config = (trigger, blocks = [
    { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], parameters: { regexFilter: 'Temp' } },
    { ref: 'Model', algorithmName: 'ENDPOINT_NODE_CURRENT_VALUE_MODEL', inputs: ['Sensor'] },
    { ref: 'Value', algorithmName: 'ENDPOINT_NODE_CURRENT_VALUE', inputs: ['Sensor'] },
    { ref: 'Hot', algorithmName: 'GREATER_THAN', inputs: ['Value'], parameters: { threshold: 26 } },
  ]) => ({ contextName: 'Ctx', analysisName: 'cov checks', triggers: [{ type: 'COV', ...trigger }], executionWorkflow: { blocks } });
  const errorsOf = (trigger, blocks) => H.factory.validateConfig(config(trigger, blocks));

  it('accepts a block that gives an endpoint node, a value model or an attribute model, and "$node"', () => {
    assert.deepEqual(errorsOf({ blockRef: 'Sensor' }), []);
    assert.deepEqual(errorsOf({ blockRef: 'Model', threshold: 0.5 }), []);
    assert.deepEqual(errorsOf({ blockRef: '$node' }), []);
    assert.deepEqual(errorsOf({ blockRef: 'Attr' }, [
      { ref: 'Attr', algorithmName: 'GET_ATTRIBUTE_MODEL', inputs: ['$node'], parameters: { categoryName: 'default', label: 'step' } },
    ]), []);
  });

  it('refuses a block that does not exist, with the nearest name', () => {
    assert.deepEqual(errorsOf({ blockRef: 'Senor' }), [
      'triggers[0]: COV blockRef "Senor" is not a top-level block of the executionWorkflow — did you mean "Sensor"?',
    ]);
  });

  it('refuses a block that gives what cannot be watched (a boolean), and a container', () => {
    assert.match(errorsOf({ blockRef: 'Hot' })[0], /COV blockRef "Hot" gives boolean, which cannot be watched/);
    assert.match(errorsOf({ blockRef: 'Loop' }, [
      { ref: 'Kids', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'x' } },
      { ref: 'Loop', algorithmName: 'FOREACH', inputs: ['Kids'], itemRef: 'k', subWorkflow: { outputRef: 'M', blocks: [
        { ref: 'M', algorithmName: 'ENDPOINT_NODE_CURRENT_VALUE_MODEL', inputs: ['k'] },
      ] } },
    ])[0], /COV blockRef "Loop" is a FOREACH/);
  });

  it('refuses a block that depends on one that writes: binding writes nothing, it would get no value', () => {
    assert.match(errorsOf({ blockRef: 'Sensor' }, [
      { ref: 'Mark', algorithmName: 'SET_ATTRIBUTE_PARAM', inputs: ['$node'], parameters: { categoryName: 'default', label: 'seen', value: 'yes' } },
      { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['$node'], after: ['Mark'], parameters: { regexFilter: 'Temp' } },
    ])[0], /COV blockRef "Sensor" depends on "Mark" \(SET_ATTRIBUTE_PARAM\), which write\(s\) or act\(s\)/);
  });

  it('refuses a COV without a block, and a register (gone since 3.11.0)', () => {
    assert.deepEqual(errorsOf({}), ['triggers[0]: COV requires "blockRef" (the block whose value is watched, or "$node")']);
    assert.match(errorsOf({ inputRegister: 'I0' })[0], /COV "inputRegister" is no longer accepted \(3\.11\.0\)/);
    assert.deepEqual(errorsOf({ blockRef: 'Sensor', inputRegister: 'I0' }), ['triggers[0]: COV takes "blockRef" only: remove "inputRegister"']);
  });
});

describe('an analysis saved with a register (before 3.11.0) still binds', () => {
  it('its COV trigger binds on what its input workflow puts in the register', async () => {
    const legacy = await H.makeLegacyFactory().createFromJSON({
      contextName: 'Ctx cov', analysisName: 'Legacy register', anchorNodeId: container.getId().get(),
      triggers: [{ type: 'COV', id: 'step', inputRegister: 'STEP' }],
      worknodeResolver: { blocks: TICKETS },
      inputWorkflow: { blocks: [
        { ref: 'Step attribute', algorithmName: 'GET_ATTRIBUTE_MODEL', inputs: ['$node'], parameters: { categoryName: 'default', label: 'step' } },
        { ref: 'STEP', algorithmName: 'SET_INPUT_REGISTER', inputs: ['Step attribute'], registerAs: 'STEP' },
      ] },
    }, graph);
    const { bindings, skipped } = await triggers.resolveCOVBindings(legacy);
    assert.ok(bindings.length >= 3);
    for (const binding of bindings) {
      assert.equal(binding.inputRegister, 'STEP');
      assert.equal(binding.blockRef, undefined);
      assert.equal(typeof binding.model.bind, 'function');
    }
    assert.ok(skipped.every((s) => /input register "STEP" was not produced/.test(s.reason)));
    assert.deepEqual(await triggers.getTriggerConfig(legacy), [
      { id: 'step', type: 'COV', inputRegister: 'STEP', threshold: undefined },
    ]);
  });
});
