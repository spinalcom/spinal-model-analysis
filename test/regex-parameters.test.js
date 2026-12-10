'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService, SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');

/**
 * Regexes written in a block's parameters: an invalid one fails the block with a message naming the
 * parameter (the wording FIND_IN_CONTEXT already used), and a static one is refused when the
 * analytic is saved. FILTER_NODE / FIND_NODE / GET_NODE_CHILD / GET_NODE_PARENT match a number or a
 * boolean by its text.
 */

const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
const makeNode = (info) => SpinalGraphService.getRealNode(SpinalGraphService.createNode(info, undefined));
const names = (nodes) => nodes.map((node) => node.getName().get());

describe('regex parameters at run time', () => {
  const room = makeNode({ name: 'Room', type: 'geographicRoom' });

  for (const [name, params, parameter] of [
    ['GET_NODE_CHILDREN', { regex: '(' }, 'regex'],
    ['GET_NODE_PARENTS', { regex: '[a-' }, 'regex'],
    ['GET_NODE_CHILD', { regexFilter: '(' }, 'regexFilter'],
    ['GET_NODE_CHILD', { regex: '(', regexFilter: 'x' }, 'regex'],
    ['GET_NODE_PARENT', { regexFilter: '*' }, 'regexFilter'],
    ['GET_NODE_PARENT', { regex: '(', regexFilter: 'x' }, 'regex'],
    ['FILTER_NODE', { filterProperty: 'name', regexFilter: '(' }, 'regexFilter'],
    ['FIND_NODE', { filterProperty: 'name', regexFilter: '+' }, 'regexFilter'],
    ['FIND_IN_CONTEXT', { type: 'x', regexFilter: '(' }, 'regexFilter'],
  ]) {
    it(`${name}: an invalid "${parameter}" names the block and the parameter`, async () => {
      const source = params[parameter];
      const expected = new RegExp(`^Error: ${name}: invalid "${parameter}" /${source.replace(/[[\]()*+]/g, '\\$&')}/: Invalid regular expression`);
      await assert.rejects(() => algo(name).run(room, params), expected);
    });
  }

  it('GET_NODES_BY_PATH names the line of the path', async () => {
    await assert.rejects(
      () => algo('GET_NODES_BY_PATH').run(room, { path: 'hasRoom\nhasBimObject [name ~ (]' }),
      /^Error: GET_NODES_BY_PATH: path line 2 "hasBimObject \[name ~ \(\]": invalid regex \/\(\/: Invalid regular expression/
    );
  });

  it('the executor tags the error with the block, as for any failure', async () => {
    const executor = H.makeExecutor(H.makeRegistry());
    const dag = {
      blocks: [{
        id: 'b1', name: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', parameters: { regex: '(' },
        inputBlockIds: [H.WORK_NODE_RESERVED_ID], orderBlockIds: [],
      }],
    };
    const context = await H.runDag(executor, dag, { errorPolicy: 'continue', workNode: room });
    assert.match(context.failures[0].error, /^Block "Rooms" \(GET_NODE_CHILDREN\): GET_NODE_CHILDREN: invalid "regex" \/\(\/: /);
  });
});

describe('FILTER_NODE / FIND_NODE / GET_NODE_CHILD match numbers and booleans by their text', () => {
  const floor2 = makeNode({ name: 'Étage 2', type: 'geographicFloor', level: 2, heated: true });
  const floor10 = makeNode({ name: 'Étage 10', type: 'geographicFloor', level: 10, heated: false });
  const roof = makeNode({ name: 'Toit', type: 'geographicFloor' });
  const all = [floor2, floor10, roof];

  it('FILTER_NODE: a number, a boolean; a node without the property is left out', async () => {
    assert.deepEqual(names(await algo('FILTER_NODE').run(all, { filterProperty: 'level', regexFilter: '^2$' })), ['Étage 2']);
    assert.deepEqual(names(await algo('FILTER_NODE').run(all, { filterProperty: 'level', regexFilter: '^1' })), ['Étage 10']);
    assert.deepEqual(names(await algo('FILTER_NODE').run(all, { filterProperty: 'heated', regexFilter: '^false$' })), ['Étage 10']);
    assert.deepEqual(names(await algo('FILTER_NODE').run(all, { filterProperty: 'name', regexFilter: '^Étage' })), ['Étage 2', 'Étage 10']);
  });

  it('FIND_NODE: the same matching, one node', async () => {
    assert.equal((await algo('FIND_NODE').run(all, { filterProperty: 'level', regexFilter: '^10$' })).getName().get(), 'Étage 10');
    assert.equal((await algo('FIND_NODE').run(all, { filterProperty: 'heated', regexFilter: 'true' })).getName().get(), 'Étage 2');
    assert.equal(await algo('FIND_NODE').run(all, { filterProperty: 'level', regexFilter: '^3$', ifNotFound: 'null' }), null);
    await assert.rejects(() => algo('FIND_NODE').run(all, { filterProperty: 'level', regexFilter: '^3$' }), /No node found matching level =~ \/\^3\$\//);
  });

  it('GET_NODE_CHILD: the same matching, on the children', async () => {
    const building = makeNode({ name: 'Bâtiment', type: 'geographicBuilding' });
    for (const floor of all) await building.addChild(floor, 'hasGeographicFloor', PTR_LST);
    const found = await algo('GET_NODE_CHILD').run(building, { regex: '^hasGeographicFloor$', filterProperty: 'level', regexFilter: '^2$' });
    assert.equal(found.getName().get(), 'Étage 2');
  });

  it('missing parameters are named', async () => {
    await assert.rejects(() => algo('FILTER_NODE').run(all, { filterProperty: 'name' }), /FILTER_NODE requires a non-empty "regexFilter" parameter/);
    await assert.rejects(() => algo('FIND_NODE').run(all, { regexFilter: 'x' }), /FIND_NODE requires a non-empty "filterProperty" parameter/);
  });
});

describe('regex parameters at save time', () => {
  const config = (blocks) => ({ contextName: 'Ctx regex', analysisName: 'regex', executionWorkflow: { blocks } });
  const validate = (blocks) => H.factory.validateConfig(config(blocks));

  it('the catalog marks its regex parameters', () => {
    const format = (name, parameter) => algo(name).parameters.find((p) => p.name === parameter).format;
    assert.equal(format('GET_NODE_CHILDREN', 'regex'), 'regex');
    assert.equal(format('FILTER_NODE', 'regexFilter'), 'regex');
    assert.equal(format('MATCHES_REGEX', 'pattern'), 'regex');
    assert.equal(format('MATCHES_REGEX', 'flags'), 'regexFlags');
    assert.equal(format('GET_NODES_BY_PATH', 'path'), 'nodePath');
    const catalog = H.mod.getAlgorithmCatalog('fr');
    const listed = Object.values(catalog.algorithms).flat().find((block) => block.name === 'FIND_NODE');
    assert.equal(listed.parameters.find((p) => p.name === 'regexFilter').format, 'regex', 'served to the builder');
  });

  it('an invalid static regex is refused, with the message the block would fail with', () => {
    assert.deepEqual(validate([
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '(' } },
      { ref: 'Offices', algorithmName: 'FILTER_NODE', inputs: ['Rooms'], parameters: { filterProperty: 'name', regexFilter: '^Bureau[' } },
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] },
      { ref: 'Is office', algorithmName: 'MATCHES_REGEX', inputs: ['Name'], parameters: { pattern: '?', flags: 'i' } },
      { ref: 'Bad flags', algorithmName: 'MATCHES_REGEX', inputs: ['Name'], parameters: { pattern: 'ok', flags: 'q' } },
      { ref: 'Path', algorithmName: 'GET_NODES_BY_PATH', inputs: ['$node'], parameters: { path: 'hasGeographicFloor\nhasGeographicRoom [name ~ (]' } },
    ]).map((error) => error.replace(/: Invalid regular expression.*$|: Invalid flags.*$/, ': …')), [
      'executionWorkflow.Rooms: invalid "regex" /(/: …',
      'executionWorkflow.Offices: invalid "regexFilter" /^Bureau[/: …',
      'executionWorkflow.Is office: invalid "pattern" /?/i: …',
      'executionWorkflow.Bad flags: invalid "flags" "q": …',
      'executionWorkflow.Path: invalid "path": path line 2 "hasGeographicRoom [name ~ (]": invalid regex /(/: …',
    ]);
  });

  it('inside a FOREACH too; valid, blank and block-given regexes pass', () => {
    assert.deepEqual(validate([
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: '^hasGeographicRoom$' } },
      { ref: 'Pattern', algorithmName: 'FORMAT_STRING', parameters: { template: '(' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Children', blocks: [
        { ref: 'Children', algorithmName: 'GET_NODE_CHILDREN', inputs: ['room'], parameters: { regex: '' }, parameterInputs: { regex: 'Pattern' } },
        { ref: 'Sensor', algorithmName: 'FIND_NODE', inputs: ['Children'], parameters: { filterProperty: 'name', regexFilter: 'Temp(' } },
      ] } },
    ]), ['executionWorkflow.Each.subWorkflow.Sensor: invalid "regexFilter" /Temp(/: Invalid regular expression: /Temp(/: Unterminated group']);
  });
});
