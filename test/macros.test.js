'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');
const AnalysisMacroService = require('../dist/services/AnalysisMacroService').default;
const { MacroConfigError, MacroInUseError } = require('../dist/services/AnalysisMacroService');
const AnalysisSimulationService = require('../dist/services/AnalysisSimulationService').default;
const AnalysisMigrationService = require('../dist/services/AnalysisMigrationService').default;

/**
 * Macros: a workflow defined once in the graph (AnalysisMacroService) and called by MACRO blocks.
 * A block that calls a macro runs it as it is when the analysis runs: saving the macro again
 * changes every analysis that calls it, without saving them.
 */

const real = (name) => H.mod.ALGORITHM_DEFINITIONS.find((a) => a.name === name);
const registry = H.makeRegistry({
  FAIL: H.fakeAlgorithm('FAIL', async () => { throw new Error('boom'); }, { outputType: 'number', inputs: [] }),
  // Keeps what the real block declares: it writes, so a dry run holds it.
  SET_ATTRIBUTE_PARAM: H.core.createAlgorithm({ ...real('SET_ATTRIBUTE_PARAM') }),
});
const factory = H.makeFactory(registry);
const macros = new AnalysisMacroService(H.manager, H.blockManager, factory);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const simulations = new AnalysisSimulationService(H.manager, registry);
const migration = new AnalysisMigrationService(H.manager, registry);
const graph = new H.SpinalGraph('macros');
const makeNode = (name, type) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, undefined));
let building;
let rooms;

before(async () => {
  await SpinalGraphService.setGraph(graph);
  building = makeNode('Bâtiment', 'geographicBuilding');
  rooms = ['Salle 1', 'Salle 2', 'Salle 3'].map((name) => makeNode(name, 'geographicRoom'));
  for (const room of rooms) await building.addChild(room, 'hasRoom', PTR_LST);
});

let count = 0;
const config = (blocks, extra = {}) => ({
  contextName: 'Ctx macros', analysisName: `macro call ${++count}`, anchorNodeId: building.getId().get(),
  executionWorkflow: { blocks }, ...extra,
});
const catalog = () => macros.getCatalog(graph);
const validate = async (cfg) => factory.validateConfig(cfg, { macros: await catalog() });
/** The outputs of the one work node of a run, by block name, and its failures. */
async function run(node, options = {}) {
  const result = await executions.executeAnalysis(node, options);
  assert.equal(result.results.length, 1);
  return result.results[0];
}

/** x · factor + 1, the factor a parameter (2 when not set). */
const scale = (name = 'Scale') => ({
  name,
  description: 'Multiplies, then adds one.',
  outputRef: 'Plus one',
  blocks: [
    { ref: 'X', algorithmName: 'MACRO_INPUT', parameters: { name: 'x', type: 'number', description: 'The number to scale.' } },
    { ref: 'Factor', algorithmName: 'MACRO_PARAMETER', parameters: { name: 'factor', type: 'number', default: '2' } },
    { ref: 'Times', algorithmName: 'MULTIPLY_PARAM', inputs: ['X'], parameterInputs: { value: 'Factor' }, parameters: { value: 1 } },
    { ref: 'Plus one', algorithmName: 'ADD_PARAM', inputs: ['Times'], parameters: { value: 1 } },
  ],
});
const ten = { ref: 'Ten', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 10 } };
const call = (ref, macro, macroInputs, extra = {}) => ({ ref, algorithmName: 'MACRO', macro, macroInputs, ...extra });

