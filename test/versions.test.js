'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalNode } = require('spinal-model-graph');
const { ANALYSIS_NODE_TO_VERSIONS_RELATION, MAX_VERSIONS_KEPT, MAX_VERSION_LAYOUT_CHARS } = require('../dist/constants/analysisVersions');
const { ANALYSIS_NODE_TO_REPORTS_RELATION } = require('../dist/constants/analysisReports');

/**
 * The versions an analysis keeps of itself (AnalysisVersionService): one per save, in a fixed set
 * of slots — listed, compared, annotated, and put back.
 */

const factory = H.factory; // the module's own: it keeps a version at each save
const versions = H.mod.spinalAnalysisVersionService;
const graph = new H.SpinalGraph('versions');
const roomA = H.createAnchor('Salle A');
const roomB = H.createAnchor('Salle B');

let count = 0;
const blocks = (seuil = 26) => [
  { ref: 'Seuil', algorithmName: 'CONSTANT_NUMBER', parameters: { value: seuil } },
  { ref: 'Trop chaud', algorithmName: 'GREATER_THAN', inputs: ['Seuil'], parameters: { threshold: 27 } },
];
const config = (extra = {}) => ({
  contextName: 'Ctx versions', analysisName: `versions ${++count}`, anchorNodeId: roomA.id,
  executionWorkflow: { blocks: blocks() }, ...extra,
});
/** The analysis's config with these changes, for an update. */
async function next(node, change = {}) {
  const details = await H.manager.getAnalyticDetails(node);
  return { ...details, anchorNodeId: roomA.id, ...change };
}
const update = async (node, change, options) => factory.updateFromJSON(node, await next(node, change), options);
const list = async (node) => (await versions.listVersions(node)).versions;
const shape = async (node) => (await list(node)).map((v) => [v.number, v.origin, v.current]);
/** A definition as a version keeps it. */
const definition = async (node) => H.mod.versionConfigOf(await H.manager.getAnalyticDetails(node));
async function slotsOf(node) {
  const [versionsNode] = await node.getChildren(ANALYSIS_NODE_TO_VERSIONS_RELATION);
  return (await versionsNode.getElement(true)).slots;
}
/** Rewrites what a stored version says, as a hand in the graph would. */
async function tamper(node, number, { summary, config: nextConfig }) {
  const slots = await slotsOf(node);
  for (let index = 0; index < slots.length; index++) {
    const stored = slots[index].summary.get() ? JSON.parse(slots[index].summary.get()) : undefined;
    if (stored?.number !== number) continue;
    if (summary) slots[index].summary.set(JSON.stringify({ ...stored, ...summary }));
    if (nextConfig) (await slots[index].config.load()).set(JSON.stringify(nextConfig));
  }
}

