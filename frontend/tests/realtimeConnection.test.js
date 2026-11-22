import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRealtimeConnection } from '../src/pages/Editor/realtimeConnection.js';

const waitUntil = async (condition) => {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'reconnection timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};
const setup = (authorize) => {
  const provider = new EventEmitter();
  provider.params = {};
  provider.tickets = [];
  provider.disconnect = () => {
    provider.wsconnected = false;
    provider.synced = false;
    provider.emit('connection-close');
    provider.emit('status', { status: 'disconnected' });
  };
  provider.connect = () => {
    provider.shouldConnect = true;
    provider.tickets.push(provider.params.ticket);
  };
  const environment = new EventTarget();
  environment.navigator = { onLine: true };
  const access = [];
  const manager = createRealtimeConnection({
    provider,
    authorize,
    environment,
    retryDelayMs: 10,
    maxRetryDelayMs: 20,
    attemptTimeoutMs: 200,
    random: () => 1,
    onAccess: (info) => access.push(info),
  });
  return { provider, manager, environment, access };
};

test('each retry and manual reconnect fetch a new ticket without replacing provider', async () => {
  let calls = 0;
  const { provider, manager, access } = setup(async () => ({
    ticket: `ticket-${++calls}`,
    documentInfo: { role: calls === 1 ? 'editor' : 'viewer' },
  }));
  try {
    manager.start();
    await waitUntil(() => provider.tickets.length === 1);
    assert.equal(provider.shouldConnect, false);
    provider.emit('connection-close');
    await waitUntil(() => provider.tickets.length === 2);
    assert.deepEqual(provider.tickets, ['ticket-1', 'ticket-2']);
    assert.equal(access.at(-1).role, 'viewer');
    provider.wsconnected = true;
    provider.emit('status', { status: 'connected' });
    assert.equal(manager.getSnapshot().phase, 'syncing');
    provider.emit('sync', true);
    assert.equal(manager.getSnapshot().phase, 'connected');
    manager.reconnect();
    await waitUntil(() => calls === 3);
  } finally {
    manager.destroy();
  }
});

test('offline pauses retries, online resumes, permanent access errors stop retries', async () => {
  let calls = 0;
  const { provider, manager, environment } = setup(async () => {
    calls++;
    throw { response: { status: 403 } };
  });
  try {
    environment.navigator.onLine = false;
    manager.start();
    assert.equal(manager.getSnapshot().phase, 'offline');
    assert.equal(calls, 0);
    environment.navigator.onLine = true;
    environment.dispatchEvent(new Event('online'));
    await waitUntil(() => manager.getSnapshot().phase === 'blocked');
    assert.equal(calls, 1);
    environment.dispatchEvent(new Event('offline'));
    environment.dispatchEvent(new Event('online'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(calls, 1);
    assert.equal(provider.tickets.length, 0);
  } finally {
    manager.destroy();
  }
});

test('temporary HTTP errors retry, but destroyed or superseded requests cannot open sockets', async () => {
  let calls = 0;
  let resolveLate;
  let signal;
  const { provider, manager } = setup(async (currentSignal) => {
    calls++;
    signal = currentSignal;
    if (calls === 1) throw { response: { status: 503 } };
    return new Promise((resolve) => {
      resolveLate = resolve;
    });
  });
  manager.start();
  await waitUntil(() => calls === 2);
  manager.destroy();
  assert.equal(signal.aborted, true);
  resolveLate({ ticket: 'late-ticket' });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(provider.tickets.length, 0);
  assert.equal(provider.listenerCount('connection-close'), 0);
});

test('a socket that never synchronizes times out and obtains another ticket', async () => {
  let calls = 0;
  const { provider, manager } = setup(async () => ({ ticket: `t-${++calls}` }));
  try {
    manager.start();
    await waitUntil(() => provider.tickets.length === 2);
    assert.equal(calls, 2);
  } finally {
    manager.destroy();
  }
});

test('401 and 404 stop automatic retries instead of repeatedly requesting tickets', async () => {
  for (const status of [401, 404]) {
    let calls = 0;
    const { manager } = setup(async () => {
      calls++;
      throw { response: { status } };
    });
    try {
      manager.start();
      await waitUntil(() => manager.getSnapshot().phase === 'blocked');
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(calls, 1);
      assert.match(
        manager.getSnapshot().message,
        status === 401 ? /đăng nhập/ : /xóa/
      );
    } finally {
      manager.destroy();
    }
  }
});

test('an authorization response from an older attempt cannot overwrite a manual retry', async () => {
  let resolveOld;
  let calls = 0;
  const { provider, manager } = setup(async () => {
    if (++calls === 1)
      return new Promise((resolve) => {
        resolveOld = resolve;
      });
    return { ticket: 'current-ticket' };
  });
  try {
    manager.start();
    manager.reconnect();
    await waitUntil(() => provider.tickets.length === 1);
    resolveOld({ ticket: 'obsolete-ticket' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(provider.tickets, ['current-ticket']);
  } finally {
    manager.destroy();
  }
});

test('server revocation or deletion stops retries immediately', async () => {
  for (const event of [
    { code: 4003, reason: 'access-revoked' },
    { code: 4004, reason: 'document-deleted' },
    { code: 4004, reason: 'tab-deleted' },
  ]) {
    let calls = 0;
    const { provider, manager } = setup(async () => ({
      ticket: `t-${++calls}`,
    }));
    try {
      manager.start();
      await waitUntil(() => provider.tickets.length === 1);
      provider.emit('connection-close', event);
      assert.equal(manager.getSnapshot().phase, 'blocked');
      if (event.reason === 'tab-deleted')
        assert.match(manager.getSnapshot().message, /Tab này đã bị xóa/);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(calls, 1);
      assert.equal(provider.wsconnected, false);
    } finally {
      manager.destroy();
    }
  }
});

test('server role change reauthorizes the existing provider with new permissions', async () => {
  let calls = 0;
  const { provider, manager, access } = setup(async () => ({
    ticket: `t-${++calls}`,
    documentInfo: { isEditable: calls === 1 },
  }));
  try {
    manager.start();
    await waitUntil(() => provider.tickets.length === 1);
    provider.emit('connection-close', { code: 4003, reason: 'role-changed' });
    assert.equal(manager.getSnapshot().phase, 'retrying');
    await waitUntil(() => access.length === 2);
    assert.equal(access.at(-1).isEditable, false);
    assert.deepEqual(provider.tickets, ['t-1', 't-2']);
  } finally {
    manager.destroy();
  }
});