describe('a macro is defined once in the graph', () => {
  it('is created, listed with what it looks like from outside, and read back as it was written', async () => {
    assert.deepEqual(await macros.listMacros(graph), []);
    const node = await macros.createMacro(graph, scale());
    const [info] = await macros.listMacros(graph);
    assert.equal(info.name, 'Scale');
    assert.equal(info.staticId, node.getId().get());
    assert.deepEqual(info.inputs, [{ name: 'x', type: 'number', description: 'The number to scale.', required: true }]);
    assert.deepEqual(info.parameters, [{ name: 'factor', type: 'number', description: '', required: false, default: 2 }]);
    assert.equal(info.outputType, 'number');
    assert.equal(info.writes, false);
    assert.deepEqual(info.uses, []);
    assert.equal(info.blockCount, 4);
    assert.ok(info.lastUpdate > 0);

    const read = await macros.getMacroConfig(node);
    assert.equal(read.name, 'Scale');
    assert.equal(read.outputRef, 'Plus one');
    assert.deepEqual(read.blocks.map((block) => block.ref).sort(), ['Factor', 'Plus one', 'Times', 'X']);
    assert.deepEqual(read.blocks.find((block) => block.ref === 'Times'), scale().blocks[2]);
    // What was read can be saved again as it is.
    assert.deepEqual(factory.validateMacro(read, await catalog(), { replaces: 'Scale' }), []);
    assert.equal(await macros.findMacroNode(graph, 'Scale'), node);
    assert.equal(await macros.findMacroNode(graph, node.getId().get()), node);
    assert.equal(await macros.findMacroNode(graph, 'Nope'), undefined);
  });

  it('a second macro of the same name is refused', async () => {
    await assert.rejects(() => macros.createMacro(graph, scale()), (error) => {
      assert.ok(error instanceof MacroConfigError);
      assert.deepEqual(error.errors, ['macro: a macro named "Scale" already exists — a macro\'s name is what blocks call it by']);
      return true;
    });
  });

  it('the inputs are listed by their position, then as declared', async () => {
    const signature = factory.macroSignature({
      name: 'Ordered',
      blocks: [
        { ref: 'C', algorithmName: 'MACRO_INPUT', parameters: { name: 'c' } },
        { ref: 'B', algorithmName: 'MACRO_INPUT', parameters: { name: 'b', position: 2, optional: true } },
        { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'a', position: 1, type: 'SpinalNode' } },
        { ref: 'Out', algorithmName: 'GET_NODE_INFO', inputs: ['A'], after: ['B', 'C'] },
      ],
    }, new Map());
    assert.deepEqual(signature.inputs.map((input) => [input.name, input.type, input.required]), [['a', 'SpinalNode', true], ['b', 'any', false], ['c', 'any', true]]);
    assert.equal(signature.outputType, 'any');
  });
});

describe('a MACRO block runs the macro it calls', () => {
  it('with its inputs wired by name and its parameters set — or their defaults', async () => {
    const cfg = config([
      ten,
      call('Default', 'Scale', { x: 'Ten' }),
      call('Tripled', 'Scale', { x: 'Ten' }, { parameters: { factor: 3 } }),
      { ref: 'After', algorithmName: 'ADD_PARAM', inputs: ['Tripled'], parameters: { value: 100 } },
    ]);
    assert.deepEqual(await validate(cfg), []);
    const node = await factory.createFromJSON(cfg, graph);
    const { executionOutputs, blockFailures } = await run(node);
    assert.equal(blockFailures, undefined);
    assert.deepEqual(executionOutputs, { Ten: 10, Default: 21, Tripled: 31, After: 131 });
  });

  it('a parameter of the macro can be given by a block, and the same block can feed two inputs', async () => {
    await macros.createMacro(graph, {
      name: 'Sum of two',
      blocks: [
        { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'a', type: 'number' } },
        { ref: 'B', algorithmName: 'MACRO_INPUT', parameters: { name: 'b', type: 'number' } },
        { ref: 'Sum', algorithmName: 'SUM_NUMBERS', inputs: ['A', 'B'] },
      ],
    });
    const node = await factory.createFromJSON(config([
      ten,
      { ref: 'Four', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 4 } },
      call('By four', 'Scale', { x: 'Ten' }, { parameterInputs: { factor: 'Four' } }),
      call('Twice', 'Sum of two', { a: 'Ten', b: 'Ten' }),
    ]), graph);
    const { executionOutputs } = await run(node);
    assert.equal(executionOutputs['By four'], 41);
    assert.equal(executionOutputs.Twice, 20);
  });

  it('is read back by name, and its config can be saved again', async () => {
    const cfg = config([ten, call('Tripled', 'Scale', { x: 'Ten' }, { parameters: { factor: 3 }, after: ['Ten'] })]);
    const node = await factory.createFromJSON(cfg, graph);
    const details = await H.manager.getAnalyticDetails(node);
    assert.deepEqual(details.executionWorkflow.blocks.find((block) => block.ref === 'Tripled'), cfg.executionWorkflow.blocks[1]);
    await factory.updateFromJSON(node, { ...details, anchorNodeId: building.getId().get() });
    assert.equal((await run(node)).executionOutputs.Tripled, 31);
  });

  it('inside a FOREACH, with the element wired; "$node" inside the macro is the work node', async () => {
    await macros.createMacro(graph, {
      name: 'Name with work node',
      blocks: [
        { ref: 'Node', algorithmName: 'MACRO_INPUT', parameters: { name: 'node', type: 'SpinalNode' } },
        { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['Node'], parameters: { property: 'name' } },
        { ref: 'Work node', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'name' } },
        { ref: 'Text', algorithmName: 'FORMAT_STRING', inputs: ['Name', 'Work node'], parameters: { template: '{0} de {1}' } },
      ],
    });
    const node = await factory.createFromJSON(config([
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasRoom$' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Label', blocks: [
        call('Label', 'Name with work node', { node: 'room' }),
      ] } },
    ]), graph);
    assert.deepEqual((await run(node)).executionOutputs.Each, ['Salle 1 de Bâtiment', 'Salle 2 de Bâtiment', 'Salle 3 de Bâtiment']);
    // Read back with its call inside the loop.
    const details = await H.manager.getAnalyticDetails(node);
    assert.deepEqual(details.executionWorkflow.blocks[1].subWorkflow.blocks, [call('Label', 'Name with work node', { node: 'room' })]);
  });

  it('in the worknode resolver', async () => {
    await macros.createMacro(graph, {
      name: 'Rooms of',
      blocks: [
        { ref: 'Building', algorithmName: 'MACRO_INPUT', parameters: { name: 'building', type: 'SpinalNode' } },
        { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['Building'], parameters: { regex: '^hasRoom$' } },
      ],
    });
    const node = await factory.createFromJSON(config([
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'name' } },
    ], { worknodeResolver: { blocks: [call('Rooms', 'Rooms of', { building: '$node' })] } }), graph);
    const result = await executions.executeAnalysis(node);
    assert.deepEqual(result.results.map((workNode) => workNode.executionOutputs.Name), ['Salle 1', 'Salle 2', 'Salle 3']);
  });

  it('found again by a process that has not read the macros yet (the organ)', async () => {
    const node = await factory.createFromJSON(config([ten, call('Default', 'Scale', { x: 'Ten' })]), graph);
    const macroNode = await macros.findMacroNode(graph, 'Scale');
    // As in a process that only knows the analysis: the macro node is not in its index.
    delete SpinalGraphService.nodes[macroNode.getId().get()];
    assert.equal(SpinalGraphService.getRealNode(macroNode.getId().get()), undefined);
    assert.equal((await run(node)).executionOutputs.Default, 21);
    assert.equal(SpinalGraphService.getRealNode(macroNode.getId().get()), macroNode);
  });
});

