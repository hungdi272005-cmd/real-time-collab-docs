import { jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import {
  createBatchedReader,
  guardRealtimeMessages,
  drainRealtimeMessages,
} from '../src/services/realtimeAuthorization.js';

const setup = (authorize, options = {}) => {
  const socket = new EventEmitter();
  socket.readyState = 1;
  socket.close = jest.fn((code, reason) => {
    socket.readyState = 3;
    socket.emit('close', code, reason);
  });
  const handle = jest.fn();
  guardRealtimeMessages(socket, handle, {
    authorize,
    role: 'editor',
    checkIntervalMs: 10,
    timeoutMs: 40,
    ...options,
  });
  return { socket, handle };
};
const waitUntil = async (condition) => {
  const end = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > end) throw new Error('Permission guard timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

test('checks queued frames in order and never applies a frame after revocation', async () => {
  let resolveFirst;
  const authorize = jest
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    )
    .mockResolvedValue({ reason: 'access-revoked' });
  const { socket, handle } = setup(authorize, { checkIntervalMs: 10000 });
  socket.emit('message', 'first');
  socket.emit('message', 'second');
  await waitUntil(() => authorize.mock.calls.length === 1);
  expect(handle).not.toHaveBeenCalled();
  resolveFirst({ role: 'editor' });
  await waitUntil(() => socket.readyState === 3);
  expect(handle.mock.calls).toEqual([['first']]);
  expect(socket.close).toHaveBeenCalledWith(4003, 'access-revoked');
});

test.each([
  [{ role: 'viewer' }, 4003, 'role-changed'],
  [{ reason: 'access-revoked' }, 4003, 'access-revoked'],
  [{ reason: 'document-deleted' }, 4004, 'document-deleted'],
])(
  'closes idle sockets when permissions change: %j',
  async (access, code, reason) => {
    const { socket, handle } = setup(async () => access);
    await waitUntil(() => socket.readyState === 3);
    expect(socket.close).toHaveBeenCalledWith(code, reason);
    expect(handle).not.toHaveBeenCalled();
    expect(socket.listenerCount('message')).toBe(0);
  }
);

test.each(['error', 'timeout'])(
  'fails closed on permission lookup %s',
  async (failure) => {
    const { socket, handle } = setup(() =>
      failure === 'error'
        ? Promise.reject(new Error('DB unavailable'))
        : new Promise(() => {})
    );
    socket.emit('message', 'unverified edit');
    await waitUntil(() => socket.readyState === 3);
    expect(handle).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledWith(
      1013,
      'authorization-unavailable'
    );
  }
);

test('bounded queue disconnects a flooding client', async () => {
  const { socket, handle } = setup(() => new Promise(() => {}), {
    maxPending: 2,
  });
  socket.emit('message', 'one');
  socket.emit('message', 'two');
  socket.emit('message', 'overflow');
  await drainRealtimeMessages(socket);
  expect(socket.close).toHaveBeenCalledWith(1013, 'too-many-pending-messages');
  expect(handle).not.toHaveBeenCalled();
});

test('shutdown drains accepted frames and stops accepting new frames', async () => {
  let resolveCheck;
  const { socket, handle } = setup(
    () =>
      new Promise((resolve) => {
        resolveCheck = resolve;
      }),
    { checkIntervalMs: 10000 }
  );
  socket.emit('message', 'accepted edit');
  await waitUntil(() => Boolean(resolveCheck));
  const drain = drainRealtimeMessages(socket);
  socket.emit('message', 'too late');
  resolveCheck({ role: 'editor' });
  await drain;
  expect(handle.mock.calls).toEqual([['accepted edit']]);
  socket.close(1000, 'done');
});

describe('createBatchedReader', () => {
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  test('answers callers from the same moment with one read', async () => {
    const load = jest.fn(
      async (keys) => new Map(keys.map((key) => [key, key.toUpperCase()]))
    );
    const read = createBatchedReader(load);

    const results = await Promise.all([read('a'), read('b'), read('a')]);

    expect(results).toEqual(['A', 'B', 'A']);
    expect(load.mock.calls).toEqual([[['a', 'b']]]);
    expect(await read('missing-from-result')).toBe('MISSING-FROM-RESULT');
  });

  test('never answers a caller from a read that started before it asked', async () => {
    const reads = [deferred(), deferred()];
    const load = jest.fn(() => reads[load.mock.calls.length - 1].promise);
    const read = createBatchedReader(load);

    const early = read('member');
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);

    // Access is revoked while the first read is in flight; these callers ask
    // after that read started, so they must wait for a newer one.
    const late = Promise.all([read('member'), read('other')]);
    reads[0].resolve(new Map([['member', 'editor']]));
    expect(await early).toBe('editor');

    await Promise.resolve();
    expect(load.mock.calls[1]).toEqual([['member', 'other']]);
    reads[1].resolve(new Map([['other', 'viewer']]));
    expect(await late).toEqual([undefined, 'viewer']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  test('a failed read rejects only its own callers', async () => {
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('DB unavailable'))
      .mockResolvedValue(new Map([['key', 'value']]));
    const read = createBatchedReader(load);

    await expect(read('key')).rejects.toThrow('DB unavailable');
    expect(await read('key')).toBe('value');
  });
});
