'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const H = require('./helpers');
const { SpinalGraphService } = require('spinal-env-viewer-graph-service');
const { attributeService } = require('spinal-env-viewer-plugin-documentation-service');

/**
 * Alerts that notify once (ALERT_DEBOUNCE, ALERT_STATE) and notifications to a webhook
 * (SEND_WEBHOOK).
 */

const { stepAlert } = H.mod;
const MIN = 60_000;
const settings = (extra = {}) => ({ raiseAfter: 1, clearAfter: 1, cooldownMs: 0, repeatMs: 0, notifyOnClear: false, ...extra });

/** The events of a series of runs, one per minute: [condition, …] → [event | null, …]. */
function events(conditions, extra) {
  let state = null;
  return conditions.map((condition, index) => {
    const step = stepAlert(state, condition, index * MIN, settings(extra));
    state = step.state;
    return step.event ?? (step.postponed ? `(${step.postponed})` : null);
  });
}

describe('ALERT_DEBOUNCE: when to notify', () => {
  it('once when the condition becomes true, not at every run while it holds', () => {
    assert.deepEqual(events([false, true, true, true, false, true]), [null, 'raised', null, null, null, 'raised']);
  });

  it('raiseAfter: only after N runs in a row with the condition true', () => {
    assert.deepEqual(events([true, true, false, true, true, true, true], { raiseAfter: 3 }), [null, null, null, null, null, 'raised', null]);
  });

  it('clearAfter and notifyOnClear: the end of the alert, after N runs with the condition false', () => {
    assert.deepEqual(
      events([true, false, true, false, false, true], { clearAfter: 2, notifyOnClear: true }),
      ['raised', null, null, null, 'cleared', 'raised']
    );
  });

  it('cooldown: a flapping condition notifies once; a postponed raise is notified when the cooldown is over', () => {
    // Raised at 0, cleared at 1, true again at 2: within 5 min of the last notification.
    assert.deepEqual(
      events([true, false, true, true, true, true, true, true], { cooldownMs: 5 * MIN }),
      ['raised', null, '(cooldown)', '(cooldown)', '(cooldown)', 'raised', null, null]
    );
  });

  it('a raise the cooldown postponed and that cleared in between: no raise, and no « cleared » either', () => {
    assert.deepEqual(
      events([true, false, true, false, false, false, false, false], { cooldownMs: 5 * MIN, notifyOnClear: true }),
      ['raised', 'cleared', '(cooldown)', null, null, null, null, null]
    );
  });

  it('repeatEvery: a reminder while the alert lasts', () => {
    assert.deepEqual(
      events([true, true, true, true, true, false, true], { repeatMs: 2 * MIN }),
      ['raised', null, 'reminder', null, 'reminder', null, 'raised']
    );
  });

  it('a condition that stays the same leaves the state as it is (nothing to write)', () => {
    let state = stepAlert(null, true, 0, settings({ raiseAfter: 2 })).state;
    state = stepAlert(state, true, MIN, settings({ raiseAfter: 2 })).state;
    const again = stepAlert(state, true, 2 * MIN, settings({ raiseAfter: 2 })).state;
    assert.deepEqual(again, state);
    const off = stepAlert(stepAlert(again, false, 3 * MIN, settings()).state, false, 4 * MIN, settings()).state;
    assert.deepEqual(stepAlert(off, false, 5 * MIN, settings()).state, off);
  });
});