describe('saving a macro again changes every block that calls it', () => {
  it('the analyses that call it run its new blocks at their next run, without being saved', async () => {
    await macros.createMacro(graph, scale('Shared'));
    const first = await factory.createFromJSON(config([ten, call('Out', 'Shared', { x: 'Ten' })]), graph);
    const second = await factory.createFromJSON(config([ten, call('Out', 'Shared', { x: 'Ten' }, { parameters: { factor: 5 } })]), graph);
    assert.equal((await run(first)).executionOutputs.Out, 21);
    assert.equal((await run(second)).executionOutputs.Out, 51);

    const macroNode = await macros.findMacroNode(graph, 'Shared');
    const before = (await macros.getMacroInfo(macroNode)).lastUpdate;
    const changed = scale('Shared');
    changed.blocks[3] = { ref: 'Plus one', algorithmName: 'ADD_PARAM', inputs: ['Times'], parameters: { value: 1000 } };
    await macros.updateMacro(graph, macroNode, changed);
    assert.ok((await macros.getMacroInfo(macroNode)).lastUpdate > before);
    assert.equal((await run(first)).executionOutputs.Out, 1020);
    assert.equal((await run(second)).executionOutputs.Out, 1050);
    // One body, the new one.
    assert.equal((await macroNode.getChildren('hasanalysisMacroBody')).length, 1);
  });

  it('a renamed macro is still the one called, and is read back under its new name', async () => {
    const node = await factory.createFromJSON(config([ten, call('Out', 'Shared', { x: 'Ten' })]), graph);
    const macroNode = await macros.findMacroNode(graph, 'Shared');
    await macros.updateMacro(graph, macroNode, { ...(await macros.getMacroConfig(macroNode)), name: 'Shared scale' });
    assert.equal(await macros.findMacroNode(graph, 'Shared'), undefined);
    assert.equal((await run(node)).executionOutputs.Out, 1020);
    const details = await H.manager.getAnalyticDetails(node);
    assert.equal(details.executionWorkflow.blocks[1].macro, 'Shared scale');
    assert.deepEqual(await validate({ ...details, anchorNodeId: building.getId().get() }), []);
  });

  it('a macro can call a macro; changing the inner one changes the outer one', async () => {
    await macros.createMacro(graph, {
      name: 'Inner',
      blocks: [
        { ref: 'V', algorithmName: 'MACRO_INPUT', parameters: { name: 'v', type: 'number' } },
        { ref: 'Out', algorithmName: 'ADD_PARAM', inputs: ['V'], parameters: { value: 1 } },
      ],
    });
    const outer = await macros.createMacro(graph, {
      name: 'Outer',
      blocks: [
        { ref: 'V', algorithmName: 'MACRO_INPUT', parameters: { name: 'v', type: 'number' } },
        call('Once', 'Inner', { v: 'V' }),
        call('Twice', 'Inner', { v: 'Once' }),
      ],
      outputRef: 'Twice',
    });
    assert.deepEqual((await macros.getMacroInfo(outer)).uses, ['Inner']);
    const node = await factory.createFromJSON(config([ten, call('Out', 'Outer', { v: 'Ten' })]), graph);
    assert.equal((await run(node)).executionOutputs.Out, 12);

    const inner = await macros.findMacroNode(graph, 'Inner');
    const changed = await macros.getMacroConfig(inner);
    changed.blocks.find((block) => block.ref === 'Out').parameters.value = 10;
    await macros.updateMacro(graph, inner, changed);
    assert.equal((await run(node)).executionOutputs.Out, 30);

    assert.deepEqual(await macros.getMacroUsage(graph, inner), { analyses: [], macros: [{ name: 'Outer' }] });
    const usage = await macros.getMacroUsage(graph, outer);
    assert.deepEqual(usage.macros, []);
    assert.deepEqual(usage.analyses.map((analysis) => [analysis.analysisName, analysis.contextName, analysis.active]), [[node.getName().get(), 'Ctx macros', false]]);
  });
});