describe('a version is kept at each save', () => {
  it('a creation is version 1, an update the next one, with what the save said and what changed', async () => {
    const node = await factory.createFromJSON(config(), graph, { version: { author: 'Rayane', comment: 'première version' } });
    let [v1] = await list(node);
    assert.equal(v1.number, 1);
    assert.equal(v1.origin, 'create');
    assert.equal(v1.author, 'Rayane');
    assert.equal(v1.comment, 'première version');
    assert.equal(v1.current, true);
    assert.equal(v1.revision, H.manager.getLastUpdate(node));
    assert.equal(v1.moduleVersion, H.mod.VERSION);
    assert.equal(v1.analysisName, node.getName().get());
    assert.deepEqual(v1.anchor, { nodeId: roomA.id, name: 'Salle A' });
    assert.equal(v1.changes, undefined, 'nothing to compare the first one with');
    assert.equal(v1.hasLayout, false);
    assert.ok(v1.size > 100);

    await new Promise((resolve) => setTimeout(resolve, 3));
    await update(node, { executionWorkflow: { blocks: [...blocks(24), { ref: 'Arrondi', algorithmName: 'ROUND', inputs: ['Seuil'] }] }, description: 'seuil abaissé' },
      { version: { comment: 'seuil à 24' } });
    const [v2, old] = await list(node);
    assert.deepEqual([v2.number, v2.origin, v2.current, v2.comment], [2, 'update', true, 'seuil à 24']);
    assert.equal(v2.author, undefined);
    assert.equal(old.current, false);
    assert.deepEqual(v2.changes, { settings: 1, triggers: 0, blocksAdded: 1, blocksRemoved: 0, blocksChanged: 1, blocksRenamed: 0 });
    assert.equal(v2.revision, H.manager.getLastUpdate(node));
    assert.ok(v2.revision > old.revision);
    assert.notEqual(v2.id, old.id);

    const listing = await versions.listVersions(node);
    assert.equal(listing.analysisId, node.getId().get());
    assert.equal(listing.max, MAX_VERSIONS_KEPT);
    assert.equal(listing.revision, v2.revision);
  });

  it('a version in full is the definition: no status, no analysisId; "latest" names the newest', async () => {
    const node = await factory.createFromJSON(config({ status: 'Active' }), graph);
    const latest = await versions.getVersion(node, 'latest');
    assert.deepEqual(latest.config, await definition(node));
    assert.equal(latest.config.status, undefined);
    assert.equal(latest.config.analysisId, undefined);
    assert.deepEqual(latest.config.executionWorkflow.blocks.map((b) => b.ref), ['Seuil', 'Trop chaud']);
    assert.equal(latest.current, true);
    assert.equal(latest.layout, undefined);
    assert.deepEqual(await versions.getVersion(node, latest.id), latest);
    assert.equal(await versions.getVersion(node, 'nope'), undefined);
  });

  it('a save that changes nothing adds no version', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node);
    await update(node);
    assert.deepEqual(await shape(node), [[1, 'create', false]], 'saved again: the revision moved on, the definition did not');
    assert.equal(await versions.recordVersion(node, { origin: 'update' }), undefined);
    // Its layout, given then, goes to the version it is the same as.
    assert.equal(await versions.recordVersion(node, { origin: 'update', layout: 'canvas' }), undefined);
    assert.equal((await versions.getVersion(node, 'latest')).layout, 'canvas');
    assert.equal((await list(node))[0].hasLayout, true);
  });

  it('a patch is no version: it shows in the next save, and against "current"', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await factory.patchAnalysis(node, { analysisName: 'Renommée', status: 'Active' });
    assert.deepEqual(await shape(node), [[1, 'create', true]]);
    const since = await versions.diffVersions(node, 'latest', 'current');
    assert.deepEqual(since.settings, [{ field: 'analysisName', before: `versions ${count}`, after: 'Renommée' }]);
    assert.deepEqual(since.to, { current: true });
    assert.equal(since.from.number, 1);
    await update(node, { executionWorkflow: { blocks: blocks(20) } });
    assert.deepEqual((await list(node))[0].changes, { settings: 1, triggers: 0, blocksAdded: 0, blocksRemoved: 0, blocksChanged: 1, blocksRenamed: 0 });
  });

  it('an analysis saved before versions were kept gets its baseline at its first update', async () => {
    const before = H.makeFactory(H.mod.ALGORITHM_REGISTRY); // keeps no version, as a module before 3.13.0
    const node = await before.createFromJSON(config(), graph);
    assert.equal(await versions.hasVersions(node), false);
    assert.deepEqual(await versions.listVersions(node), { analysisId: node.getId().get(), revision: H.manager.getLastUpdate(node), max: MAX_VERSIONS_KEPT, versions: [] });
    const firstRevision = H.manager.getLastUpdate(node);
    const was = await definition(node);

    await new Promise((resolve) => setTimeout(resolve, 3));
    await update(node, { executionWorkflow: { blocks: blocks(22) } });
    assert.equal(await versions.hasVersions(node), true);
    const [updated, baseline] = await list(node);
    assert.deepEqual([baseline.number, baseline.origin, baseline.current], [1, 'baseline', false]);
    assert.equal(baseline.revision, firstRevision, 'the baseline is the analysis as it was');
    assert.deepEqual([updated.number, updated.origin, updated.current], [2, 'update', true]);
    assert.deepEqual((await versions.getVersion(node, baseline.id)).config, was);
    assert.equal(updated.changes.blocksChanged, 1);
  });

  it('a save that fails and is rolled back keeps no version of what was refused', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await assert.rejects(() => factory.updateFromJSON(node, { ...config(), anchorNodeId: 'not-a-loaded-node' }), /not found in graph/);
    assert.deepEqual(await shape(node), [[1, 'create', true]]);
    assert.deepEqual((await versions.getVersion(node, 'latest')).config, await definition(node), 'and the analysis is as its version says');
  });

  it('a save told to skip keeps none; a factory without the history keeps none', async () => {
    const node = await factory.createFromJSON(config(), graph, { version: { skip: true } });
    assert.equal(await versions.hasVersions(node), false);
    await versions.recordVersion(node, { origin: 'create' });
    await update(node, { executionWorkflow: { blocks: blocks(20) } }, { version: { skip: true } });
    assert.deepEqual(await shape(node), [[1, 'create', false]]);
  });

  it('never more than the versions kept: the oldest goes, its slot is reused, the numbers go on', async () => {
    const node = await factory.createFromJSON(config(), graph);
    for (let index = 0; index < MAX_VERSIONS_KEPT + 6; index++) await update(node, { executionWorkflow: { blocks: blocks(index) } });
    const all = await list(node);
    assert.equal(all.length, MAX_VERSIONS_KEPT);
    assert.deepEqual(all.map((v) => v.number), Array.from({ length: MAX_VERSIONS_KEPT }, (_, index) => MAX_VERSIONS_KEPT + 7 - index));
    assert.equal((await slotsOf(node)).length, MAX_VERSIONS_KEPT, 'a fixed set of slots, however many saves');
    const oldest = all[all.length - 1];
    assert.equal((await versions.getVersion(node, oldest.id)).config.executionWorkflow.blocks[0].parameters.value, 6, 'version 8 is the seventh update');
    assert.equal((await versions.getVersion(node, 'latest')).config.executionWorkflow.blocks[0].parameters.value, MAX_VERSIONS_KEPT + 5);
  });

  it('emptied, the history starts over with a baseline; the numbers are not used twice', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, { executionWorkflow: { blocks: blocks(20) } });
    assert.equal(await versions.clearVersions(node), 2);
    assert.deepEqual(await list(node), []);
    assert.equal(await versions.clearVersions(node), 0);
    await update(node, { executionWorkflow: { blocks: blocks(18) } });
    assert.deepEqual(await shape(node), [[4, 'update', true], [3, 'baseline', false]]);
    assert.equal((await slotsOf(node)).length, 2, 'the emptied slots are used again');
  });

  it('never fails the save: what cannot be kept is logged', async () => {
    const warnings = [];
    const original = console.warn;
    console.warn = (...args) => warnings.push(String(args[0]));
    try {
      const notAnAnalysis = new SpinalNode('stray', 'geographicRoom');
      assert.equal(await versions.recordVersion(notAnAnalysis, { origin: 'update' }), undefined);
      assert.equal(await versions.hasVersions(notAnAnalysis), false);
      const node = await factory.createFromJSON(config(), graph);
      assert.equal(await versions.recordVersion(node, { origin: 'update', layout: 'x'.repeat(MAX_VERSION_LAYOUT_CHARS + 1) }), undefined);
    } finally {
      console.warn = original;
    }
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /^\[AnalysisVersion\] The version of "stray" could not be kept/);
    assert.match(warnings[1], /layout holds at most/);
  });
});

