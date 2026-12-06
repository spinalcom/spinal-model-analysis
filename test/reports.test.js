'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { ANALYSIS_NODE_TO_REPORTS_RELATION } = require('../dist/constants/analysisReports');

/**
 * Execution reports kept per analysis (AnalysisReportService): the last `keep` runs and the last
 * `keepFailed` runs not in success, in a fixed set of slots, read without loading the reports.
 */

let failNext = false;
const registry = H.makeRegistry({
  GET_NODE_CHILDREN: H.fakeAlgorithm('GET_NODE_CHILDREN', async (_input, params) => {
    if (params.regex === 'many') return Array.from({ length: 500 }, (_, index) => index);
    return [1, 5, 8];
  }),
  MAYBE_FAILS: H.fakeAlgorithm('MAYBE_FAILS', async (input) => {
    if (failNext) throw new Error('sensor offline');
    return input;
  }),
  FAILS_ON_5: H.fakeAlgorithm('FAILS_ON_5', async (input) => {
    if (input === 5) throw new Error('no data for 5');
    return input * 10;
  }),
  BIG_TEXT: H.fakeAlgorithm('BIG_TEXT', async () => 'x'.repeat(5000)),
  // 50 texts of 1000 characters: 50 kB per work node, far too much for 50 work nodes.
  WIDE: H.fakeAlgorithm('WIDE', async () => Array.from({ length: 50 }, () => 'y'.repeat(1000))),
});
const factory = H.makeFactory(registry);
const executions = new H.AnalysisExecutionService(H.manager, registry);
const reports = H.mod.spinalAnalysisReportService;
const graph = new H.SpinalGraph('reports');
const anchor = H.createAnchor('Room');
const organ = { kind: 'organ', name: 'organ-test' };

let count = 0;
const config = (blocks, extra = {}) => ({
  contextName: 'Ctx reports', analysisName: `reports ${++count}`, anchorNodeId: anchor.id,
  executionWorkflow: { blocks }, ...extra,
});
async function create(blocks, extra) {
  const cfg = config(blocks, extra);
  assert.deepEqual(factory.validateConfig(cfg), []);
  return factory.createFromJSON(cfg, graph);
}
const simple = [
  { ref: 'Nums', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'x' } },
  { ref: 'Check', algorithmName: 'MAYBE_FAILS', inputs: ['Nums'] },
];
const run = (node, extra = {}) => executions.executeAnalysis(node, { report: organ, trigger: { id: 'hourly', type: 'CRON' }, ...extra });
async function slotsOf(node) {
  const [reportsNode] = await node.getChildren(ANALYSIS_NODE_TO_REPORTS_RELATION);
  const element = await reportsNode.getElement(true);
  return element.slots;
}

