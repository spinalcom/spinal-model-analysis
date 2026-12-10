'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalContext, SpinalGraphService } = require('spinal-env-viewer-graph-service');
const { NODE_LOAD_CONCURRENCY } = require('../dist/services/concurrency');

/**
 * A block given a list of nodes loads from the hub NODE_LOAD_CONCURRENCY nodes at a time, not the
 * whole list at once — and gives the same output, in the same order, as before.
 */

const algo = (name) => H.mod.ALGORITHM_REGISTRY.get(name);
const ids = (nodes) => nodes.map((node) => node.getId().get());

/** Counts the loads in flight, and the most there ever were at once. */
function makeMeter() {
  const meter = { inFlight: 0, max: 0, calls: 0 };
  meter.load = async (result, delayMs) => {
    meter.calls++;
    meter.inFlight++;
    meter.max = Math.max(meter.max, meter.inFlight);
    // Uneven delays: the loads finish in another order than they started.
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    meter.inFlight--;
    return result;
  };
  return meter;
}

const leaf = (id) => ({ getId: () => ({ get: () => id }), info: { name: { get: () => id } }, getType: () => ({ get: () => 'leaf' }) });

/**
 * `count` fake nodes; node i has two children through "rel": "c<i>" and "shared" (the same node
 * for all, kept once). Its loads go through the meter.
 */
function makeNodes(count, meter) {
  const shared = leaf('shared');
  return Array.from({ length: count }, (_, index) => {
    const children = [leaf(`c${index}`), shared];
    const delay = (index * 7) % 5;
    return {
      getId: () => ({ get: () => `n${index}` }),
      info: { name: { get: () => `n${index}` } },
      getType: () => ({ get: () => 'node' }),
      getRelationNames: () => ['rel'],
      parents: new Map([['rel', {}]]),
      getContextIds: () => [],
      getChildren: () => meter.load(children, delay),
      getParents: () => meter.load(children, delay),
      findInContext: () => meter.load(children, delay),
    };
  });
}

/** What the block gave before: the children of every node, in the order of the list, each once. */
const expected = (count) => [...Array.from({ length: count }, (_, index) => `c${index}`).slice(0, 1), 'shared', ...Array.from({ length: count - 1 }, (_, index) => `c${index + 1}`)];

describe('loads over a list of nodes are bounded', () => {
  const COUNT = 120;
  let context;
  before(async () => {
    const graph = new H.SpinalGraph('node-load-concurrency');
    context = new SpinalContext('Ctx load concurrency', 'test');
    await graph.addContext(context);
    await SpinalGraphService.setGraph(graph);
  });

  it(`the limit is shared: ${NODE_LOAD_CONCURRENCY}`, () => {
    assert.equal(NODE_LOAD_CONCURRENCY, 20);
  });

  for (const [name, params] of [
    ['GET_NODE_CHILDREN', {}],
    ['GET_NODE_PARENTS', {}],
    ['GET_NODES_BY_PATH', { path: 'rel' }],
    ['GET_NODES_BY_PATH', { path: '^rel' }],
  ]) {
    it(`${name} ${params.path ? `(path "${params.path}") ` : ''}keeps at most ${NODE_LOAD_CONCURRENCY} loads in flight, same output`, async () => {
      const meter = makeMeter();
      const nodes = makeNodes(COUNT, meter);
      const output = await algo(name).run(nodes, params);
      assert.equal(meter.calls, COUNT, 'every node is loaded once');
      assert.ok(meter.max <= NODE_LOAD_CONCURRENCY, `${meter.max} loads in flight`);
      assert.ok(meter.max > 1, 'the loads still run in parallel');
      assert.deepEqual(ids(output), expected(COUNT));
    });
  }

  it(`FIND_IN_CONTEXT keeps at most ${NODE_LOAD_CONCURRENCY} searches in flight, same output`, async () => {
    const meter = makeMeter();
    const contextId = context.getId().get();
    const nodes = makeNodes(COUNT, meter).map((node) => ({ ...node, getContextIds: () => [contextId] }));
    const output = await algo('FIND_IN_CONTEXT').run(nodes, { type: 'leaf', contextName: 'Ctx load concurrency' });
    assert.equal(meter.calls, COUNT);
    assert.ok(meter.max <= NODE_LOAD_CONCURRENCY, `${meter.max} searches in flight`);
    assert.deepEqual(ids(output), expected(COUNT));
  });

  it('a short list loads all at once, as before', async () => {
    const meter = makeMeter();
    const output = await algo('GET_NODE_CHILDREN').run(makeNodes(5, meter), {});
    assert.equal(meter.max, 5);
    assert.deepEqual(ids(output), expected(5));
  });
});
