'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

/**
 * A traced execution (ExecutionMetadata.trace) keeps, for every FOREACH / FILTER / IF, what the
 * blocks inside gave at each run; and a failure inside one says where — which element, which
 * branch — traced or not.
 */

const DATA = {
  rooms: ['R1', 'R2', 'R3'],
  groups: [[1, 9], [3, 7, 12]],
  ten: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  nums: [1, 5, 8],
};
const overrides = {
  GET_NODE_CHILDREN: H.fakeAlgorithm('GET_NODE_CHILDREN', async (_input, params) => H.clone(DATA[params.regex])),
  SHOUT: H.fakeAlgorithm('SHOUT', async (input) => `${input}!`),
  FAILS_ON: H.fakeAlgorithm('FAILS_ON', async (input) => {
    if ([7, 'R2', 6, 8].includes(input)) throw new Error(`no data for ${input}`);
    return input;
  }),
  ROOM_NODES: H.fakeAlgorithm('ROOM_NODES', async () => ['Salle A', 'Salle B'].map((name) => H.createAnchor(name).node)),
  NAME_OF: H.fakeAlgorithm('NAME_OF', async (node) => node.getName().get()),
  SAME: H.fakeAlgorithm('SAME', async (input) => input),
  YES: H.fakeAlgorithm('YES', async () => true),
  NO: H.fakeAlgorithm('NO', async () => false),
  ON: H.fakeAlgorithm('ON', async () => 'on'),
};
const registry = H.makeRegistry(overrides);
const factory = H.makeFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const graph = new H.SpinalGraph('trace');
const anchor = H.createAnchor('Building');
const source = (ref, regex) => ({ ref, algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex } });

let count = 0;
async function execute(blocks, metadata) {
  const config = { contextName: 'Ctx trace', analysisName: `trace ${++count}`, anchorNodeId: anchor.id, executionWorkflow: { blocks } };
  assert.deepEqual(factory.validateConfig(config), []);
  const node = await factory.createFromJSON(config, graph);
  const result = await executions.executeAnalysis(node, metadata);
  assert.equal(result.results.length, 1);
  return result.results[0];
}

const loopOverRooms = [
  source('Rooms', 'rooms'),
  { ref: 'Loop', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Loud', blocks: [
    { ref: 'Checked', algorithmName: 'FAILS_ON', inputs: ['room'] },
    { ref: 'Loud', algorithmName: 'SHOUT', inputs: ['Checked'] },
  ] } },
];