describe('execution reports', () => {
  it('settings: 5 and 5 by default, validated, stored, exported, patched field by field', async () => {
    const node = await create(simple);
    assert.deepEqual(await H.manager.getReportSettings(node), { keep: 5, keepFailed: 5, detailed: false });
    assert.deepEqual((await H.manager.getAnalyticDetails(node)).reports, { keep: 5, keepFailed: 5, detailed: false });

    assert.deepEqual(factory.validateConfig(config(simple, { reports: { keep: 51, keepFailed: -1, detailed: 'yes', every: 2 } })), [
      'reports.keep: must be a whole number from 0 to 50',
      'reports.keepFailed: must be a whole number from 0 to 50',
      'reports.detailed: must be true or false',
      'reports: unknown field(s) "every"',
    ]);

    const custom = await create(simple, { reports: { keep: 3, detailed: true } });
    assert.deepEqual(await H.manager.getReportSettings(custom), { keep: 3, keepFailed: 5, detailed: true });
    await factory.patchAnalysis(custom, { reports: { keepFailed: 1 } });
    assert.deepEqual(await H.manager.getReportSettings(custom), { keep: 3, keepFailed: 1, detailed: true });
  });

  it('patchAnalysis applies errorPolicy (it was validated, then dropped)', async () => {
    const node = await create(simple);
    await factory.patchAnalysis(node, { errorPolicy: 'stop' });
    assert.equal(await H.manager.getErrorPolicy(node), 'stop');
  });

  it('no report unless the caller asks for one', async () => {
    const node = await create(simple);
    await executions.executeAnalysis(node);
    assert.deepEqual((await reports.listReports(node)).reports, []);
    assert.equal(node.getRelationNames().includes(ANALYSIS_NODE_TO_REPORTS_RELATION), false);
  });

  it('keeps a run: its summary in the list, the whole report on demand', async () => {
    failNext = false;
    const node = await create(simple);
    const result = await run(node);
    const listing = await reports.listReports(node);
    assert.equal(listing.reports.length, 1);
    const [summary] = listing.reports;
    assert.equal(summary.status, 'success');
    assert.deepEqual(summary.source, organ);
    assert.deepEqual(summary.trigger, { id: 'hourly', type: 'CRON' });
    assert.deepEqual(summary.counts, { workNodes: 1, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 });
    assert.equal(summary.revision, H.manager.getLastUpdate(node));
    assert.equal(summary.outdated, false);
    assert.equal(summary.moduleVersion, H.mod.VERSION);
    assert.equal(summary.result, undefined, 'a summary carries no result');
    assert.ok(summary.finishedAt >= summary.startedAt && summary.durationMs >= 0);

    const report = await reports.getReport(node, summary.id);
    assert.deepEqual(report.result.results[0].executionOutputs, H.mod.serializeExecutionResult(result).results[0].executionOutputs);
    assert.equal(await reports.getReport(node, 'nope'), undefined);
  });

  it('rotates: the last `keep` runs and the last `keepFailed` failed ones, in a fixed set of slots', async () => {
    const node = await create(simple, { reports: { keep: 2, keepFailed: 1 } });
    const outcomes = [false, true, false, false, false, true, false, false, false, false];
    const ids = [];
    for (const fails of outcomes) {
      failNext = fails;
      await run(node);
      ids.push((await reports.getLatestSummary(node)).id);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    failNext = false;
    const listing = await reports.listReports(node);
    // The two newest, and the newest failed one (run 6).
    assert.deepEqual(listing.reports.map((r) => r.id), [ids[9], ids[8], ids[5]]);
    assert.deepEqual(listing.reports.map((r) => r.status), ['success', 'success', 'partial']);
    assert.ok((await slotsOf(node)).length <= 3, 'never more slots than keep + keepFailed');
  });

  it('a run that fails as a whole is kept in error, and its error is thrown again', async () => {
    const lonely = await factory.createFromJSON({ contextName: 'Ctx reports', analysisName: `reports ${++count}`, executionWorkflow: { blocks: simple } }, graph);
    await assert.rejects(() => run(lonely), /anchor has no linked target node/);
    const [summary] = (await reports.listReports(lonely)).reports;
    assert.equal(summary.status, 'error');
    assert.match(summary.error, /anchor has no linked target node/);
    assert.deepEqual(summary.counts, { workNodes: 0, failedWorkNodes: 0, blockErrors: 0, skippedBlocks: 0 });
    assert.equal((await reports.getReport(lonely, summary.id)).result, undefined);
  });

  it('reports survive an update of the analysis, marked as from an older version', async () => {
    failNext = false;
    const node = await create(simple);
    await run(node);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await factory.updateFromJSON(node, { ...config(simple), analysisName: node.getName().get() });
    const listing = await reports.listReports(node);
    assert.equal(listing.reports.length, 1);
    assert.equal(listing.reports[0].outdated, true);
    await run(node);
    assert.deepEqual((await reports.listReports(node)).reports.map((r) => r.outdated), [false, true]);
  });

  it('a COV run on one work node names it', async () => {
    failNext = false;
    const node = await create(simple);
    await executions.executeAnalysisForWorkNode(node, anchor.node, { report: organ, trigger: { id: 'cov', type: 'COV' } });
    const [summary] = (await reports.listReports(node)).reports;
    assert.equal(summary.workNode, 'Room');
    assert.deepEqual(summary.trigger, { id: 'cov', type: 'COV' });
  });

  it('keep 0 and keepFailed 0: nothing is kept', async () => {
    const node = await create(simple, { reports: { keep: 0, keepFailed: 0 } });
    await run(node);
    assert.deepEqual((await reports.listReports(node)).reports, []);
  });

  it('values are made small: long arrays keep their length, long texts are cut', async () => {
    const node = await create([
      { ref: 'Many', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'many' } },
      { ref: 'Text', algorithmName: 'BIG_TEXT' },
    ]);
    await run(node);
    const [summary] = (await reports.listReports(node)).reports;
    assert.deepEqual(summary.trimmed, ['values']);
    const outputs = (await reports.getReport(node, summary.id)).result.results[0].executionOutputs;
    assert.equal(outputs.Many._truncatedArray.length, 500);
    assert.deepEqual(outputs.Many._truncatedArray.items, Array.from({ length: 50 }, (_, index) => index));
    assert.equal(outputs.Text.length, 1001);
  });

  it('detailed: the organ\'s runs keep what ran inside the loops; otherwise not', async () => {
    const loop = [
      { ref: 'Nums', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'x' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Nums'], itemRef: 'n', subWorkflow: { outputRef: 'Value', blocks: [
        { ref: 'Value', algorithmName: 'FAILS_ON_5', inputs: ['n'] },
      ] } },
    ];
    const plain = await create(loop);
    await run(plain);
    const [plainSummary] = (await reports.listReports(plain)).reports;
    assert.equal(plainSummary.status, 'partial');
    const plainReport = await reports.getReport(plain, plainSummary.id);
    assert.equal(plainReport.result.results[0].subWorkflows, undefined);
    assert.equal(plainReport.result.results[0].blockFailures[0].within[0].item, '5', 'the failing element is known anyway');

    const detailed = await create(loop, { reports: { detailed: true } });
    await run(detailed);
    const [detailedSummary] = (await reports.listReports(detailed)).reports;
    const trace = (await reports.getReport(detailed, detailedSummary.id)).result.results[0].subWorkflows[0];
    assert.deepEqual(trace.runs.map((r) => r.outputs.Value), [10, undefined, 80]);
  });

  it('too big: the failing work nodes first, then the outputs left out', async () => {
    const many = await create([
      { ref: 'Many', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'many' } },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Many'], itemRef: 'n', subWorkflow: { outputRef: 'Value', blocks: [
        { ref: 'Value', algorithmName: 'FAILS_ON_5', inputs: ['n'] },
      ] } },
      { ref: 'Wide', algorithmName: 'WIDE' },
    ], {
      worknodeResolver: { blocks: [{ ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'rooms' } }] },
    });
    // 60 work nodes: the resolver's stand-in gives nodes for regex "rooms".
    const rooms = Array.from({ length: 60 }, (_, index) => H.createAnchor(`R${index}`).node);
    const roomsRegistry = H.makeRegistry({
      ...Object.fromEntries(['MAYBE_FAILS', 'BIG_TEXT'].map((name) => [name, registry.get(name)])),
      FAILS_ON_5: registry.get('FAILS_ON_5'),
      WIDE: registry.get('WIDE'),
      GET_NODE_CHILDREN: H.fakeAlgorithm('GET_NODE_CHILDREN', async (input, params) => {
        if (params.regex === 'rooms') return rooms;
        // Only the 40th room fails (its 6th element is 5).
        return input === rooms[40] ? [0, 1, 2, 3, 4, 5] : Array.from({ length: 500 }, (_, index) => index + 10);
      }),
    });
    await new H.AnalysisExecutionService(H.manager, roomsRegistry).executeAnalysis(many, { report: organ });
    const [summary] = (await reports.listReports(many)).reports;
    assert.equal(summary.counts.workNodes, 60);
    assert.ok(summary.trimmed.includes('workNodes'));
    const report = await reports.getReport(many, summary.id);
    assert.equal(report.omittedWorkNodes, 10);
    assert.ok(report.result.results.some((r) => r.workNodeName === 'R40'), 'the failing work node is kept');
    assert.ok(JSON.stringify(report).length <= H.mod.REPORT_LIMITS.maxChars + 200);
    assert.deepEqual(summary.trimmed, ['workNodes', 'values', 'outputs']);
    const failing = report.result.results.find((r) => r.workNodeName === 'R40');
    assert.equal(failing.blockFailures[0].within[0].index, 5);
    assert.ok(failing.executionOutputs.Wide, 'the failing work node keeps its outputs');
    assert.equal(report.result.results.find((r) => r.workNodeName === 'R0').executionOutputs, undefined);
  });

  it('clear: no report left, and the slots are used again', async () => {
    failNext = false;
    const node = await create(simple);
    await run(node);
    await run(node);
    const before = (await slotsOf(node)).length;
    assert.equal(await reports.clearReports(node), 2);
    assert.deepEqual((await reports.listReports(node)).reports, []);
    await run(node);
    assert.equal((await reports.listReports(node)).reports.length, 1);
    assert.equal((await slotsOf(node)).length, before);
  });
});
