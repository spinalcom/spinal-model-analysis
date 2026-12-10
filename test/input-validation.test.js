'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

/**
 * Saving an analytic checks the inputs wired to each block: every required input wired, no more
 * than the block takes (unless its last input takes several), and each fed by an output of a type
 * it takes — the rule the builder applies when a link is drawn. Unknown and "any" types pass.
 */

const config = (blocks) => ({ contextName: 'Ctx inputs', analysisName: 'inputs', executionWorkflow: { blocks } });
const errorsOf = (blocks, factory = H.factory) => factory.validateConfig(config(blocks));
const rooms = { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] };

describe('save-time checks of the inputs', () => {
  it('a required input left unwired is named, with its position and types', () => {
    assert.deepEqual(errorsOf([
      { ref: 'Value', algorithmName: 'ENDPOINT_NODE_CURRENT_VALUE' },
      { ref: 'Link', algorithmName: 'LINK_NODES', inputs: ['$node'], parameters: { relationName: 'r' } },
    ]), [
      'executionWorkflow.Value: ENDPOINT_NODE_CURRENT_VALUE\'s input 1 "endpoint" (SpinalNode) is not wired',
      'executionWorkflow.Link: LINK_NODES\'s input 2 "child" (SpinalNode | SpinalNode[]) is not wired',
    ]);
  });

  it('an optional input may stay unwired', () => {
    assert.deepEqual(errorsOf([
      { ref: 'Ticket', algorithmName: 'CREATE_TICKET', inputs: ['$node'], parameters: { contextName: 'c', processName: 'p', name: 'n' } },
      { ref: 'Text', algorithmName: 'FORMAT_STRING', parameters: { template: 'x' } },
    ]), []);
  });

  it('one input too many is refused, unless the last input takes several', () => {
    assert.deepEqual(errorsOf([
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node', '$node'] },
      { ref: 'Now', algorithmName: 'GET_CURRENT_DATE', inputs: ['$node'] },
    ]), [
      'executionWorkflow.Name: GET_NODE_INFO takes 1 input(s) (node), 2 wired',
      'executionWorkflow.Now: GET_CURRENT_DATE takes no input, 1 wired',
    ]);
    assert.deepEqual(errorsOf([
      { ref: 'A', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] },
      { ref: 'Sum', algorithmName: 'SUM_NUMBERS', inputs: ['A', 'A', 'A', 'A', 'A'] },
    ]), []);
  });

  it('an output of a type the input does not take: the block, the position and both types are named', () => {
    assert.deepEqual(errorsOf([
      rooms,
      { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['Rooms'], parameters: { regexFilter: 'Temp' } },
      { ref: 'Count', algorithmName: 'GET_NODE_SERVER_ID', inputs: ['$node'] },
      { ref: 'Text', algorithmName: 'PARSE_NUMBER', inputs: ['Count'] },
      { ref: 'Gate', algorithmName: 'IF', inputs: ['Count'], thenWorkflow: { outputRef: 'Log', blocks: [
        { ref: 'Log', algorithmName: 'LOG', inputs: ['Count'] },
      ] } },
    ]), [
      'executionWorkflow.Sensor: GET_NODE_CHILD\'s input 1 "node" takes SpinalNode, but "Rooms" gives SpinalNode[]',
      'executionWorkflow.Text: PARSE_NUMBER\'s input 1 "value" takes string, but "Count" gives number',
      'executionWorkflow.Gate: IF\'s input 1 "predicate" takes boolean, but "Count" gives number',
    ]);
  });

  it('a variadic input checks every value it is given', () => {
    assert.deepEqual(errorsOf([
      { ref: 'Has', algorithmName: 'EXISTS', inputs: ['$node'] },
      { ref: 'Id', algorithmName: 'GET_NODE_SERVER_ID', inputs: ['$node'] },
      { ref: 'All', algorithmName: 'AND', inputs: ['Has', 'Has', 'Id'] },
    ]), ['executionWorkflow.All: AND\'s input 3 "values" takes boolean, but "Id" gives number']);
  });

  it('accepts what the builder accepts: the work node, iteration elements, "any", lists into "any[]", containers', () => {
    assert.deepEqual(errorsOf([
      rooms,
      { ref: 'Temperatures', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Temperature', blocks: [
        { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['room'], parameters: { regexFilter: 'Temp' } },
        { ref: 'Temperature', algorithmName: 'ENDPOINT_NODE_CURRENT_VALUE', inputs: ['Sensor'] },
      ] } },
      { ref: 'Average', algorithmName: 'AVERAGE_NUMBERS', inputs: ['Temperatures'] },
      { ref: 'Too hot', algorithmName: 'GREATER_THAN', inputs: ['Average'], parameters: { threshold: 26 } },
      { ref: 'Alert', algorithmName: 'IF', inputs: ['Too hot'], thenWorkflow: { outputRef: 'Name', blocks: [
        { ref: 'Name', algorithmName: 'CREATE_NODE', inputs: ['$node', 'Average'], parameters: { type: 't', relationName: 'r' } },
      ] } },
    ]), []);
  });

  it('a block inside a container reads an outer block\'s type — or a local one of the same name', () => {
    const outerCount = { ref: 'Value', algorithmName: 'GET_NODE_SERVER_ID', inputs: ['$node'] };
    assert.deepEqual(errorsOf([
      rooms, outerCount,
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Bad', blocks: [
        { ref: 'Bad', algorithmName: 'NOT', inputs: ['Value'] },
      ] } },
    ]), ['executionWorkflow.Each.subWorkflow.Bad: NOT\'s input 1 "value" takes boolean, but "Value" gives number']);
    assert.deepEqual(errorsOf([
      rooms, outerCount,
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Good', blocks: [
        { ref: 'Value', algorithmName: 'EXISTS', inputs: ['room'] },
        { ref: 'Good', algorithmName: 'NOT', inputs: ['Value'] },
      ] } },
    ]), []);
  });

  it('a node cannot give a parameter\'s value (the run would refuse it)', () => {
    assert.deepEqual(errorsOf([
      rooms,
      { ref: 'Text', algorithmName: 'FORMAT_STRING', parameters: { template: '' }, parameterInputs: { template: 'Rooms' } },
      { ref: 'Ticket', algorithmName: 'CREATE_TICKET', inputs: ['$node'], parameters: { contextName: 'c' }, parameterInputs: { processName: '$node' } },
    ]), [
      'executionWorkflow.Text: parameterInputs.template "Rooms" gives SpinalNode[] — a node or a list of nodes cannot be the value of a parameter: read the field you need from it first (e.g. GET_NODE_INFO)',
      'executionWorkflow.Ticket: parameterInputs.processName "$node" gives SpinalNode — a node or a list of nodes cannot be the value of a parameter: read the field you need from it first (e.g. GET_NODE_INFO)',
    ]);
  });

  it('a type the catalog does not know is accepted', () => {
    const registry = H.makeRegistry({
      MAKE_WIDGET: H.fakeAlgorithm('MAKE_WIDGET', async () => ({}), { outputType: 'Widget' }),
      EAT_GADGET: H.fakeAlgorithm('EAT_GADGET', async () => 1, {
        inputs: [{ name: 'gadget', types: ['Gadget'], description: '', required: true }],
        outputType: 'number',
      }),
    });
    assert.deepEqual(errorsOf([
      { ref: 'Widget', algorithmName: 'MAKE_WIDGET' },
      { ref: 'Too big', algorithmName: 'GREATER_THAN', inputs: ['Widget'], parameters: { threshold: 1 } },
      { ref: 'Eat', algorithmName: 'EAT_GADGET', inputs: ['$node'] },
    ], H.makeFactory(registry)), []);
  });

  it('a create refuses such a config before writing anything', async () => {
    const graph = new H.SpinalGraph('input-validation');
    await assert.rejects(
      () => H.factory.createFromJSON(config([rooms, { ref: 'Sensor', algorithmName: 'GET_NODE_CHILD', inputs: ['Rooms'], parameters: { regexFilter: 'T' } }]), graph),
      /GET_NODE_CHILD's input 1 "node" takes SpinalNode, but "Rooms" gives SpinalNode\[\]/
    );
    assert.deepEqual(await H.manager.getContexts(graph), []);
  });
});
