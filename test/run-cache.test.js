'use strict';
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const { SpinalGraphService } = require('spinal-env-viewer-graph-service');
const { spinalServiceTicket } = require('spinal-service-ticket');

/**
 * What the blocks of one run compute once (RunCache): CREATE_TICKET finds its ticket context and
 * process by name once per run, not once per FOREACH iteration.
 */

const TICKET_CONTEXT_TYPE = 'SpinalSystemServiceTicket';
const CONTEXT = 'Tickets run cache';
const ITEMS = 150;

describe('per-run cache', () => {
  const graph = new H.SpinalGraph('run-cache');
  let ticketContext;
  before(async () => {
    await SpinalGraphService.setGraph(graph);
    ticketContext = await spinalServiceTicket.createContext(CONTEXT, [{ name: 'Déclaré', color: '#ff0000', order: 0 }]);
    SpinalGraphService._addNode(ticketContext);
    await spinalServiceTicket.createProcess('Plomberie', ticketContext.getId().get());
  });

  /** Counts the lookups of the ticket context (by type) and of its processes while `run` runs. */
  async function countLookups(run) {
    const counts = { contexts: 0, processes: 0 };
    const getContextWithType = SpinalGraphService.getContextWithType;
    SpinalGraphService.getContextWithType = function (type) {
      if (type === TICKET_CONTEXT_TYPE) counts.contexts++;
      return getContextWithType.call(this, type);
    };
    const getChildrenInContext = ticketContext.getChildrenInContext;
    ticketContext.getChildrenInContext = function (...args) {
      counts.processes++;
      return getChildrenInContext.apply(this, args);
    };
    try {
      return { result: await run(), counts };
    } finally {
      SpinalGraphService.getContextWithType = getContextWithType;
      delete ticketContext.getChildrenInContext;
    }
  }

  it(`a FOREACH of ${ITEMS} CREATE_TICKET finds the context and the process once per run`, async () => {
    const registry = H.makeRegistry({
      NAMES: H.fakeAlgorithm('NAMES', async () => Array.from({ length: ITEMS }, (_, index) => `Ticket ${index + 1}`)),
    });
    const factory = H.makeFactory(registry);
    const room = H.createAnchor('Bureau cache');
    const node = await factory.createFromJSON({
      contextName: 'Ctx run cache', analysisName: 'Many tickets', anchorNodeId: room.id,
      executionWorkflow: { blocks: [
        { ref: 'Names', algorithmName: 'NAMES' },
        { ref: 'Tickets', algorithmName: 'FOREACH', inputs: ['Names'], itemRef: 'name', concurrency: { mode: 'FULL' },
          subWorkflow: { outputRef: 'Ticket', blocks: [
            { ref: 'Ticket', algorithmName: 'CREATE_TICKET', inputs: ['$node', 'name'], parameters: { contextName: CONTEXT, processName: 'Plomberie' } },
          ] } },
      ] },
    }, graph);
    const executions = new H.AnalysisExecutionService(H.manager, registry);

    const first = await countLookups(() => executions.executeAnalysis(node));
    assert.equal(first.result.results[0].blockFailures, undefined);
    assert.equal(first.result.results[0].executionOutputs.Tickets.length, ITEMS);
    assert.deepEqual(first.counts, { contexts: 1, processes: 1 }, 'once for the whole run, the iterations running at once');
    assert.equal((await room.node.getChildren(['SpinalSystemServiceTicketHasTicket'])).length, ITEMS);

    // A new run looks again: what the cache holds does not outlive its run.
    const second = await countLookups(() => executions.executeAnalysis(node));
    assert.deepEqual(second.counts, { contexts: 1, processes: 1 });
  });

  it('without a run cache (a block run on its own), it looks each time, as before', async () => {
    const room = H.createAnchor('Bureau sans cache');
    const createTicket = H.mod.ALGORITHM_REGISTRY.get('CREATE_TICKET');
    const { counts } = await countLookups(async () => {
      for (const name of ['A', 'B', 'C']) await createTicket.run(room.node, { contextName: CONTEXT, processName: 'Plomberie', name });
    });
    assert.deepEqual(counts, { contexts: 3, processes: 3 });
  });

  it('a process that is not found fails every ticket with its message, and is looked for again', async () => {
    const room = H.createAnchor('Bureau erreur');
    const cache = H.mod.createRunCache();
    const createTicket = H.mod.ALGORITHM_REGISTRY.get('CREATE_TICKET');
    const run = (name) => createTicket.run(room.node, { contextName: CONTEXT, processName: 'Électricité', name }, { execution: { referenceTime: 0, runCache: cache } });
    await assert.rejects(() => run('A'), /process \(domain\) "Électricité" not found in workflow "Tickets run cache"/);
    await spinalServiceTicket.createProcess('Électricité', ticketContext.getId().get());
    const ticket = await run('B');
    assert.equal(ticket.getName().get(), 'B', 'the failed lookup was not kept');
  });

  it('RunCache: one computation per key, shared by the calls made meanwhile; a failure is forgotten', async () => {
    const cache = H.mod.createRunCache();
    let computed = 0;
    const slow = () => new Promise((resolve) => setTimeout(() => resolve(++computed), 5));
    const values = await Promise.all([cache.get('k', slow), cache.get('k', slow), cache.get('k', slow)]);
    assert.deepEqual(values, [1, 1, 1]);
    assert.equal(await cache.get('k', slow), 1);
    assert.equal(await cache.get('other', slow), 2);

    await assert.rejects(() => cache.get('bad', async () => { throw new Error('down'); }), /down/);
    assert.equal(await cache.get('bad', async () => 'up'), 'up');
  });
});
