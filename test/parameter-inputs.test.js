'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { coerceParameterValue } = require('../dist/services/parameterValues');

// A block that gives back the parameters it ran with: one of each declared type, one with choices.
const ECHO = H.core.createAlgorithm({
  name: 'ECHO_PARAMS',
  description: 'test stand-in',
  inputs: [{ name: 'any', types: ['any'], description: '', required: false }],
  outputType: 'any',
  parameters: [
    { name: 'label', type: 'string', description: '', required: true },
    { name: 'count', type: 'number', description: '', required: false },
    { name: 'flag', type: 'boolean', description: '', required: false },
    { name: 'mode', type: 'string', description: '', options: ['Ticket', 'Alarm'], required: false },
  ],
  run: async (_input, params) => ({ ...params }),
});
const VALUE = H.core.createAlgorithm({
  name: 'VALUE',
  description: 'test stand-in: outputs its "json" parameter, parsed',
  inputs: [],
  outputType: 'any',
  parameters: [{ name: 'json', type: 'string', description: '', required: true }],
  run: async (_input, params) => JSON.parse(params.json),
});
const FAILS = H.fakeAlgorithm('FAILS', async () => { throw new Error('boom'); });

// A parameter read before the run (as FETCH_INPUT_REGISTER's register name was): it cannot come from a block.
const STATIC_ONLY = H.core.createAlgorithm({
  name: 'STATIC_ONLY',
  description: 'test stand-in',
  inputs: [],
  outputType: 'any',
  parameters: [{ name: 'key', type: 'string', description: '', required: true, dynamic: false }],
  run: async (_input, params) => params.key,
});
const registry = H.makeRegistry({ ECHO_PARAMS: ECHO, VALUE, FAILS, STATIC_ONLY });
const factory = H.makeFactory(registry);
const executor = H.makeExecutor(registry);
const graph = new H.SpinalGraph('parameter-inputs');
const anchor = H.createAnchor('Room P');
const value = (ref, json) => ({ ref, algorithmName: 'VALUE', parameters: { json: JSON.stringify(json) } });
const config = (analysisName, blocks) =>
  ({ contextName: 'Ctx parameter inputs', analysisName, anchorNodeId: anchor.id, executionWorkflow: { blocks } });
const build = (cfg) => H.createAndLoad(cfg, graph, factory);
const run = (dag, errorPolicy = 'continue') => H.runDag(executor, dag, { errorPolicy });