describe('traced execution: the blocks inside FOREACH / FILTER / IF', () => {
  it('untraced: no subWorkflows, but a failure inside a FOREACH says which element', async () => {
    const result = await execute(loopOverRooms);
    assert.equal(result.subWorkflows, undefined);
    assert.deepEqual(Object.keys(result.executionOutputs).sort(), ['Loop', 'Rooms']);
    const failures = result.blockFailures.map(({ blockName, reason, within }) => ({ blockName, reason, within }));
    assert.equal(failures.length, 2);
    assert.deepEqual(failures.map((f) => [f.blockName, f.reason]), [['Checked', 'error'], ['Loud', 'skipped']]);
    for (const failure of failures) {
      assert.equal(failure.within.length, 1);
      assert.equal(failure.within[0].blockName, 'Loop');
      assert.equal(failure.within[0].index, 1);
      assert.equal(failure.within[0].item, 'R2');
    }
    assert.equal(H.mod.describeFailurePlace(result.blockFailures[0]), ' (in Loop #2 « R2 »)');
  });

  it('traced: one run per element, with the element and what each block inside gave', async () => {
    const result = await execute(loopOverRooms, { trace: true });
    assert.equal(result.subWorkflows.length, 1);
    const [loop] = result.subWorkflows;
    assert.deepEqual(
      { blockName: loop.blockName, algorithmName: loop.algorithmName, workflow: loop.workflow, blocks: loop.blocks, total: loop.total, omitted: loop.omitted },
      { blockName: 'Loop', algorithmName: 'FOREACH', workflow: 'execution', blocks: ['Checked', 'Loud'], total: 3, omitted: undefined }
    );
    assert.deepEqual(loop.runs, [
      { index: 0, item: 'R1', outputs: { Checked: 'R1', Loud: 'R1!' } },
      { index: 1, item: 'R2', outputs: {} },
      { index: 2, item: 'R3', outputs: { Checked: 'R3', Loud: 'R3!' } },
    ]);
    // The top-level outputs are as before: the blocks inside are not there.
    assert.deepEqual(result.executionOutputs.Loop, ['R1!', undefined, 'R3!']);
  });

  it('nested loops: each run holds the runs of the loop inside; a failure has both places', async () => {
    const result = await execute([
      source('Groups', 'groups'),
      { ref: 'Outer', algorithmName: 'FOREACH', inputs: ['Groups'], itemRef: 'group', subWorkflow: { outputRef: 'Inner', blocks: [
        { ref: 'Inner', algorithmName: 'FOREACH', inputs: ['group'], itemRef: 'n', subWorkflow: { outputRef: 'Value', blocks: [
          { ref: 'Value', algorithmName: 'FAILS_ON', inputs: ['n'] },
        ] } },
      ] } },
    ], { trace: true });
    const [outer] = result.subWorkflows;
    assert.equal(outer.runs.length, 2);
    assert.deepEqual(outer.runs[1].outputs, { Inner: [3, undefined, 12] });
    const inner = outer.runs[1].subWorkflows;
    assert.equal(inner.length, 1);
    assert.deepEqual(inner[0].runs.map((run) => [run.index, run.item, run.outputs]), [[0, 3, { Value: 3 }], [1, 7, {}], [2, 12, { Value: 12 }]]);
    assert.deepEqual(outer.runs[0].subWorkflows[0].runs.map((run) => run.outputs.Value), [1, 9]);

    const [failure] = result.blockFailures;
    assert.deepEqual(failure.within.map(({ blockName, index, item }) => ({ blockName, index, item })), [
      { blockName: 'Outer', index: 1, item: 'array(length=3)' },
      { blockName: 'Inner', index: 1, item: '7' },
    ]);
  });

  it('FILTER: each run says whether its element was kept', async () => {
    const result = await execute([
      source('Nums', 'nums'),
      { ref: 'Big', algorithmName: 'FILTER', inputs: ['Nums'], itemRef: 'n', subWorkflow: { outputRef: 'Test', blocks: [
        { ref: 'Test', algorithmName: 'GREATER_THAN', inputs: ['n'], parameters: { threshold: 4 } },
      ] } },
    ], { trace: true });
    assert.deepEqual(result.subWorkflows[0].runs.map((run) => [run.item, run.kept, run.outputs.Test]), [[1, false, false], [5, true, true], [8, true, true]]);
  });

  it('IF: the branch that ran, what its blocks gave, and the blocks of each branch', async () => {
    const config = (flag) => [
      { ref: 'Flag', algorithmName: flag ? 'YES' : 'NO' },
      { ref: 'Gate', algorithmName: 'IF', inputs: ['Flag'], thenWorkflow: { outputRef: 'Yes', blocks: [
        { ref: 'Yes', algorithmName: 'ON' },
      ] } },
    ];
    const taken = (await execute(config(true), { trace: true })).subWorkflows[0];
    assert.deepEqual(
      { blocks: taken.blocks, branches: taken.branches, total: taken.total, runs: taken.runs },
      { blocks: ['Yes'], branches: { then: ['Yes'], else: [] }, total: 1, runs: [{ index: 0, branch: 'then', outputs: { Yes: 'on' } }] }
    );
    // No "else": the run is still there, so a report can say which branch the condition took.
    const notTaken = (await execute(config(false), { trace: true })).subWorkflows[0];
    assert.deepEqual(notTaken.runs, [{ index: 0, branch: 'else', outputs: {} }]);
  });

  it('keeps the first maxRuns runs and as many again among those that failed', async () => {
    const result = await execute([
      source('Ten', 'ten'),
      { ref: 'Loop', algorithmName: 'FOREACH', inputs: ['Ten'], itemRef: 'n', concurrency: { mode: 'FULL' }, subWorkflow: { outputRef: 'Value', blocks: [
        { ref: 'Value', algorithmName: 'FAILS_ON', inputs: ['n'] },
      ] } },
    ], { trace: { maxRuns: 3 } });
    const [loop] = result.subWorkflows;
    assert.deepEqual(loop.runs.map((run) => run.index), [0, 1, 2, 6, 7, 8], 'in order, though run all at once');
    assert.equal(loop.total, 10);
    assert.equal(loop.omitted, 4);
    assert.equal(result.blockFailures.length, 3, 'every failure is reported, kept run or not');
  });

  it('serializes: nodes as elements and outputs become plain descriptors, JSON-safe', async () => {
    const result = await execute([
      { ref: 'Rooms', algorithmName: 'ROOM_NODES', inputs: ['$node'] },
      { ref: 'Names', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Name', blocks: [
        { ref: 'Same', algorithmName: 'SAME', inputs: ['room'] },
        { ref: 'Name', algorithmName: 'NAME_OF', inputs: ['room'] },
      ] } },
    ], { trace: true });
    const serialized = H.mod.serializeExecutionResult({ analysisName: 'x', referenceTime: 0, totalWorkNodes: 1, results: [result] });
    const run = JSON.parse(JSON.stringify(serialized)).results[0].subWorkflows[0].runs[0];
    assert.equal(run.item.name, 'Salle A');
    assert.equal(run.item.type, 'geographicRoom');
    assert.equal(run.outputs.Same.name, 'Salle A');
    assert.equal(run.outputs.Name, 'Salle A');
  });

  it('the input workflow\'s loops (an analysis saved before 3.11.0) are traced too, marked as such', async () => {
    const config = {
      contextName: 'Ctx trace', analysisName: `trace ${++count}`, anchorNodeId: anchor.id,
      inputWorkflow: { blocks: [
        source('Nums', 'nums'),
        { ref: 'Twice', algorithmName: 'FOREACH', inputs: ['Nums'], itemRef: 'n', subWorkflow: { outputRef: 'Dbl', blocks: [
          { ref: 'Dbl', algorithmName: 'MULTIPLY_PARAM', inputs: ['n'], parameters: { value: 2 } },
        ] } },
        { ref: 'Keep', algorithmName: 'SAME', inputs: ['Twice'], registerAs: 'I0' },
      ] },
      executionWorkflow: { blocks: [{ ref: 'Read', algorithmName: 'FETCH_INPUT_REGISTER', parameters: { registerName: 'I0' } }] },
    };
    // Refused by a save since 3.11.0: saved as an older module did; it still runs, traced.
    const node = await H.makeLegacyFactory(registry).createFromJSON(config, graph);
    const [result] = (await executions.executeAnalysis(node, { trace: true })).results;
    assert.deepEqual(result.subWorkflows.map((trace) => [trace.blockName, trace.workflow]), [['Twice', 'input']]);
    assert.deepEqual(result.executionOutputs.Read, [2, 10, 16]);
  });
});