describe('ALERT_DEBOUNCE and ALERT_STATE on a node', () => {
  const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
  const node = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name: 'CTA 2', type: 'BIMObject' }, undefined));
  const params = { alertName: 'Surchauffe', raiseAfter: 2, notifyOnClear: true };
  const runAt = (time, extra = {}) => ({ execution: { referenceTime: time, ...extra } });
  const stored = async () => {
    const attribute = await attributeService.findOneAttributeInCategory(node, 'Alertes analytiques', 'Surchauffe').catch(() => -1);
    return attribute === -1 ? undefined : JSON.parse(attribute.value.get());
  };

  it('keeps the state in « Alertes analytiques », written only when it changes', async () => {
    const original = attributeService.createOrUpdateAttrsAndCategories;
    let writes = 0;
    attributeService.createOrUpdateAttrsAndCategories = (...args) => { writes++; return original.apply(attributeService, args); };
    try {
      assert.equal(await algo('ALERT_DEBOUNCE').run([true, node], params, runAt(0)), false);
      assert.equal(await algo('ALERT_DEBOUNCE').run([true, node], params, runAt(MIN)), true);
      const raised = await stored();
      assert.equal(raised.active, true);
      assert.equal(raised.since, MIN);
      const before = writes;
      assert.equal(await algo('ALERT_DEBOUNCE').run([true, node], params, runAt(2 * MIN)), false);
      assert.equal(await algo('ALERT_DEBOUNCE').run(['true', node], params, runAt(3 * MIN)), false);
      assert.equal(writes, before, 'a condition that holds writes nothing');
    } finally {
      attributeService.createOrUpdateAttrsAndCategories = original;
    }
  });

  it('ALERT_STATE gives what this run notified; a simulation computes without storing', async () => {
    const execution = { referenceTime: 4 * MIN, dryRun: { journal: { write() {} } } };
    assert.equal(await algo('ALERT_DEBOUNCE').run([false, node], params, { execution }), true, 'the clear, notified');
    const state = await algo('ALERT_STATE').run(node, { alertName: 'Surchauffe' }, { execution });
    assert.deepEqual([state.active, state.event, state.since], [false, 'cleared', 4 * MIN]);
    assert.equal((await stored()).active, true, 'the simulation stored nothing');

    // A later run that is not this one: the stored state, no event.
    const later = await algo('ALERT_STATE').run(node, { alertName: 'Surchauffe' }, runAt(5 * MIN));
    assert.deepEqual([later.active, later.event, later.lastEvent], [true, null, 'raised']);
  });

  it('refuses a condition that is not true or false, and an alert without a name', async () => {
    await assert.rejects(() => algo('ALERT_DEBOUNCE').run(['maybe', node], params, runAt(0)), /must be true or false/);
    await assert.rejects(() => algo('ALERT_DEBOUNCE').run([true, node], { alertName: ' ' }, runAt(0)), /missing "alertName"/);
  });

  it('is held by a replay, and runs in a dry run', () => {
    const core = H.core;
    assert.equal(core.replayBehaviourOf(algo('ALERT_DEBOUNCE'), {}), 'state');
    assert.equal(core.dryRunBehaviourOf(algo('ALERT_DEBOUNCE'), {}), undefined);
    assert.equal(core.dryRunBehaviourOf(algo('SEND_WEBHOOK'), {}), 'held');
  });
});

