import test from 'node:test';
import assert from 'node:assert/strict';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {
  MESSAGE_SAVE_STATUS,
  installSaveStatusHandler,
  keepTicketFresh,
  reconnectDelay,
} from '../src/yjs/ticketedConnection.js';

const createFakeProvider = () => {
  const listeners = new Map();
  const provider = {
    params: {},
    ws: null,
    wsconnected: false,
    wsconnecting: false,
    shouldConnect: false,
    connectedWith: [],
    messageHandlers: [],
    on: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]),
    off: (name, fn) =>
      listeners.set(
        name,
        (listeners.get(name) || []).filter((item) => item !== fn)
      ),
    emit: (name, args) =>
      (listeners.get(name) || []).forEach((fn) => fn(...args)),
    connect: () => {
      provider.shouldConnect = true;
      provider.connectedWith.push(provider.params.ticket);
    },
    // Mô phỏng y-websocket: socket đóng rồi tự lên lịch kết nối lại.
    close: () => provider.emit('connection-close', [null, provider]),
  };
  return provider;
};

const createScheduler = () => {
  const queue = [];
  return {
    delays: [],
    schedule(fn, ms) {
      this.delays.push(ms);
      queue.push(fn);
      return queue.length;
    },
    cancel: () => {},
    async runNext() {
      const fn = queue.shift();
      await fn();
    },
    get size() {
      return queue.length;
    },
  };
};

const httpError = (status) =>
  Object.assign(new Error('HTTP'), { response: { status } });

test('reconnects with a freshly issued ticket instead of the expired one', async () => {
  const provider = createFakeProvider();
  const scheduler = createScheduler();
  let issued = 0;
  const tickets = [];
  const connection = keepTicketFresh(provider, {
    fetchTicket: async () => ({
      ticket: `ticket-${++issued}`,
      isEditable: true,
    }),
    onTicket: (ticket) => tickets.push(ticket),
    schedule: scheduler.schedule.bind(scheduler),
    cancel: scheduler.cancel,
  });

  connection.start({ ticket: 'initial' });
  provider.emit('status', [{ status: 'connected' }]);
  provider.wsconnected = true;
  provider.close();

  assert.equal(
    provider.shouldConnect,
    false,
    'stale-ticket retry must be blocked'
  );
  await scheduler.runNext();
  assert.deepEqual(provider.connectedWith, ['initial', 'ticket-1']);
  assert.equal(tickets.length, 1);
});

test('backs off while the ticket request keeps failing and stops on lost access', async () => {
  const provider = createFakeProvider();
  const scheduler = createScheduler();
  const responses = [httpError(503), new Error('offline'), httpError(403)];
  let fatal = null;
  const connection = keepTicketFresh(provider, {
    fetchTicket: async () => {
      throw responses.shift();
    },
    onFatal: (error) => {
      fatal = error;
    },
    schedule: scheduler.schedule.bind(scheduler),
    cancel: scheduler.cancel,
  });

  connection.start({ ticket: 'initial' });
  // Lần thử đầu bị server từ chối (socket chưa từng mở).
  provider.close();
  await scheduler.runNext();
  await scheduler.runNext();
  await scheduler.runNext();

  assert.deepEqual(scheduler.delays, [500, 1000, 2000]);
  assert.equal(fatal.response.status, 403);
  assert.equal(scheduler.size, 0, 'no retry after access is revoked');
  provider.close();
  assert.equal(scheduler.size, 0);
});

test('reconnectNow skips the backoff wait', async () => {
  const provider = createFakeProvider();
  const scheduler = createScheduler();
  const connection = keepTicketFresh(provider, {
    fetchTicket: async () => {
      throw new Error('offline');
    },
    schedule: scheduler.schedule.bind(scheduler),
    cancel: scheduler.cancel,
  });
  connection.start({ ticket: 'initial' });
  provider.close();
  await scheduler.runNext();
  provider.close();
  connection.reconnectNow();
  assert.equal(scheduler.delays.at(-1), 0);
  connection.stop();
});

test('reconnect delay grows exponentially and is capped', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 10].map(reconnectDelay),
    [0, 500, 1000, 2000, 10000]
  );
});

test('save status messages from the server become provider events', () => {
  const provider = createFakeProvider();
  installSaveStatusHandler(provider);
  const received = [];
  provider.on('save-status', (status) => received.push(status));

  for (const code of [1, 0, 7]) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SAVE_STATUS);
    encoding.writeVarUint(encoder, code);
    const decoder = decoding.createDecoder(encoding.toUint8Array(encoder));
    const type = decoding.readVarUint(decoder);
    provider.messageHandlers[type](encoding.createEncoder(), decoder, provider);
  }

  assert.deepEqual(received, ['error', 'saved', 'error']);
});

test('onTicket can veto the reconnect, e.g. after a downgrade needs a reload', async () => {
  const provider = createFakeProvider();
  const scheduler = createScheduler();
  const connection = keepTicketFresh(provider, {
    fetchTicket: async () => ({ ticket: 'fresh', isEditable: false }),
    onTicket: () => false,
    schedule: scheduler.schedule.bind(scheduler),
    cancel: scheduler.cancel,
  });
  connection.start({ ticket: 'initial' });
  provider.wsconnected = true;
  provider.close();
  await scheduler.runNext();

  assert.deepEqual(provider.connectedWith, ['initial']);
  provider.wsconnected = false;
  provider.close();
  assert.equal(scheduler.size, 0, 'stopped connection must not retry');
});