describe('a MACRO block wired in every way', () => {
  it('"$node" mixed with blocks and one block twice, at the top level and inside a loop: each input gets its value, and the call reads back', async () => {
    await macros.createMacro(graph, {
      name: 'Three names',
      outputRef: 'Text',
      blocks: [
        { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'a', type: 'SpinalNode', position: 3 } },
        { ref: 'B', algorithmName: 'MACRO_INPUT', parameters: { name: 'b', type: 'any', position: 1 } },
        { ref: 'C', algorithmName: 'MACRO_INPUT', parameters: { name: 'c', type: 'SpinalNode', position: 2 } },
        { ref: 'Name a', algorithmName: 'GET_NODE_INFO', inputs: ['A'], parameters: { property: 'name' } },
        { ref: 'Name c', algorithmName: 'GET_NODE_INFO', inputs: ['C'], parameters: { property: 'name' } },
        { ref: 'Text', algorithmName: 'FORMAT_STRING', inputs: ['Name a', 'B', 'Name c'], parameters: { template: 'a={0} b={1} c={2}' } },
      ],
    });
    const rooms = { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasRoom$' } };
    const first = { ref: 'First', algorithmName: 'FIRST_NODE', inputs: ['Rooms'] };
    const top = call('Top', 'Three names', { a: '$node', b: 'Ten', c: 'First' });
    const twice = call('Twice', 'Three names', { c: 'First', a: 'First', b: 'Ten' });
    const inner = call('Inner', 'Three names', { a: 'room', c: '$node', b: 'Ten' }, { after: ['Top'] });
    const cfg = config([ten, rooms, first, top, twice,
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Inner', blocks: [inner] } },
    ]);
    assert.deepEqual(await validate(cfg), []);
    const node = await factory.createFromJSON(cfg, graph);
    const { executionOutputs, blockFailures } = await run(node);
    assert.equal(blockFailures, undefined);
    assert.equal(executionOutputs.Top, 'a=Bâtiment b=10 c=Salle 1');
    assert.equal(executionOutputs.Twice, 'a=Salle 1 b=10 c=Salle 1');
    assert.deepEqual(executionOutputs.Each, ['a=Salle 1 b=10 c=Bâtiment', 'a=Salle 2 b=10 c=Bâtiment', 'a=Salle 3 b=10 c=Bâtiment']);

    // Read back in the macro's order of inputs (b, c, a), and saved again as it is.
    const details = await H.manager.getAnalyticDetails(node);
    const read = Object.fromEntries(details.executionWorkflow.blocks.map((block) => [block.ref, block]));
    assert.deepEqual(read.Top, call('Top', 'Three names', { b: 'Ten', c: 'First', a: '$node' }));
    assert.deepEqual(read.Twice, call('Twice', 'Three names', { b: 'Ten', c: 'First', a: 'First' }));
    assert.deepEqual(read.Each.subWorkflow.blocks, [call('Inner', 'Three names', { b: 'Ten', c: '$node', a: 'room' }, { after: ['Top'] })]);
    await factory.updateFromJSON(node, { ...details, anchorNodeId: building.getId().get() });
    assert.equal((await run(node)).executionOutputs.Top, 'a=Bâtiment b=10 c=Salle 1');
  });

  it('a macro whose output changes type changes what the macros that call it give: their callers are checked against it', async () => {
    const innerNode = await macros.createMacro(graph, { name: 'Gives', blocks: [{ ref: 'N', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 1 } }] });
    const outerNode = await macros.createMacro(graph, { name: 'Passes on', blocks: [call('Given', 'Gives', {})] });
    assert.equal((await macros.getMacroInfo(outerNode)).outputType, 'number');
    await macros.updateMacro(graph, innerNode, { name: 'Gives', blocks: [{ ref: 'T', algorithmName: 'FORMAT_STRING', parameters: { template: 'x' } }] });
    assert.equal((await macros.getMacroInfo(outerNode)).outputType, 'string');
    assert.deepEqual(await validate(config([call('Out', 'Passes on', {}), { ref: 'Round', algorithmName: 'GREATER_THAN', inputs: ['Out'], parameters: { threshold: 1 } }])), []);
    assert.deepEqual(await validate(config([call('Out', 'Passes on', {}), { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['Out'] }])), [
      'executionWorkflow.Name: GET_NODE_INFO\'s input 1 "node" takes SpinalNode, but "Out" gives string',
    ]);
  });
});

