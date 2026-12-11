'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');

/**
 * Registers set by containers: `registerAs` on a FOREACH / FILTER / IF stores its output, like on
 * any other block; a register set inside an IF branch is still there after the IF; one set inside
 * a FOREACH iteration stays in that iteration.
 *
 * A save refuses registers since 3.11.0: these analyses are saved as an older module did, to check
 * that they keep running until they are migrated.
 */

const registry = H.makeRegistry({
  GET_NODE_CHILDREN: H.fakeAlgorithm('GET_NODE_CHILDREN', async () => [1, 5, 8]),
});
const factory = H.makeLegacyFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const graph = new H.SpinalGraph('registers');
const anchor = H.createAnchor('Room');
const source = { ref: 'Nums', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'x' } };
const read = (register) => ({ ref: `Read ${register}`, algorithmName: 'FETCH_INPUT_REGISTER', parameters: { registerName: register } });

let count = 0;
async function run(inputBlocks, executionBlocks) {
  const config = {
    contextName: 'Ctx registers', analysisName: `registers ${++count}`, anchorNodeId: anchor.id,
    inputWorkflow: { blocks: inputBlocks },
    executionWorkflow: { blocks: executionBlocks },
  };
  assert.notDeepEqual(H.makeFactory(registry).validateConfig(config), [], 'refused by a save since 3.11.0');
  const node = await factory.createFromJSON(config, graph);
  const [result] = (await executions.executeAnalysis(node)).results;
  return result;
}

describe('registers set by FOREACH / FILTER / IF', () => {
  it('registerAs on a FOREACH stores its output', async () => {
    const result = await run([
      source,
      { ref: 'Twice', algorithmName: 'FOREACH', inputs: ['Nums'], itemRef: 'n', registerAs: 'I0', subWorkflow: { outputRef: 'Dbl', blocks: [
        { ref: 'Dbl', algorithmName: 'MULTIPLY_PARAM', inputs: ['n'], parameters: { value: 2 } },
      ] } },
    ], [read('I0')]);
    assert.equal(result.blockFailures, undefined, JSON.stringify(result.blockFailures));
    assert.deepEqual(result.inputRegisters.I0, [2, 10, 16]);
    assert.deepEqual(result.executionOutputs['Read I0'], [2, 10, 16]);
  });

  it('registerAs on a FILTER stores the elements kept', async () => {
    const result = await run([
      source,
      { ref: 'Big', algorithmName: 'FILTER', inputs: ['Nums'], itemRef: 'n', registerAs: 'I0', subWorkflow: { outputRef: 'Test', blocks: [
        { ref: 'Test', algorithmName: 'GREATER_THAN', inputs: ['n'], parameters: { threshold: 4 } },
      ] } },
    ], [read('I0')]);
    assert.deepEqual(result.executionOutputs['Read I0'], [5, 8]);
  });

  it('registerAs on an IF stores the output of the branch that ran', async () => {
    const result = await run([
      { ref: 'Type', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'type' } },
      { ref: 'Is room', algorithmName: 'EQUALS_PARAM', inputs: ['Type'], parameters: { expected: 'geographicRoom' } },
      { ref: 'Pick', algorithmName: 'IF', inputs: ['Is room'], registerAs: 'I0',
        thenWorkflow: { outputRef: 'Name', blocks: [{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'name' } }] } },
    ], [read('I0')]);
    assert.equal(result.executionOutputs['Read I0'], 'Room');
  });

  it('a register set inside an IF branch is still there after the IF', async () => {
    const result = await run([
      { ref: 'Type', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'type' } },
      { ref: 'Is room', algorithmName: 'EQUALS_PARAM', inputs: ['Type'], parameters: { expected: 'geographicRoom' } },
      { ref: 'Pick', algorithmName: 'IF', inputs: ['Is room'], thenWorkflow: { outputRef: 'Keep', blocks: [
        { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'name' } },
        { ref: 'Keep', algorithmName: 'SET_INPUT_REGISTER', inputs: ['Name'], registerAs: 'NAME' },
      ] } },
    ], [read('NAME')]);
    assert.equal(result.blockFailures, undefined, JSON.stringify(result.blockFailures));
    assert.equal(result.executionOutputs['Read NAME'], 'Room');
  });

  it('a COV trigger binds on a register set inside an IF branch', async () => {
    const roomId = SpinalGraphService.createNode({ name: 'Room COV', type: 'geographicRoom' }, undefined);
    const room = SpinalGraphService.getRealNode(roomId);
    await attributeService.createOrUpdateAttrsAndCategories(room, 'default', { step: 'Ouvert' });
    const analysis = await H.makeLegacyFactory().createFromJSON({
      contextName: 'Ctx registers', analysisName: `registers ${++count}`, anchorNodeId: roomId,
      triggers: [{ type: 'COV', id: 'step', inputRegister: 'STEP' }],
      inputWorkflow: { blocks: [
        { ref: 'Type', algorithmName: 'GET_NODE_INFO', inputs: ['$node'], parameters: { property: 'type' } },
        { ref: 'Is room', algorithmName: 'EQUALS_PARAM', inputs: ['Type'], parameters: { expected: 'geographicRoom' } },
        { ref: 'Pick', algorithmName: 'IF', inputs: ['Is room'], thenWorkflow: { outputRef: 'Keep', blocks: [
          { ref: 'Step', algorithmName: 'GET_ATTRIBUTE_MODEL', inputs: ['$node'], parameters: { categoryName: 'default', label: 'step' } },
          { ref: 'Keep', algorithmName: 'SET_INPUT_REGISTER', inputs: ['Step'], registerAs: 'STEP' },
        ] } },
      ] },
    }, graph);
    const { bindings, skipped } = await H.mod.spinalAnalysisTriggerService.resolveCOVBindings(analysis);
    assert.deepEqual(skipped.map((skip) => skip.reason), []);
    assert.equal(bindings.length, 1);
    assert.equal(bindings[0].model.value.get(), 'Ouvert');
  });

  it('a register set inside a FOREACH iteration stays in that iteration', async () => {
    const result = await run([
      source,
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Nums'], itemRef: 'n', subWorkflow: { outputRef: 'Keep', blocks: [
        { ref: 'Keep', algorithmName: 'SET_INPUT_REGISTER', inputs: ['n'], registerAs: 'N' },
      ] } },
    ], [read('N')]);
    assert.equal(result.inputRegisters.N, undefined);
    assert.match(result.blockFailures?.[0]?.error ?? '', /Input register "N" not found/);
  });
});
