'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

/**
 * The migration check (AnalysisMigrationService): the analytics an older module saved that a save
 * would now refuse, and the fixes that make them pass. Nothing is written.
 */

const migration = H.mod.spinalAnalysisMigrationService;
const config = (executionBlocks, extra = {}) => ({
  contextName: 'Ctx migration',
  analysisName: 'migration',
  executionWorkflow: { blocks: executionBlocks },
  ...extra,
});
const kinds = (check) => check.fixes.map((fix) => `${fix.path} ${fix.kind} ${fix.effect}`);

describe('migration check of one config', () => {
  it('a config a save accepts is ok, with no fix and no fixed config', () => {
    const check = migration.checkConfig(config([{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }]));
    assert.deepEqual(check, { verdict: 'ok', errors: [], fixes: [], remainingErrors: [] });
  });

  it('BOS-DEMO "Test CurL": the work node wired into CURL_REQUEST\'s optional curl input is unwired', () => {
    const stored = config([
      { ref: 'CurL', algorithmName: 'CURL_REQUEST', parameters: { curl: "curl -X 'POST' 'http://localhost/api/v1/auth'" }, inputs: ['$node'] },
      { ref: 'Token', algorithmName: 'GET_PROPERTY', parameters: { key: 'token' }, inputs: ['CurL'] },
    ]);
    const before = H.clone(stored);
    const check = migration.checkConfig(stored);
    assert.deepEqual(stored, before, 'the config given is not changed');
    assert.equal(check.verdict, 'fixable');
    assert.deepEqual(check.errors, ['executionWorkflow.CurL: CURL_REQUEST\'s input 1 "curl" takes string, but "$node" gives SpinalNode']);
    assert.deepEqual(kinds(check), ['executionWorkflow.CurL removeInput none']);
    assert.equal(check.fixedConfig.executionWorkflow.blocks[0].inputs, undefined);
    assert.deepEqual(check.remainingErrors, []);
    assert.deepEqual(H.factory.validateConfig(check.fixedConfig), []);
  });

  it('BOS-DEMO "Building Excel Report": LOAD_EXCEL_TEMPLATE is renamed LOAD_EXCEL, and the blocks it feeds pass', () => {
    const check = migration.checkConfig(config([
      { ref: 'Building', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] },
      { ref: 'template', algorithmName: 'LOAD_EXCEL_TEMPLATE', parameters: { filename: 'report.xlsx' }, inputs: ['$node'] },
      { ref: 'vars', algorithmName: 'SET_EXCEL_VARIABLES', inputs: ['template', 'Building'] },
    ]));
    assert.equal(check.verdict, 'fixable');
    assert.match(check.errors[0], /unknown algorithm "LOAD_EXCEL_TEMPLATE"/);
    assert.deepEqual(kinds(check), ['executionWorkflow.template renameAlgorithm none']);
    assert.equal(check.fixedConfig.executionWorkflow.blocks[1].algorithmName, 'LOAD_EXCEL');
    assert.deepEqual(check.remainingErrors, []);
  });

  it('inputs past the ones a block takes are unwired; the block still waits for them (after)', () => {
    const check = migration.checkConfig(config([
      { ref: 'Delay', algorithmName: 'GET_CURRENT_DATE' },
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node', 'Delay', '$node'] },
      { ref: 'Now', algorithmName: 'GET_CURRENT_DATE', inputs: ['Name'] },
    ]));
    assert.equal(check.verdict, 'fixable');
    assert.deepEqual(kinds(check), [
      'executionWorkflow.Name removeInput none',
      'executionWorkflow.Name inputToAfter none',
      'executionWorkflow.Now inputToAfter none',
    ]);
    const [, name, now] = check.fixedConfig.executionWorkflow.blocks;
    assert.deepEqual([name.inputs, name.after], [['$node'], ['Delay']]);
    assert.deepEqual([now.inputs, now.after], [undefined, ['Name']]);
  });

  it('an optional last input fed a type it does not take is unwired and kept as a dependency: "check"', () => {
    const check = migration.checkConfig(config([
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] },
      { ref: 'Create', algorithmName: 'CREATE_NODE', parameters: { type: 't', relationName: 'r' }, inputs: ['$node', 'Rooms'] },
    ]));
    assert.equal(check.verdict, 'fixable');
    assert.deepEqual(kinds(check), ['executionWorkflow.Create inputToAfter check']);
    const create = check.fixedConfig.executionWorkflow.blocks[1];
    assert.deepEqual([create.inputs, create.after], [['$node'], ['Rooms']]);
    assert.match(check.fixes[0].description, /Check the block did not use it/);
  });

  it('unknown parameters: one that differs only by case is renamed, any other removed', () => {
    const check = migration.checkConfig(config([
      { ref: 'Child', algorithmName: 'GET_NODE_CHILD', parameters: { regexfilter: 'Temp', color: 'red' }, inputs: ['$node'] },
    ]));
    assert.equal(check.verdict, 'fixable');
    assert.deepEqual(kinds(check), ['executionWorkflow.Child renameParameter check', 'executionWorkflow.Child removeParameter none']);
    assert.deepEqual(check.fixedConfig.executionWorkflow.blocks[0].parameters, { regexFilter: 'Temp' });
  });

  it('a parameter given by a block that does not declare it is unbound, its source kept as a dependency', () => {
    const check = migration.checkConfig(config([
      { ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] },
      { ref: 'Child', algorithmName: 'GET_NODE_CHILD', parameters: { regexFilter: 'T' }, parameterInputs: { nope: 'Name' }, inputs: ['$node'] },
    ]));
    assert.deepEqual(kinds(check), ['executionWorkflow.Child unbindParameter none']);
    const child = check.fixedConfig.executionWorkflow.blocks[1];
    assert.deepEqual([child.parameterInputs, child.after], [undefined, ['Name']]);
    assert.equal(check.verdict, 'fixable');
  });

  it('a resolver with several last blocks gets the outputRef of the one the runs used: the last listed', () => {
    const check = migration.checkConfig({
      ...config([{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }]),
      worknodeResolver: { blocks: [
        { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] },
        { ref: 'Floors', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] },
      ] },
    });
    assert.deepEqual(kinds(check), ['worknodeResolver resolverOutputRef none']);
    assert.equal(check.fixedConfig.worknodeResolver.outputRef, 'Floors');
    assert.equal(check.verdict, 'fixable');
  });

  it('an outputRef on the execution workflow is removed, a trigger number written as text becomes a number', () => {
    const check = migration.checkConfig(config(
      [{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }],
      { triggers: [{ type: 'COV', inputRegister: 'T', threshold: '0.5' }] }
    ));
    assert.deepEqual(kinds(check), ['triggers[0] triggerNumber none']);
    assert.equal(check.fixedConfig.triggers[0].threshold, 0.5);

    const withOutput = migration.checkConfig({
      ...config([{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }]),
      executionWorkflow: { outputRef: 'Name', blocks: [{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }] },
    });
    assert.deepEqual(kinds(withOutput), ['executionWorkflow removeOutputRef none']);
    assert.equal(withOutput.fixedConfig.executionWorkflow.outputRef, undefined);
  });

  it('fixes reach the blocks inside IF and FOREACH, with the types of the enclosing blocks', () => {
    const check = migration.checkConfig(config([
      { ref: 'Rooms', algorithmName: 'GET_NODE_CHILDREN', inputs: ['$node'] },
      { ref: 'Each', algorithmName: 'FOREACH', inputs: ['Rooms'], itemRef: 'room', subWorkflow: { outputRef: 'Gate', blocks: [
        { ref: 'Flag', algorithmName: 'EXISTS', inputs: ['room'] },
        { ref: 'Gate', algorithmName: 'IF', inputs: ['Flag'], thenWorkflow: { outputRef: 'Curl', blocks: [
          { ref: 'Curl', algorithmName: 'CURL_REQUEST', parameters: { curl: 'curl http://x' }, inputs: ['room'] },
          { ref: 'Wb', algorithmName: 'LOAD_EXCEL_TEMPLATE', inputs: ['room'] },
        ] } },
      ] } },
    ]));
    // "room" is an iteration item: its type is unknown, so CURL_REQUEST's input passes; only the rename is needed.
    assert.deepEqual(kinds(check), ['executionWorkflow.Each.subWorkflow.Gate.thenWorkflow.Wb renameAlgorithm none']);
    assert.equal(check.verdict, 'fixable');
  });

  it('what no fix can take care of is left to a person (manual), with what still fails', () => {
    const check = migration.checkConfig(config([
      { ref: 'Count', algorithmName: 'GET_NODE_SERVER_ID', inputs: ['$node'] },
      { ref: 'Text', algorithmName: 'PARSE_NUMBER', inputs: ['Count'] },
      { ref: 'Gone', algorithmName: 'NO_SUCH_BLOCK' },
      { ref: 'Child', algorithmName: 'GET_NODE_CHILD', parameters: { regexFilter: 'T', colour: 'x' }, inputs: ['$node'] },
    ]));
    assert.equal(check.verdict, 'manual');
    assert.deepEqual(kinds(check), ['executionWorkflow.Child removeParameter none']);
    assert.deepEqual(check.remainingErrors, [
      'executionWorkflow.Text: PARSE_NUMBER\'s input 1 "value" takes string, but "Count" gives number',
      'executionWorkflow.Gone: unknown algorithm "NO_SUCH_BLOCK"',
    ]);
    assert.ok(check.fixedConfig, 'the fixes that apply are still given');
  });

  it('refused with no fix at all: manual, the same errors remaining, no fixed config', () => {
    const check = migration.checkConfig(config([{ ref: 'Gone', algorithmName: 'NO_SUCH_BLOCK' }]));
    assert.deepEqual([check.verdict, check.fixes, check.remainingErrors, check.fixedConfig], [
      'manual', [], ['executionWorkflow.Gone: unknown algorithm "NO_SUCH_BLOCK"'], undefined,
    ]);
  });

  it('describes the fixes in French when asked', () => {
    const check = migration.checkConfig(
      config([{ ref: 'T', algorithmName: 'LOAD_EXCEL_TEMPLATE', inputs: ['$node'] }]),
      { locale: 'fr-FR' }
    );
    assert.match(check.fixes[0].description, /s'appelle maintenant « LOAD_EXCEL »/);
  });
});

