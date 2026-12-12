'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { diffAnalysisConfigs, isSameValue } = H.mod;

/**
 * What changed between two definitions of an analysis (versionDiff): a pure function of two
 * configs, told by block — added, removed, changed, renamed — and by setting and trigger.
 */

const base = () => ({
  contextName: 'Ctx', analysisName: 'Surchauffe', description: 'Salles trop chaudes',
  errorPolicy: 'continue', concurrency: { mode: 'BOUNDED', limit: 10 }, reports: { keep: 5, keepFailed: 5, detailed: false },
  triggers: [{ id: 'horaire', type: 'CRON', cronExpression: '0 * * * *' }],
  worknodeResolver: { outputRef: 'Salles', blocks: [
    { ref: 'Salles', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'], parameters: { regex: 'hasRoom' } },
  ] },
  executionWorkflow: { blocks: [
    { ref: 'Seuil', algorithmName: 'CONSTANT_NUMBER', parameters: { value: 26 } },
    { ref: 'Marge', algorithmName: 'ADD_PARAM', inputs: ['Seuil'], parameters: { value: 1 } },
    { ref: 'Trop chaud', algorithmName: 'GREATER_THAN', inputs: ['Marge'], parameters: { threshold: 27 } },
    { ref: 'Si chaud', algorithmName: 'IF', inputs: ['Trop chaud'],
      thenWorkflow: { outputRef: 'Note', blocks: [{ ref: 'Note', algorithmName: 'LOG', inputs: ['Marge'], parameters: { prefix: 'chaud' } }] },
      elseWorkflow: { outputRef: 'Rien', blocks: [{ ref: 'Rien', algorithmName: 'LOG', inputs: ['Marge'], parameters: { prefix: 'ok' } }] } },
    { ref: 'Par valeur', algorithmName: 'FOREACH', inputs: ['Liste'], itemRef: 'valeur', after: ['Si chaud'],
      subWorkflow: { outputRef: 'Double', blocks: [{ ref: 'Double', algorithmName: 'MULTIPLY_PARAM', inputs: ['valeur'], parameters: { value: 2 } }] } },
    { ref: 'Liste', algorithmName: 'CREATE_LIST', parameters: { json: '[1,2]' } },
  ] },
});
const edit = (change) => { const config = base(); change(config); return config; };
const exec = (config) => config.executionWorkflow.blocks;
const diff = (change) => diffAnalysisConfigs(base(), edit(change));
const NO_CHANGE = { settings: 0, triggers: 0, blocksAdded: 0, blocksRemoved: 0, blocksChanged: 0, blocksRenamed: 0 };

describe('the difference between two definitions of an analysis', () => {
  it('the same definition is identical — whatever the order of its blocks and of its keys', () => {
    const same = diff((config) => {
      config.executionWorkflow.blocks = [...exec(config)].reverse();
      config.concurrency = { limit: 10, mode: 'BOUNDED' };
    });
    assert.deepEqual(same, { identical: true, counts: NO_CHANGE, settings: [], triggers: [], blocks: [] });
  });

  it('what is not part of a definition is not compared: status, analysisId, contextName, the anchor id', () => {
    const same = diff((config) => {
      config.status = 'Active';
      config.analysisId = 42;
      config.contextName = 'Autre';
      config.anchorNodeId = '123';
    });
    assert.equal(same.identical, true);
  });

  it('settings: each field that differs, with what it was and what it is', () => {
    const result = diff((config) => {
      config.analysisName = 'Surchauffe des salles';
      delete config.description;
      config.errorPolicy = 'stop';
      config.concurrency = { mode: 'SEQUENTIAL', limit: 10 };
      config.reports.detailed = true;
    });
    assert.deepEqual(result.settings, [
      { field: 'analysisName', before: 'Surchauffe', after: 'Surchauffe des salles' },
      { field: 'description', before: 'Salles trop chaudes' },
      { field: 'errorPolicy', before: 'continue', after: 'stop' },
      { field: 'concurrency', before: { mode: 'BOUNDED', limit: 10 }, after: { mode: 'SEQUENTIAL', limit: 10 } },
      { field: 'reports', before: { keep: 5, keepFailed: 5, detailed: false }, after: { keep: 5, keepFailed: 5, detailed: true } },
    ]);
    assert.deepEqual(result.counts, { ...NO_CHANGE, settings: 5 });
    assert.equal(result.identical, false);
  });

  it('a top-level field it does not know is a setting all the same', () => {
    const result = diff((config) => { config.macros = ['Filtre']; });
    assert.deepEqual(result.settings, [{ field: 'macros', after: ['Filtre'] }]);
  });

  it('triggers: matched by id — changed, added, removed', () => {
    const result = diff((config) => {
      config.triggers = [
        { id: 'horaire', type: 'CRON', cronExpression: '*/30 * * * *' },
        { id: 'matin', type: 'CRON', cronExpression: '0 6 * * *' },
      ];
    });
    assert.deepEqual(result.triggers, [
      { kind: 'changed', id: 'horaire', before: { id: 'horaire', type: 'CRON', cronExpression: '0 * * * *' }, after: { id: 'horaire', type: 'CRON', cronExpression: '*/30 * * * *' } },
      { kind: 'added', id: 'matin', after: { id: 'matin', type: 'CRON', cronExpression: '0 6 * * *' } },
    ]);
    const removed = diff((config) => { config.triggers = []; });
    assert.deepEqual(removed.triggers, [{ kind: 'removed', id: 'horaire', before: { id: 'horaire', type: 'CRON', cronExpression: '0 * * * *' } }]);
    assert.equal(removed.counts.triggers, 1);
  });

  it('triggers without an id are matched by their place', () => {
    const before = { ...base(), triggers: [{ type: 'INTERVAL_TIME', intervalTimeMs: 1000 }, { type: 'INTERVAL_TIME', intervalTimeMs: 5000 }] };
    const after = { ...base(), triggers: [{ type: 'INTERVAL_TIME', intervalTimeMs: 2000 }] };
    assert.deepEqual(diffAnalysisConfigs(before, after).triggers, [
      { kind: 'changed', before: { type: 'INTERVAL_TIME', intervalTimeMs: 1000 }, after: { type: 'INTERVAL_TIME', intervalTimeMs: 2000 } },
      { kind: 'removed', before: { type: 'INTERVAL_TIME', intervalTimeMs: 5000 } },
    ]);
    assert.deepEqual(diffAnalysisConfigs(after, before).triggers.map((t) => t.kind), ['changed', 'added']);
  });

  it('a block changed: its parameters one by one, its inputs, what it runs after', () => {
    const result = diff((config) => {
      exec(config)[0].parameters.value = 24;
      exec(config)[2].parameters = { threshold: 27, strict: true };
      exec(config)[2].inputs = ['Seuil'];
      exec(config)[4].after = [];
    });
    assert.deepEqual(result.blocks, [
      { kind: 'changed', path: ['executionWorkflow'], ref: 'Seuil', algorithmName: 'CONSTANT_NUMBER', fields: [{ field: 'parameters.value', before: 26, after: 24 }] },
      { kind: 'changed', path: ['executionWorkflow'], ref: 'Trop chaud', algorithmName: 'GREATER_THAN', fields: [
        { field: 'inputs', before: ['Marge'], after: ['Seuil'] },
        { field: 'parameters.strict', after: true },
      ] },
      { kind: 'changed', path: ['executionWorkflow'], ref: 'Par valeur', algorithmName: 'FOREACH', fields: [{ field: 'after', before: ['Si chaud'], after: [] }] },
    ]);
    assert.deepEqual(result.counts, { ...NO_CHANGE, blocksChanged: 3 });
  });

  it('a block whose algorithm changed, a parameter wired to another block, a field of its own', () => {
    const result = diff((config) => {
      exec(config)[1].algorithmName = 'MULTIPLY_PARAM';
      exec(config)[2].parameterInputs = { threshold: 'Seuil' };
      exec(config)[4].itemRef = 'element';
      exec(config)[4].concurrency = { mode: 'FULL' };
    });
    assert.deepEqual(result.blocks.map((b) => [b.ref, b.fields]), [
      ['Marge', [{ field: 'algorithmName', before: 'ADD_PARAM', after: 'MULTIPLY_PARAM' }]],
      ['Trop chaud', [{ field: 'parameterInputs.threshold', after: 'Seuil' }]],
      ['Par valeur', [{ field: 'itemRef', before: 'valeur', after: 'element' }, { field: 'concurrency', after: { mode: 'FULL' } }]],
    ]);
  });

  it('blocks added and removed come with the block; the removed ones after the others of their scope', () => {
    const result = diff((config) => {
      exec(config).splice(1, 1); // Marge
      exec(config).push({ ref: 'Arrondi', algorithmName: 'ROUND', inputs: ['Seuil'], parameters: { decimals: 1 } });
      exec(config)[1].inputs = ['Arrondi'];
    });
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.ref]), [
      ['changed', 'Trop chaud'],
      ['added', 'Arrondi'],
      ['removed', 'Marge'],
    ]);
    assert.deepEqual(result.blocks[1].block, { ref: 'Arrondi', algorithmName: 'ROUND', inputs: ['Seuil'], parameters: { decimals: 1 } });
    assert.deepEqual(result.blocks[2].block, { ref: 'Marge', algorithmName: 'ADD_PARAM', inputs: ['Seuil'], parameters: { value: 1 } });
    assert.deepEqual(result.counts, { ...NO_CHANGE, blocksAdded: 1, blocksRemoved: 1, blocksChanged: 1 });
  });

  it('inside a FOREACH and the branches of an IF: the path says where', () => {
    const result = diff((config) => {
      exec(config)[3].thenWorkflow.blocks[0].parameters.prefix = 'trop chaud';
      exec(config)[3].elseWorkflow.blocks.push({ ref: 'Encore', algorithmName: 'LOG', inputs: ['Marge'] });
      exec(config)[4].subWorkflow.blocks[0].parameters.value = 3;
    });
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.path.join(' › '), b.ref]), [
      ['changed', 'executionWorkflow › Si chaud › then', 'Note'],
      ['added', 'executionWorkflow › Si chaud › else', 'Encore'],
      ['changed', 'executionWorkflow › Par valeur', 'Double'],
    ]);
    assert.equal(result.blocks.some((b) => b.ref === 'Si chaud' || b.ref === 'Par valeur'), false, 'a container whose inside alone changed is not itself changed');
  });

  it('a container added or removed lists its inner blocks too, and comes without them', () => {
    const result = diff((config) => { exec(config).splice(3, 2); });
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.path.join(' › '), b.ref]), [
      ['removed', 'executionWorkflow', 'Si chaud'],
      ['removed', 'executionWorkflow › Si chaud › then', 'Note'],
      ['removed', 'executionWorkflow › Si chaud › else', 'Rien'],
      ['removed', 'executionWorkflow', 'Par valeur'],
      ['removed', 'executionWorkflow › Par valeur', 'Double'],
    ]);
    assert.deepEqual(result.blocks[0].block.thenWorkflow, { outputRef: 'Note' });
    assert.deepEqual(result.blocks[3].block.subWorkflow, { outputRef: 'Double' });
  });

  it('a branch that appears, and a sub-workflow whose output block changes', () => {
    const result = diff((config) => {
      delete exec(config)[3].elseWorkflow;
      exec(config)[4].subWorkflow.blocks.push({ ref: 'Triple', algorithmName: 'MULTIPLY_PARAM', inputs: ['valeur'], parameters: { value: 3 } });
      exec(config)[4].subWorkflow.outputRef = 'Triple';
    });
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.ref, b.fields]), [
      ['changed', 'Si chaud', [{ field: 'elseWorkflow.outputRef', before: 'Rien' }]],
      ['removed', 'Rien', undefined],
      ['changed', 'Par valeur', [{ field: 'outputRef', before: 'Double', after: 'Triple' }]],
      ['added', 'Triple', undefined],
    ]);
  });

  it('a renamed block is one change, and those that read it are not changed for naming it anew', () => {
    const result = diff((config) => {
      exec(config)[1].ref = 'Seuil avec marge';
      exec(config)[2].inputs = ['Seuil avec marge'];
      exec(config)[3].thenWorkflow.blocks[0].inputs = ['Seuil avec marge'];
      exec(config)[3].elseWorkflow.blocks[0].inputs = ['Seuil avec marge'];
    });
    assert.deepEqual(result.blocks, [
      { kind: 'renamed', path: ['executionWorkflow'], ref: 'Seuil avec marge', previousRef: 'Marge', algorithmName: 'ADD_PARAM' },
    ]);
    assert.deepEqual(result.counts, { ...NO_CHANGE, blocksRenamed: 1 });
  });

  it('a rename is followed everywhere a ref is named: after, parameterInputs, outputRef, a COV trigger', () => {
    const before = edit((config) => {
      exec(config)[2].parameterInputs = { threshold: 'Seuil' };
      exec(config)[2].after = ['Seuil'];
      config.triggers = [{ id: 'cov', type: 'COV', blockRef: 'Seuil' }];
    });
    const after = edit((config) => {
      exec(config)[0].ref = 'Consigne';
      exec(config)[1].inputs = ['Consigne'];
      exec(config)[2].parameterInputs = { threshold: 'Consigne' };
      exec(config)[2].after = ['Consigne'];
      config.triggers = [{ id: 'cov', type: 'COV', blockRef: 'Consigne' }];
      exec(config)[4].subWorkflow.blocks[0].ref = 'Fois deux';
      exec(config)[4].subWorkflow.outputRef = 'Fois deux';
      config.worknodeResolver.blocks[0].ref = 'Pièces';
      config.worknodeResolver.outputRef = 'Pièces';
    });
    const result = diffAnalysisConfigs(before, after);
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.previousRef, b.ref, b.fields]), [
      ['renamed', 'Salles', 'Pièces', undefined],
      ['renamed', 'Seuil', 'Consigne', undefined],
      ['renamed', 'Double', 'Fois deux', undefined],
    ]);
    assert.deepEqual(result.settings, []);
    assert.deepEqual(result.triggers, []);
  });

  it('a block renamed and changed says both; one with other parameters is a removal and an addition', () => {
    const both = diff((config) => {
      exec(config)[2].ref = 'Au-dessus du seuil';
      exec(config)[2].inputs = ['Seuil'];
      exec(config)[3].inputs = ['Au-dessus du seuil'];
    });
    assert.deepEqual(both.blocks, [
      { kind: 'renamed', path: ['executionWorkflow'], ref: 'Au-dessus du seuil', previousRef: 'Trop chaud', algorithmName: 'GREATER_THAN', fields: [{ field: 'inputs', before: ['Marge'], after: ['Seuil'] }] },
    ]);
    const other = diff((config) => {
      exec(config)[2].ref = 'Au-dessus du seuil';
      exec(config)[2].parameters.threshold = 30;
      exec(config)[3].inputs = ['Au-dessus du seuil'];
    });
    assert.deepEqual(other.blocks.map((b) => [b.kind, b.ref]), [
      ['added', 'Au-dessus du seuil'],
      ['changed', 'Si chaud'],
      ['removed', 'Trop chaud'],
    ]);
  });

  it('a block moved into a container is a removal and an addition', () => {
    const result = diff((config) => {
      const [moved] = exec(config).splice(1, 1);
      exec(config)[2].thenWorkflow.blocks.unshift(moved);
    });
    assert.deepEqual(result.blocks.map((b) => [b.kind, b.path.join(' › '), b.ref]), [
      ['added', 'executionWorkflow › Si chaud › then', 'Marge'],
      ['removed', 'executionWorkflow', 'Marge'],
    ]);
  });

  it('a workflow that appears or goes: all its blocks; the resolver output is a setting', () => {
    const none = diff((config) => { delete config.worknodeResolver; });
    assert.deepEqual(none.blocks.map((b) => [b.kind, b.path, b.ref]), [['removed', ['worknodeResolver'], 'Salles']]);
    assert.deepEqual(none.settings, [{ field: 'worknodeResolver.outputRef', before: 'Salles' }]);
    const back = diffAnalysisConfigs(edit((config) => { delete config.worknodeResolver; }), base());
    assert.deepEqual(back.blocks.map((b) => b.kind), ['added']);
    assert.deepEqual(back.settings, [{ field: 'worknodeResolver.outputRef', after: 'Salles' }]);
  });

  it('isSameValue: by content, keys in any order, an undefined key as an absent one', () => {
    assert.equal(isSameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true);
    assert.equal(isSameValue({ a: 1, b: undefined }, { a: 1 }), true);
    assert.equal(isSameValue([1, 2], [2, 1]), false);
    assert.equal(isSameValue({ a: null }, { a: undefined }), false);
    assert.equal(isSameValue([], {}), false);
    assert.equal(isSameValue('1', 1), false);
  });
});