describe('what a save refuses about macros', () => {
  it('a MACRO block: unknown macro, unknown or unwired input, wrong type, "inputs", parameters', async () => {
    assert.deepEqual(await validate(config([ten, call('Out', 'Scal', { x: 'Ten' })])), [
      'executionWorkflow.Out: unknown macro "Scal" — did you mean "Scale"?',
    ]);
    assert.deepEqual(await validate(config([ten, call('Out', 'Scale', { y: 'Ten' })])), [
      'executionWorkflow.Out: macroInputs names an unknown input "y" of the macro "Scale" — did you mean "x"? (its inputs: x)',
      'executionWorkflow.Out: the macro "Scale"\'s input "x" (number) is not wired',
    ]);
    assert.deepEqual(await validate(config([call('Out', 'Scale', { x: '$node' })])), [
      'executionWorkflow.Out: the macro "Scale"\'s input "x" takes number, but "$node" gives SpinalNode',
    ]);
    assert.deepEqual(await validate(config([call('Out', 'Scale', { x: 'Nothing' })])), [
      'executionWorkflow.Out: macroInputs.x "Nothing" does not resolve to a known block ref, itemRef, or "$node"',
    ]);
    assert.deepEqual(await validate(config([ten, { ref: 'Out', algorithmName: 'MACRO', macro: 'Scale', inputs: ['Ten'] }])), [
      'executionWorkflow.Out: a MACRO block wires its macro\'s inputs by name — "macroInputs": { "<input>": "<ref>" } — not with "inputs"',
      'executionWorkflow.Out: the macro "Scale"\'s input "x" (number) is not wired',
    ]);
    assert.deepEqual(await validate(config([ten, call('Out', 'Scale', { x: 'Ten' }, { parameters: { factor: 'two', other: 1 } })])), [
      'executionWorkflow.Out: parameter "factor" must be a number, got "two"',
      'executionWorkflow.Out: unknown parameter "other" for the macro "Scale" (its parameters: factor)',
    ]);
    assert.deepEqual(await validate(config([ten, { ref: 'Out', algorithmName: 'MACRO', macroInputs: { x: 'Ten' } }])), [
      'executionWorkflow.Out: a MACRO block must name the macro it calls ("macro")',
    ]);
    assert.deepEqual(await validate(config([{ ...ten, macro: 'Scale' }])), [
      'executionWorkflow.Ten: "macro" and "macroInputs" only apply to a MACRO block',
    ]);
    // Without a library, only what does not need the macro is checked: the save checks the rest.
    assert.deepEqual(factory.validateConfig(config([ten, call('Out', 'Scal', { y: 'Ten' })])), []);
    await assert.rejects(() => factory.createFromJSON(config([ten, call('Out', 'Scal', { x: 'Ten' })]), graph), /unknown macro "Scal"/);
  });

  it('the output of a MACRO block is typed by its macro: what it feeds is checked', async () => {
    assert.deepEqual(await validate(config([ten, call('Out', 'Scale', { x: 'Ten' }), { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['Out'] }])), [
      'executionWorkflow.Name: GET_NODE_INFO\'s input 1 "node" takes SpinalNode, but "Out" gives number',
    ]);
  });

  it('MACRO_INPUT and MACRO_PARAMETER outside a macro, or inside a container of a macro', async () => {
    assert.deepEqual(await validate(config([{ ref: 'X', algorithmName: 'MACRO_INPUT', parameters: { name: 'x' } }])), [
      'executionWorkflow.X: MACRO_INPUT only applies inside a macro, where it gives what the block that calls the macro wired',
    ]);
    assert.deepEqual(factory.validateMacro({
      name: 'Nested input',
      blocks: [
        { ref: 'L', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] },
        { ref: 'Each', algorithmName: 'FOREACH', inputs: ['L'], itemRef: 'item', subWorkflow: { outputRef: 'X', blocks: [
          { ref: 'X', algorithmName: 'MACRO_INPUT', parameters: { name: 'x' } },
        ] } },
      ],
    }, new Map()), [
      'macro.Each.subWorkflow.X: MACRO_INPUT must be at the top level of the macro\'s blocks, not inside a FOREACH / FILTER / IF (the blocks inside can read it)',
    ]);
  });

  it('a macro: its name, its inputs named once, its output, a call to itself or in a cycle', async () => {
    const library = await catalog();
    assert.deepEqual(factory.validateMacro({ name: ' ', blocks: [] }, library), [
      'macro: missing or invalid "name"',
      'macro: a macro needs at least one block',
    ]);
    assert.deepEqual(factory.validateMacro({
      name: 'Twice x',
      blocks: [
        { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'x' } },
        { ref: 'B', algorithmName: 'MACRO_INPUT', parameters: { name: 'x' } },
        { ref: 'C', algorithmName: 'MACRO_INPUT', parameters: { type: 'node' } },
      ],
    }, library), [
      'macro.C: parameter "type" must be one of "any", "number", "string", "boolean", "SpinalNode", "SpinalNode[]", "SpinalDateValue[]", "object", "any[]", got "node"',
      'macro.C: missing required parameter "name" of MACRO_INPUT',
      'macro.B: the input "x" is already declared by "A"',
      'macro: 3 blocks are used by no other block ("A", "B", "C") — set "outputRef" to the one whose output is the macro\'s output',
    ]);
    assert.deepEqual(factory.validateMacro({ name: 'Self', blocks: [ten, call('Again', 'Self', {})], outputRef: 'Again' }, library), [
      'macro.Again: the macro calls itself',
    ]);
    // "Inner" is called by "Outer": making it call "Outer" would never end.
    const inner = await macros.getMacroConfig(await macros.findMacroNode(graph, 'Inner'));
    const looping = { ...inner, outputRef: 'Loop', blocks: [...inner.blocks, call('Loop', 'Outer', { v: 'Out' })] };
    assert.deepEqual(factory.validateMacro(looping, library, { replaces: 'Inner' }), [
      'macro: it calls the macro "Outer", which calls this macro: they would call each other in a cycle',
    ]);
    await assert.rejects(() => macros.updateMacro(graph, null, looping), /not a macro/);
  });

  it('a COV trigger on a MACRO block: watched by its output type, refused when the macro writes', async () => {
    await macros.createMacro(graph, {
      name: 'Flag and give',
      blocks: [
        { ref: 'Node', algorithmName: 'MACRO_INPUT', parameters: { name: 'node', type: 'SpinalNode' } },
        { ref: 'Flag', algorithmName: 'SET_ATTRIBUTE_PARAM', inputs: ['Node'], parameters: { categoryName: 'default', label: 'vu', value: 'oui', createIfNotExist: true } },
        { ref: 'First', algorithmName: 'FIRST_NODE', inputs: ['Node'], after: ['Flag'] },
      ],
      outputRef: 'First',
    });
    assert.equal((await macros.getMacroInfo(await macros.findMacroNode(graph, 'Flag and give'))).writes, true);
    const trigger = (blockRef) => ({ triggers: [{ type: 'COV', blockRef }] });
    assert.deepEqual(await validate(config([ten, call('Out', 'Scale', { x: 'Ten' })], trigger('Out'))), [
      'triggers[0]: COV blockRef "Out" gives number, which cannot be watched — name the block that gives the endpoint node, or ENDPOINT_NODE_CURRENT_VALUE_MODEL / GET_ATTRIBUTE_MODEL',
    ]);
    assert.deepEqual(await validate(config([call('Out', 'Flag and give', { node: '$node' })], trigger('Out'))), [
      'triggers[0]: COV blockRef "Out" depends on "Out" (the macro "Flag and give"), which write(s) or act(s): to bind, the blocks before "Out" run writing nothing, so it would get no value — make it depend on blocks that only read',
    ]);
  });
});