describe('parameters given by blocks (parameterInputs)', () => {
  it('a given value replaces the static one, converted to the declared type', async () => {
    const { dag } = await build(config('typed', [
      value('Label', 'Clim'), value('Count', '42'), value('Flag', 'TRUE'), value('Mode', 'alarm'),
      { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameters: { label: 'static', count: 1 },
        parameterInputs: { label: 'Label', count: 'Count', flag: 'Flag', mode: 'Mode' } },
    ]));
    const ctx = await run(dag, 'stop');
    assert.deepEqual(H.outputOf(dag, ctx, 'Echo'), { label: 'Clim', count: 42, flag: true, mode: 'Alarm' });
  });

  it('no value (null, blank) keeps the static value', async () => {
    const { dag } = await build(config('fallback', [
      value('Nothing', null), value('Blank', '  '),
      { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameters: { label: 'static', count: 7 },
        parameterInputs: { label: 'Blank', count: 'Nothing' } },
    ]));
    const ctx = await run(dag, 'stop');
    assert.deepEqual(H.outputOf(dag, ctx, 'Echo'), { label: 'static', count: 7 });
  });

  it('a required parameter may be left empty when a block gives it', async () => {
    const { dag } = await build(config('required', [
      value('Label', 'from a block'),
      { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameterInputs: { label: 'Label' } },
    ]));
    const ctx = await run(dag, 'stop');
    assert.equal(H.outputOf(dag, ctx, 'Echo').label, 'from a block');
  });

  it('inside a FOREACH: a sibling per element, and an outer block declared later', async () => {
    const { dag } = await build(config('foreach values', [
      value('Rows', [{ label: 'A', n: 1 }, { label: 'B', n: 2 }]),
      { ref: 'Loop', algorithmName: 'FOREACH', inputs: ['Rows'], itemRef: 'row', subWorkflow: { outputRef: 'Echo', blocks: [
        { ref: 'Label', algorithmName: 'GET_PROPERTY', inputs: ['row'], parameters: { key: 'label' } },
        { ref: 'N', algorithmName: 'GET_PROPERTY', inputs: ['row'], parameters: { key: 'n' } },
        { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameters: { label: '?' }, parameterInputs: { label: 'Label', mode: 'Mode', count: 'N' } },
      ] } },
      value('Mode', 'Ticket'),
    ]));
    const ctx = await run(dag, 'stop');
    assert.deepEqual(H.outputOf(dag, ctx, 'Loop'), [
      { label: 'A', mode: 'Ticket', count: 1 },
      { label: 'B', mode: 'Ticket', count: 2 },
    ]);
  });

  it('a value that is not of the type, or not a choice, fails the block with the parameter named', async () => {
    const { dag } = await build(config('bad values', [
      value('Word', 'abc'), value('Other', 'Incident'),
      { ref: 'Count', algorithmName: 'ECHO_PARAMS', parameters: { label: 'x' }, parameterInputs: { count: 'Word' } },
      { ref: 'Mode', algorithmName: 'ECHO_PARAMS', parameters: { label: 'x' }, parameterInputs: { mode: 'Other' } },
    ]));
    const ctx = await run(dag);
    assert.deepEqual(ctx.failures.map((f) => [f.blockName, f.error]), [
      ['Count', 'Block "Count" (ECHO_PARAMS): parameter "count" given by a block: expected a number, got "abc"'],
      ['Mode', 'Block "Mode" (ECHO_PARAMS): parameter "mode" given by a block must be one of "Ticket", "Alarm", got "Incident"'],
    ]);
  });

  it('a block whose parameter source failed is skipped', async () => {
    const { dag } = await build(config('source failed', [
      { ref: 'Broken', algorithmName: 'FAILS' },
      { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameters: { label: 'x' }, parameterInputs: { label: 'Broken' } },
    ]));
    const ctx = await run(dag);
    const echo = ctx.failures.find((f) => f.blockName === 'Echo');
    assert.equal(echo.reason, 'skipped');
    assert.equal(echo.blockedBy, H.blockByName(dag, 'Broken').id);
  });

  it('round-trips through getAnalyticDetails', async () => {
    const cfg = config('round trip', [
      value('Label', 'L'),
      { ref: 'Loop', algorithmName: 'FOREACH', inputs: ['List'], itemRef: 'n', subWorkflow: { outputRef: 'Echo', blocks: [
        { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameterInputs: { label: 'Label', count: 'n' } },
      ] } },
      value('List', [1, 2]),
    ]);
    const { node } = await build(cfg);
    const details = await H.manager.getAnalyticDetails(node);
    const loop = details.executionWorkflow.blocks.find((b) => b.ref === 'Loop');
    assert.deepEqual(loop.subWorkflow.blocks[0].parameterInputs, { label: 'Label', count: 'n' });
    assert.deepEqual(loop.inputs, ['List'], 'the ordering dependency on "Label" is not emitted as an input');

    const resaved = { ...H.clone(details), analysisName: 'round trip (re-saved)', anchorNodeId: anchor.id };
    delete resaved.analysisId;
    const { dag } = await build(resaved);
    const ctx = await run(dag, 'stop');
    assert.deepEqual(H.outputOf(dag, ctx, 'Loop'), [{ label: 'L', count: 1 }, { label: 'L', count: 2 }]);
  });

  it('saving refuses an unknown parameter, an unknown ref and a static-only parameter', () => {
    const errors = factory.validateConfig(config('refused', [
      value('Label', 'x'),
      { ref: 'Echo', algorithmName: 'ECHO_PARAMS', parameterInputs: { lable: 'Label', count: 'Nope', label: 'Echo' } },
      { ref: 'Static', algorithmName: 'STATIC_ONLY', parameterInputs: { key: 'Label' } },
    ]));
    assert.deepEqual(errors, [
      'executionWorkflow.Echo: parameterInputs names an unknown parameter "lable" of ECHO_PARAMS — did you mean "label"? (its parameters: label, count, flag, mode)',
      'executionWorkflow.Echo: parameterInputs.count "Nope" does not resolve to a known block ref, itemRef, or "$node"',
      'executionWorkflow.Echo: parameterInputs.label references the block itself',
      'executionWorkflow.Static: missing required parameter "key" of STATIC_ONLY',
      'executionWorkflow.Static: parameter "key" of STATIC_ONLY must stay static — it cannot be given by a block',
    ]);
  });
});

describe('coerceParameterValue', () => {
  const p = (type, extra = {}) => ({ name: 'p', type, description: '', ...extra });
  it('converts to text: numbers, lists of values, objects', () => {
    assert.equal(coerceParameterValue(3, p('string'), 'p'), '3');
    assert.equal(coerceParameterValue(['a@x.fr', 'b@x.fr'], p('string'), 'p'), 'a@x.fr, b@x.fr');
    assert.equal(coerceParameterValue({ a: 1 }, p('string'), 'p'), '{"a":1}');
    assert.equal(coerceParameterValue(new Date('2026-03-01T00:00:00Z'), p('string'), 'p'), '2026-03-01');
  });
  it('unwraps a value model (an attribute or endpoint value)', () => {
    assert.equal(coerceParameterValue({ get: () => '12.5' }, p('number'), 'p'), 12.5);
  });
  it('refuses a node', () => {
    assert.throws(() => coerceParameterValue({ getId: () => 'x' }, p('string'), 'p'), /got a node/);
  });
  it('booleans: true / false in any case, 1 / 0', () => {
    assert.equal(coerceParameterValue('False', p('boolean'), 'p'), false);
    assert.equal(coerceParameterValue(1, p('boolean'), 'p'), true);
    assert.throws(() => coerceParameterValue('yes', p('boolean'), 'p'), /expected true or false/);
  });
});