describe('a version is annotated and compared', () => {
  it('a comment, an author, the client\'s layout — set in place, removed by an empty text', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, { executionWorkflow: { blocks: blocks(20) } });
    const [v2, v1] = await list(node);
    const annotated = await versions.annotateVersion(node, v1.id, { comment: 'avant réglage', author: 'Claude', layout: '{"nodes":[]}' });
    assert.deepEqual([annotated.comment, annotated.author, annotated.hasLayout], ['avant réglage', 'Claude', true]);
    assert.equal((await versions.getVersion(node, v1.id)).layout, '{"nodes":[]}');
    assert.equal((await versions.annotateVersion(node, 'latest', { layout: 'v2' })).id, v2.id);
    assert.equal((await versions.getVersion(node, v2.id)).layout, 'v2');
    assert.equal((await versions.getVersion(node, v1.id)).layout, '{"nodes":[]}', 'each version its own');

    const cleared = await versions.annotateVersion(node, v1.id, { comment: '', layout: '' });
    assert.deepEqual([cleared.comment, cleared.author, cleared.hasLayout], [undefined, 'Claude', false]);
    assert.equal((await versions.getVersion(node, v1.id)).layout, undefined);
    assert.equal(await versions.annotateVersion(node, 'nope', { comment: 'x' }), undefined);
    await assert.rejects(() => versions.annotateVersion(node, v1.id, { layout: 'x'.repeat(MAX_VERSION_LAYOUT_CHARS + 1) }), /layout holds at most 1000000 characters/);
    assert.equal((await slotsOf(node)).length, 2);
  });

  it('two versions compared: the blocks, the settings, and the anchor by its name', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, {
      anchorNodeId: roomB.id,
      executionWorkflow: { blocks: [
        { ref: 'Consigne', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 26 } },
        { ref: 'Trop chaud', algorithmName: 'GREATER_THAN', inputs: ['Consigne'], parameters: { threshold: 28 } },
      ] },
    });
    const [v2, v1] = await list(node);
    assert.deepEqual(v2.anchor, { nodeId: roomB.id, name: 'Salle B' });
    assert.equal(v2.changes.settings, 1, 'the anchor counts');
    const diff = await versions.diffVersions(node, v1.id, v2.id);
    assert.equal(diff.from.id, v1.id);
    assert.equal(diff.to.id, v2.id);
    assert.equal(diff.identical, false);
    assert.deepEqual(diff.settings, [{ field: 'anchor', before: 'Salle A', after: 'Salle B' }]);
    assert.deepEqual(diff.blocks, [
      { kind: 'renamed', path: ['executionWorkflow'], ref: 'Consigne', previousRef: 'Seuil', algorithmName: 'CONSTANT_NUMBER' },
      { kind: 'changed', path: ['executionWorkflow'], ref: 'Trop chaud', algorithmName: 'GREATER_THAN', fields: [{ field: 'parameters.threshold', before: 27, after: 28 }] },
    ]);
    assert.deepEqual(diff.counts, { settings: 1, triggers: 0, blocksAdded: 0, blocksRemoved: 0, blocksChanged: 1, blocksRenamed: 1 });

    const back = await versions.diffVersions(node, v2.id, v1.id);
    assert.deepEqual(back.settings, [{ field: 'anchor', before: 'Salle B', after: 'Salle A' }]);
    const same = await versions.diffVersions(node, 'latest', 'current');
    assert.equal(same.identical, true);
    assert.equal(await versions.diffVersions(node, 'nope', v2.id), undefined);
    assert.equal(await versions.diffVersions(node, v1.id, 'nope'), undefined);
  });
});