describe('what goes wrong inside a macro', () => {
  let failing;
  before(async () => {
    await macros.createMacro(graph, {
      name: 'Fails',
      blocks: [
        { ref: 'Boom', algorithmName: 'FAIL' },
        { ref: 'After boom', algorithmName: 'ADD_PARAM', inputs: ['Boom'], parameters: { value: 1 } },
      ],
    });
    failing = await factory.createFromJSON(config([
      ten,
      call('Broken', 'Fails', {}),
      { ref: 'Next', algorithmName: 'ADD_PARAM', inputs: ['Broken'], parameters: { value: 1 } },
      { ref: 'Beside', algorithmName: 'ADD_PARAM', inputs: ['Ten'], parameters: { value: 1 } },
    ]), graph);
  });

  it('a failed block of the macro is reported with the macro as its place; the MACRO block and what waits for it are skipped', async () => {
    const result = await run(failing);
    assert.equal(result.success, true);
    assert.deepEqual(result.executionOutputs, { Ten: 10, Beside: 11 });
    const failures = result.blockFailures.map((failure) => [failure.blockName, failure.reason, failure.within?.map((step) => `${step.blockName}:${step.macro}`).join('>')]);
    assert.deepEqual(failures, [
      ['Boom', 'error', 'Broken:Fails'],
      ['After boom', 'skipped', 'Broken:Fails'],
      ['Broken', 'skipped', undefined],
      ['Next', 'skipped', undefined],
    ]);
    assert.match(result.blockFailures[0].error, /Block "Boom" \(FAIL\): boom/);
    assert.equal(H.mod.describeFailurePlace(result.blockFailures[0]), ' (in Broken (macro « Fails »))');
  });

  it('under the "stop" policy the work node stops on it', async () => {
    const node = await factory.createFromJSON(config([call('Broken', 'Fails', {})], { errorPolicy: 'stop' }), graph);
    const result = await run(node);
    assert.equal(result.success, false);
    assert.match(result.error, /Block "Boom" \(FAIL\): boom/);
  });

  it('a traced run keeps what the blocks of the macro gave', async () => {
    const node = await factory.createFromJSON(config([ten, call('Tripled', 'Scale', { x: 'Ten' }, { parameters: { factor: 3 } })]), graph);
    const { subWorkflows } = await run(node, { trace: true });
    assert.equal(subWorkflows.length, 1);
    const [trace] = subWorkflows;
    assert.deepEqual([trace.blockName, trace.algorithmName, trace.macro, trace.total, trace.workflow], ['Tripled', 'MACRO', 'Scale', 1, 'execution']);
    assert.deepEqual(trace.blocks.sort(), ['Factor', 'Plus one', 'Times', 'X']);
    assert.deepEqual(trace.runs, [{ index: 0, outputs: { X: 10, Factor: 3, Times: 30, 'Plus one': 31 } }]);
  });

  it('a run that writes nothing holds the blocks of the macro that write — and the MACRO block when its output waits for one', async () => {
    const node = await factory.createFromJSON(config([
      call('Flagged', 'Flag and give', { node: '$node' }),
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['Flagged'], parameters: { property: 'name' } },
    ]), graph);
    const dry = await run(node, { dryRun: true });
    assert.deepEqual(dry.blockFailures.map((failure) => [failure.blockName, failure.reason]), [
      ['Flag', 'dryRun'], ['First', 'skipped'], ['Flagged', 'dryRun'], ['Name', 'skipped'],
    ]);
    assert.deepEqual((await attributeService.getAttributesByCategory(building, 'default')).map((attribute) => attribute.label.get()), []);
    // For real, it writes and gives the node.
    const live = await run(node);
    assert.equal(live.blockFailures, undefined);
    assert.equal(live.executionOutputs.Name, 'Bâtiment');
    assert.deepEqual((await attributeService.getAttributesByCategory(building, 'default')).map((attribute) => attribute.label.get()), ['vu']);
  });

  it('a simulation of a config that calls a macro runs it, though built in a private graph', async () => {
    const result = await simulations.simulate(config([ten, call('Out', 'Scale', { x: 'Ten' })]), { anchorTarget: building, graph });
    assert.equal(result.results[0].executionOutputs.Out, 21);
    await assert.rejects(
      () => simulations.simulate(config([ten, call('Out', 'Scal', { x: 'Ten' })]), { anchorTarget: building, graph }),
      (error) => { assert.deepEqual(error.errors, ['executionWorkflow.Out: unknown macro "Scal" — did you mean "Scale"?']); return true; }
    );
  });
});