describe('SEND_WEBHOOK', () => {
  let server;
  let received = [];
  let status = 200;
  let url;
  before(async () => {
    server = http.createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => {
        received.push({ method: request.method, path: request.url, headers: request.headers, body: JSON.parse(body || 'null') });
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(status < 300 ? '{"ok":true}' : '{"error":"nope"}');
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${server.address().port}/hooks/SECRET`;
  });
  after(() => server.close());

  const send = (values, params, inputCount = values.length) =>
    H.mod.ALGORITHM_REGISTRY.get('SEND_WEBHOOK').run(inputCount === 1 ? values[0] : values, { url, ...params }, { inputCount });

  it('text: { "text": message } for a chat, values in place of {0}, {1}', async () => {
    received = [];
    const room = SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name: 'Salle 12', type: 'geographicRoom' }, undefined));
    const result = await send([room, 27.5], { message: 'Surchauffe dans {0} : {1} °C' });
    assert.deepEqual(result, { sent: true, status: 200, response: '{"ok":true}' });
    assert.equal(received.length, 1);
    assert.equal(received[0].method, 'POST');
    assert.equal(received[0].path, '/hooks/SECRET');
    assert.deepEqual(received[0].body, { text: 'Surchauffe dans Salle 12 : 27.5 °C' });
  });

  it('json: a template filled with JSON values, or the first input as the body; headers and PUT', async () => {
    received = [];
    await send(['Salle "A"', 27.5], { format: 'json', message: '{"room": {0}, "value": {1}, "kind": "temp"}', method: 'PUT', headers: 'X-Token: abc' });
    assert.deepEqual(received[0].body, { room: 'Salle "A"', value: 27.5, kind: 'temp' });
    assert.equal(received[0].method, 'PUT');
    assert.equal(received[0].headers['x-token'], 'abc');
    await send([{ level: 2, rooms: ['A', 'B'] }], { format: 'json' }, 1);
    assert.deepEqual(received[1].body, { level: 2, rooms: ['A', 'B'] });
  });

  it('an answer other than 2xx fails, without the URL\'s secret in the message; dryRun sends nothing', async () => {
    received = [];
    status = 500;
    try {
      await assert.rejects(() => send(['x'], { message: '{0}' }, 1), (error) => /HTTP 500/.test(error.message) && !/SECRET/.test(error.message));
    } finally {
      status = 200;
    }
    const dry = await send(['x'], { message: 'm {0}', dryRun: true }, 1);
    assert.equal(dry.sent, false);
    assert.deepEqual(dry.body, { text: 'm x' });
    assert.doesNotMatch(dry.url, /SECRET/);
    assert.equal(received.length, 1, 'only the failed one reached the server');
  });

  it('refuses a missing URL, a bad template, a placeholder with no value', async () => {
    const run = (params, values = []) => H.mod.ALGORITHM_REGISTRY.get('SEND_WEBHOOK').run(values, params, { inputCount: values.length });
    await assert.rejects(() => run({ message: 'x' }), /missing "url"/);
    await assert.rejects(() => run({ url: 'ftp://x/y', message: 'x' }), /https:\/\/ or http:\/\//);
    await assert.rejects(() => run({ url, message: '{0} {1}' }, ['a']), /uses \{1\} but only 1 input/);
    await assert.rejects(() => run({ url, format: 'json', message: '{"a": {0}' }, ['a']), /not valid JSON/);
  });

  it('in an analytic: a condition that holds three runs posts once', async () => {
    received = [];
    let hot = true;
    const registry = H.makeRegistry({ HOT: H.fakeAlgorithm('HOT', async () => hot, { outputType: 'boolean', inputs: [] }) });
    const factory = H.makeFactory(registry);
    const executions = new H.AnalysisExecutionService(H.manager, registry);
    const graph = new H.SpinalGraph('alerts');
    const anchor = H.createAnchor('CTA 3');
    const analysis = await factory.createFromJSON({
      contextName: 'Ctx alerts',
      analysisName: 'Surchauffe CTA',
      anchorNodeId: anchor.id,
      executionWorkflow: { blocks: [
        { ref: 'Hot', algorithmName: 'HOT' },
        { ref: 'Alert', algorithmName: 'ALERT_DEBOUNCE', inputs: ['Hot', '$node'], parameters: { alertName: 'Surchauffe', notifyOnClear: true } },
        { ref: 'Notify?', algorithmName: 'IF', inputs: ['Alert'], thenWorkflow: { outputRef: 'Post', blocks: [
          { ref: 'State', algorithmName: 'ALERT_STATE', inputs: ['$node'], parameters: { alertName: 'Surchauffe' } },
          { ref: 'Event', algorithmName: 'GET_PROPERTY', inputs: ['State'], parameters: { key: 'event' } },
          { ref: 'Post', algorithmName: 'SEND_WEBHOOK', inputs: ['$node', 'Event'], parameters: { url, message: '{0} : {1}' } },
        ] } },
      ] },
    }, graph);

    const runAt = (time) => executions.executeAnalysis(analysis, { anchorTarget: anchor.node, referenceTime: time });
    for (let i = 0; i < 3; i++) {
      const result = await runAt(i * MIN);
      assert.deepEqual((result.results[0].blockFailures ?? []).filter((f) => f.reason !== 'skipped'), [], `run ${i}`);
    }
    assert.deepEqual(received.map((r) => r.body.text), ['CTA 3 : raised']);

    // A simulation of the next run: computed, nothing posted, nothing stored.
    hot = false;
    const simulated = await executions.executeAnalysis(analysis, { anchorTarget: anchor.node, referenceTime: 3 * MIN, dryRun: true });
    const held = (simulated.results[0].blockFailures ?? []).find((f) => f.blockName === 'Post');
    assert.equal(held?.reason, 'dryRun', 'the webhook is held, with what it would have been given');
    assert.equal(received.length, 1);

    await runAt(4 * MIN);
    assert.deepEqual(received.map((r) => r.body.text), ['CTA 3 : raised', 'CTA 3 : cleared']);
  });
});

describe('skill example: room-overheat-alert-once', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { Model } = require('spinal-core-connectorjs_type');
  const { SPINAL_RELATION_PTR_LST_TYPE: PTR_LST } = require('spinal-env-viewer-graph-service');
  const file = path.join(__dirname, '..', '.claude', 'skills', 'spinal-analysis-workflow', 'reference', 'examples', 'room-overheat-alert-once.json');

  it('a room hot for 15 min posts once, a reminder a day later, then « cleared »; the other room never', async () => {
    const make = (name, type, element) => SpinalGraphService.getRealNode(SpinalGraphService.createNode({ name, type }, element));
    const floor = make('Étage 2', 'geographicFloor');
    const temperatures = {};
    for (const name of ['Salle serveurs', 'Bureau 4']) {
      const room = make(name, 'geographicRoom');
      await floor.addChild(room, 'hasGeographicRoom', PTR_LST);
      temperatures[name] = new Model();
      temperatures[name].add_attr({ currentValue: 22 });
      await room.addChild(make(`Température ${name}`, 'BmsEndpoint', temperatures[name]), 'hasBmsEndpoint', PTR_LST);
    }
    const posts = [];
    const registry = H.makeRegistry({
      SEND_WEBHOOK: H.fakeAlgorithm('SEND_WEBHOOK', async (input, params) => {
        posts.push(H.mod.buildWebhookRequest(input, params).data.text);
        return { sent: true, status: 200 };
      }),
    });
    const config = { ...JSON.parse(fs.readFileSync(file, 'utf8')), anchorNodeId: floor.getId().get() };
    assert.deepEqual(H.factory.validateConfig(config), []);
    const analysis = await H.makeFactory(registry).createFromJSON(config, new H.SpinalGraph('alert example'));
    const executions = new H.AnalysisExecutionService(H.manager, registry);

    const FIVE_MIN = 5 * MIN;
    const hot = [27, 27, 27, 27, 28, 25, 25, 25];
    const times = [0, 1, 2, 3, 3 + 288, 3 + 289, 3 + 290, 3 + 291].map((run) => run * FIVE_MIN);
    for (let i = 0; i < hot.length; i++) {
      temperatures['Salle serveurs'].currentValue.set(hot[i]);
      const result = await executions.executeAnalysis(analysis, { referenceTime: times[i] });
      assert.deepEqual(result.results.filter((workNode) => !workNode.success), [], `run ${i}`);
    }
    assert.deepEqual(posts, [
      'Surchauffe — Salle serveurs : 27 °C (raised)',
      'Surchauffe — Salle serveurs : 28 °C (reminder)',
      'Surchauffe — Salle serveurs : 25 °C (cleared)',
    ]);
  });
});