describe('a version is put back', () => {
  it('the definition comes back, the status stays as it is now, and the restore is a new version', async () => {
    const node = await factory.createFromJSON(config({ triggers: [{ id: 'h', type: 'CRON', cronExpression: '0 * * * *' }] }), graph);
    const first = await definition(node);
    await versions.annotateVersion(node, 'latest', { layout: 'layout de la v1' });
    await update(node, { executionWorkflow: { blocks: blocks(18) }, triggers: [], description: 'changé' });
    await versions.annotateVersion(node, 'latest', { layout: 'layout de la v2' });
    await factory.patchAnalysis(node, { status: 'Active' });
    // A run's report must survive the restore, like any update.
    await H.mod.spinalAnalysisReportService.record(node, { source: { kind: 'api' }, startedAt: Date.now(), error: new Error('boom') });
    const [, v1] = await list(node);

    const result = await versions.restoreVersion(node, v1.id, { author: 'Rayane', comment: 'retour arrière' });
    assert.equal(result.restored.id, v1.id);
    assert.equal(result.restored.config, undefined, 'a summary, not the whole version');
    assert.deepEqual([result.version.number, result.version.origin, result.version.author, result.version.comment], [3, 'restore', 'Rayane', 'retour arrière']);
    assert.deepEqual(result.version.restoredFrom, { id: v1.id, number: 1 });
    assert.equal(result.version.hasLayout, true);
    assert.equal(result.details.status, 'Active', 'Active it was, Active it stays');

    assert.deepEqual(await definition(node), first);
    assert.equal(await H.manager.getStatus(node), 'Active');
    assert.deepEqual(await shape(node), [[3, 'restore', true], [2, 'update', false], [1, 'create', false]]);
    assert.equal((await versions.getVersion(node, 'latest')).layout, 'layout de la v1', 'the layout of the version put back comes with it');
    assert.equal((await versions.diffVersions(node, v1.id, 'latest')).identical, true);
    assert.equal((await node.getChildren(ANALYSIS_NODE_TO_REPORTS_RELATION)).length, 1);
    assert.equal((await H.mod.spinalAnalysisReportService.listReports(node)).reports.length, 1);

    // A restore is undone by restoring the version before it.
    const [, v2] = await list(node);
    const undone = await versions.restoreVersion(node, v2.id);
    assert.equal(undone.version.number, 4);
    assert.equal((await definition(node)).description, 'changé');
    // Putting back what is already there adds nothing.
    const again = await versions.restoreVersion(node, 'latest');
    assert.equal(again.version, undefined);
    assert.equal((await list(node)).length, 4);
  });

  it('the anchor comes back with it', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, { anchorNodeId: roomB.id });
    const [, v1] = await list(node);
    await versions.restoreVersion(node, v1.id);
    const anchorNode = await H.manager.getAnalysisAnchorNodeNode(node);
    const [target] = await anchorNode.getChildren(require('../dist/constants/analysisAnchor').ANCHOR_NODE_TO_LINKED_NODE_RELATION);
    assert.equal(target.getId().get(), roomA.id);
    assert.deepEqual((await list(node))[0].anchor, { nodeId: roomA.id, name: 'Salle A' });

    // A version with no anchor puts none back.
    const free = await factory.createFromJSON({ ...config(), anchorNodeId: undefined }, graph);
    await update(free, { anchorNodeId: roomB.id });
    await versions.restoreVersion(free, (await list(free))[1].id);
    assert.equal((await list(free))[0].anchor, undefined);
  });

  it('an anchor this process does not hold is loaded by its server id; one that is gone refuses the restore', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, { anchorNodeId: roomB.id });
    const before = await definition(node);
    await tamper(node, 1, { summary: { anchor: { nodeId: 'gone-node-id', serverId: 4242, name: 'Salle disparue' } } });
    const [, v1] = await list(node);

    await assert.rejects(() => versions.restoreVersion(node, v1.id),
      /Version 1 was anchored on "Salle disparue" \(server id 4242\): that node can no longer be found/);
    await assert.rejects(() => versions.restoreVersion(node, v1.id, { resolveAnchor: async () => undefined }), /can no longer be found/);
    await assert.rejects(() => versions.restoreVersion(node, v1.id, { resolveAnchor: async () => { throw new Error('hub'); } }), /can no longer be found/);
    assert.deepEqual(await definition(node), before, 'the analysis is untouched');
    assert.equal((await list(node)).length, 2);

    const asked = [];
    const result = await versions.restoreVersion(node, v1.id, { resolveAnchor: async (serverId) => { asked.push(serverId); return roomA.node; } });
    assert.deepEqual(asked, [4242]);
    assert.deepEqual(result.version.anchor, { nodeId: roomA.id, name: 'Salle A' });
  });

  it('a version today\'s checks refuse is not restored: the errors are told, the analysis untouched', async () => {
    const node = await factory.createFromJSON(config(), graph);
    await update(node, { executionWorkflow: { blocks: blocks(20) } });
    const [, v1] = await list(node);
    const stored = (await versions.getVersion(node, v1.id)).config;
    await tamper(node, 1, { config: { ...stored, executionWorkflow: { blocks: [{ ref: 'Vieux', algorithmName: 'A_BLOCK_THAT_NO_LONGER_EXISTS' }] } } });
    const before = await definition(node);
    await assert.rejects(() => versions.restoreVersion(node, v1.id), (error) => {
      assert.match(error.message, /Version 1 of "versions \d+" cannot be restored as it is — today's checks refuse it:/);
      assert.match(error.message, /A_BLOCK_THAT_NO_LONGER_EXISTS/);
      return true;
    });
    assert.deepEqual(await definition(node), before);
    assert.deepEqual(await shape(node), [[2, 'update', true], [1, 'create', false]]);
    await assert.rejects(() => versions.restoreVersion(node, 'nope'), /keeps no version "nope"/);
  });

  it('a service without a factory keeps and reads versions, and says it cannot restore', async () => {
    const reader = new H.mod.AnalysisVersionService(H.manager);
    const node = await factory.createFromJSON(config(), graph);
    assert.equal((await reader.listVersions(node)).versions.length, 1);
    await assert.rejects(() => reader.restoreVersion(node, 'latest'), /No factory to restore a version with/);
  });
});