describe('a macro whose inputs and parameters change', () => {
  let node;
  let macroNode;
  const widened = (inputParameters) => ({
    name: 'Evolves',
    outputRef: 'Out',
    blocks: [
      { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'a', type: 'number' } },
      { ref: 'B', algorithmName: 'MACRO_INPUT', parameters: { name: 'b', type: 'number', ...inputParameters } },
      { ref: 'Out', algorithmName: 'SUM_NUMBERS', inputs: ['A'], after: ['B'] },
    ],
  });
  before(async () => {
    macroNode = await macros.createMacro(graph, {
      name: 'Evolves',
      blocks: [
        { ref: 'A', algorithmName: 'MACRO_INPUT', parameters: { name: 'a', type: 'number' } },
        { ref: 'Old', algorithmName: 'MACRO_INPUT', parameters: { name: 'old', type: 'number' } },
        { ref: 'Gain', algorithmName: 'MACRO_PARAMETER', parameters: { name: 'gain', type: 'number', default: '1' } },
        { ref: 'Out', algorithmName: 'SUM_NUMBERS', inputs: ['A', 'Old'], after: ['Gain'] },
      ],
      outputRef: 'Out',
    });
    node = await factory.createFromJSON(config([
      ten,
      { ref: 'Five', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 5 } },
      call('Out', 'Evolves', { old: 'Five', a: 'Ten' }, { parameters: { gain: 2 } }),
    ]), graph);
    assert.equal((await run(node)).executionOutputs.Out, 15);
  });

  it('the change is checked before it is saved: an input it no longer has breaks nothing, one it now requires does', async () => {
    const optional = await macros.checkMacroChange(graph, macroNode, widened({ optional: true }));
    assert.deepEqual([optional.errors, optional.broken, optional.callers], [[], [], 1]);
    assert.deepEqual(optional.signature.inputs.map((input) => input.name), ['a', 'b']);

    const required = await macros.checkMacroChange(graph, macroNode, widened({}));
    assert.deepEqual(required.broken, [{
      analysisName: node.getName().get(), contextName: 'Ctx macros', active: false,
      problems: ['executionWorkflow.Out: the macro "Evolves"\'s input "b" (number) is not wired'],
    }]);
    const refused = await macros.checkMacroChange(graph, macroNode, { name: 'Evolves', blocks: [] });
    assert.deepEqual(refused.errors, ['macro: a macro needs at least one block']);
    // Nothing was saved.
    assert.equal((await run(node)).executionOutputs.Out, 15);
  });

  it('an input and a parameter the macro no longer has are no longer read: the block still waits for what fed them', async () => {
    await macros.updateMacro(graph, macroNode, widened({ optional: true }));
    assert.equal((await run(node)).executionOutputs.Out, 10);
    const details = await H.manager.getAnalyticDetails(node);
    assert.deepEqual(details.executionWorkflow.blocks.find((block) => block.ref === 'Out'), {
      ref: 'Out', algorithmName: 'MACRO', macro: 'Evolves', macroInputs: { a: 'Ten' }, after: ['Five'],
    });
    assert.deepEqual(await validate({ ...details, anchorNodeId: building.getId().get() }), []);
    assert.equal((await migration.checkStoredAnalytic(node)).verdict, 'ok');
  });

  it('an input it now requires fails the calls that do not wire it, saying so — and the migration check lists them', async () => {
    await macros.updateMacro(graph, macroNode, widened({}));
    const result = await run(node);
    const failure = result.blockFailures.find((entry) => entry.blockName === 'B');
    assert.match(failure.error, /macro "Evolves": its input "b" is not wired by "Out" — the macro gained this input after the block was saved/);
    assert.equal(result.executionOutputs.Out, undefined);
    const check = await migration.checkStoredAnalytic(node);
    assert.equal(check.verdict, 'manual');
    assert.deepEqual(check.errors, ['executionWorkflow.Out: the macro "Evolves"\'s input "b" (number) is not wired']);
  });
});