describe('migration check of the stored analytics', () => {
  it('reads each analytic as it is stored, the refused ones first, and writes nothing', async () => {
    const graph = new H.SpinalGraph('migration');
    // An older module: LOAD_EXCEL_TEMPLATE exists, and the input checks were looser (a stand-in
    // CURL_REQUEST that takes any input).
    const older = H.makeFactory(H.makeRegistry({
      LOAD_EXCEL_TEMPLATE: H.fakeAlgorithm('LOAD_EXCEL_TEMPLATE', () => null, H.mod.ALGORITHM_REGISTRY.get('LOAD_EXCEL')),
      CURL_REQUEST: H.fakeAlgorithm('CURL_REQUEST', () => '', {
        inputs: [{ name: 'curl', types: ['any'], description: '', required: false }],
      }),
    }));
    const anchor = H.createAnchor('Bâtiment');
    const stored = (name, blocks) => ({
      contextName: 'Ctx stored migration',
      analysisName: name,
      anchorNodeId: anchor.id,
      executionWorkflow: { blocks },
    });
    await older.createFromJSON(stored('Fine', [{ ref: 'Name', algorithmName: 'GET_NODE_INFO', inputs: ['$node'] }]), graph);
    await older.createFromJSON(stored('Excel', [{ ref: 'Wb', algorithmName: 'LOAD_EXCEL_TEMPLATE', inputs: ['$node'] }]), graph);
    await older.createFromJSON(stored('Curl', [{ ref: 'C', algorithmName: 'CURL_REQUEST', parameters: { curl: 'curl http://x' }, inputs: ['$node'] }]), graph);

    const report = await migration.checkStoredAnalytics(graph, { locale: 'fr' });
    const mine = report.analytics.filter((check) => check.contextName === 'Ctx stored migration');
    assert.deepEqual(mine.map((check) => [check.analysisName, check.verdict]), [
      ['Excel', 'fixable'],
      ['Curl', 'fixable'],
      ['Fine', 'ok'],
    ]);
    assert.equal(report.moduleVersion, H.mod.VERSION);
    assert.ok(report.counts.fixable >= 2 && report.counts.ok >= 1);
    for (const check of mine) {
      assert.ok('analysisId' in check, 'the analytic is named by its server id (none in a graph never sent to a hub)');
      assert.equal(check.active, false);
    }

    // Nothing was written: the stored definitions are as they were.
    const context = await H.manager.getContext('Ctx stored migration', graph);
    const excel = (await H.manager.getAnalysisNodesByContextNode(context)).find((node) => node.getName().get() === 'Excel');
    const details = await H.manager.getAnalyticDetails(excel);
    assert.equal(details.executionWorkflow.blocks[0].algorithmName, 'LOAD_EXCEL_TEMPLATE');

    // The fixed config is a save the module now accepts.
    const fixed = mine.find((check) => check.analysisName === 'Excel').fixedConfig;
    assert.deepEqual(H.factory.validateConfig(fixed), []);
  });
});
