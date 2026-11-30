'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const H = require('./helpers');

const ping = (input, params) => H.mod.ALGORITHM_REGISTRY.get('PING').run(input, params);

// The ICMP tests need a working ping command on this machine.
const canPing = (() => {
  try {
    execFileSync('ping', ['-c', '1', '-W', '1', '127.0.0.1'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// A port that accepts connections, and one that refuses them (listened on, then closed).
let server;
let openPort;
let closedPort;
before(async () => {
  server = net.createServer((socket) => socket.destroy());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  openPort = server.address().port;
  const spare = net.createServer();
  await new Promise((resolve) => spare.listen(0, '127.0.0.1', resolve));
  closedPort = spare.address().port;
  await new Promise((resolve) => spare.close(resolve));
});
after(() => new Promise((resolve) => server.close(resolve)));

describe('PING with a port (TCP)', () => {
  it('true when the port accepts a connection', async () => {
    assert.equal(await ping(undefined, { host: '127.0.0.1', port: openPort }), true);
  });

  it('false, not an error, when every attempt is refused', async () => {
    assert.equal(await ping(undefined, { host: '127.0.0.1', port: closedPort, attempts: 2 }), false);
  });

  it('false when nothing answers, within attempts × timeoutMs', async () => {
    const started = Date.now();
    // TEST-NET-1 (RFC 5737) is never routed: no answer (timeout) or no route (at once)
    assert.equal(await ping(undefined, { host: '192.0.2.1', port: 9, timeoutMs: 300, attempts: 2 }), false);
    assert.ok(Date.now() - started < 2 * 300 + 1000, `took ${Date.now() - started} ms`);
  });

  it('a wired host overrides the parameter; numbers saved as text are accepted', async () => {
    assert.equal(await ping('127.0.0.1', { host: '192.0.2.1', port: String(openPort), timeoutMs: '1000', attempts: '1' }), true);
  });
});

describe('PING without a port (ICMP)', () => {
  it('true for a machine that answers', { skip: !canPing && 'no working ping command here' }, async () => {
    assert.equal(await ping(undefined, { host: '127.0.0.1', attempts: 1 }), true);
  });

  it('false for a machine that does not answer, or a name that does not resolve', { skip: !canPing && 'no working ping command here' }, async () => {
    assert.equal(await ping(undefined, { host: '192.0.2.1', timeoutMs: 1000, attempts: 1 }), false);
    assert.equal(await ping(undefined, { host: 'nothing-here.invalid', timeoutMs: 1000, attempts: 1 }), false);
  });

  it('fails, rather than reporting every host down, when ping does not work on the machine', async () => {
    const path = process.env.PATH;
    process.env.PATH = '/nonexistent';
    try {
      await assert.rejects(
        ping(undefined, { host: '10.8.0.1', timeoutMs: 1000, attempts: 1 }),
        /the ping command does not work on the machine .*there is no "ping" command.*set "port"/
      );
    } finally {
      process.env.PATH = path;
    }
  });
});

describe('PING refuses a check it cannot make', () => {
  it('no host, something that is not a host (nor an option for ping), a bad port, attempts or timeout', async () => {
    await assert.rejects(ping(undefined, {}), /PING needs a host/);
    await assert.rejects(ping(undefined, { host: '-c 3 10.0.0.1' }), /is not an IP address or a host name/);
    await assert.rejects(ping(undefined, { host: '10.0.0.1; reboot' }), /is not an IP address or a host name/);
    await assert.rejects(ping(undefined, { host: '10.0.0.1', port: 70000 }), /"port" must be a whole number from 1 to 65535/);
    await assert.rejects(ping(undefined, { host: '10.0.0.1', attempts: 0 }), /"attempts" must be a whole number from 1 to 10/);
    await assert.rejects(ping(undefined, { host: '10.0.0.1', timeoutMs: 'soon' }), /"timeoutMs" must be a whole number/);
  });
});

describe('an alert analytic: PING → NOT → IF → SEND_MAIL', () => {
  const sent = [];
  before(() => H.mod.setMailSender(async (message) => {
    sent.push(message);
    return { messageId: `<m${sent.length}@test>` };
  }));
  after(() => H.mod.setMailSender());

  const alertConfig = (port) => ({
    contextName: 'Ctx ping', analysisName: `VPN check ${port}`, anchorNodeId: H.createAnchor('VPN').id,
    executionWorkflow: { blocks: [
      { ref: 'Up', algorithmName: 'PING', parameters: { host: '127.0.0.1', port, timeoutMs: 1000, attempts: 2 } },
      { ref: 'Down', algorithmName: 'NOT', inputs: ['Up'] },
      { ref: 'To', algorithmName: 'FORMAT_STRING', parameters: { template: 'ops@corp.com' } },
      { ref: 'Alert', algorithmName: 'IF', inputs: ['Down'], thenWorkflow: { outputRef: 'Mail', blocks: [
        { ref: 'Mail', algorithmName: 'SEND_MAIL', inputs: ['To'], parameters: { subject: 'VPN injoignable', body: '127.0.0.1 ne répond plus.' } },
      ] } },
    ] },
  });
  const run = async (port) => {
    const config = alertConfig(port);
    assert.deepEqual(H.factory.validateConfig(config), []);
    const graph = new H.SpinalGraph(`ping-${port}`);
    await H.SpinalGraphService.setGraph(graph);
    const { dag } = await H.createAndLoad(config, graph);
    const context = await H.runDag(H.makeExecutor(H.mod.ALGORITHM_REGISTRY), dag);
    assert.deepEqual(context.failures, []);
  };

  it('mails when the host stops answering, and stays quiet while it answers', async () => {
    await run(openPort);
    assert.equal(sent.length, 0);
    await run(closedPort);
    assert.deepEqual(sent.map((mail) => [mail.to, mail.subject]), [[['ops@corp.com'], 'VPN injoignable']]);
  });
});