describe('deleting a macro', () => {
  it('is refused while blocks call it; forced, the blocks that call it fail saying it is gone', async () => {
    const macroNode = await macros.createMacro(graph, scale('Short lived'));
    const node = await factory.createFromJSON(config([ten, call('Out', 'Short lived', { x: 'Ten' })]), graph);
    await assert.rejects(() => macros.deleteMacro(graph, macroNode), (error) => {
      assert.ok(error instanceof MacroInUseError);
      assert.match(error.message, /The macro "Short lived" is called by the analysis "macro call \d+" \(Ctx macros\)/);
      assert.equal(error.usage.analyses.length, 1);
      return true;
    });
    await macros.deleteMacro(graph, macroNode, { force: true });
    assert.equal(await macros.findMacroNode(graph, 'Short lived'), undefined);
    const result = await run(node);
    assert.match(result.blockFailures[0].error, /Block "Out" \(MACRO\): the macro "Short lived" no longer exists/);
    // Read back as it was saved, and refused at the next save.
    const details = await H.manager.getAnalyticDetails(node);
    assert.deepEqual(details.executionWorkflow.blocks[1], call('Out', 'Short lived', { x: 'Ten' }));
    assert.deepEqual(await validate(details), ['executionWorkflow.Out: unknown macro "Short lived"']);
    // A macro no block calls goes without being forced, and its name is free again.
    const unused = await macros.createMacro(graph, scale('Short lived'));
    await macros.deleteMacro(graph, unused);
    assert.deepEqual((await macros.listMacros(graph)).filter((macro) => macro.name === 'Short lived'), []);
  });
});

describe('the catalog lists the macro blocks', () => {
  it('in their own category, in French too', () => {
    const french = H.mod.getAlgorithmCatalog('fr');
    assert.deepEqual(french.algorithms.MACRO.map((block) => [block.name, block.label]), [
      ['MACRO', 'Macro'], ['MACRO_INPUT', 'Entrée de macro'], ['MACRO_PARAMETER', 'Paramètre de macro'],
    ]);
    assert.equal(french.categories.find((category) => category.id === 'MACRO').label, 'Macros');
  });
});
