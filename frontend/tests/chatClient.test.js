import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createChatClient } from '../src/chat/chatClient.js';

const WORKSPACE = 'w1';
const ME = { id: 'u1', name: 'Tôi' };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const waitUntil = async (condition) => {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'timed out');
    await tick();
  }
};
const message = (number, extra = {}) => ({
  id: String(number).padStart(4, '0'),
  workspaceId: WORKSPACE,
  user: { id: 'u2', name: 'Bạn' },
  content: `m${number}`,
  ...extra,
});

// Server giả: lưu tin theo clientId như server thật, trả lời qua ack.
const setup = ({ history = [], options = {} } = {}) => {
  const socket = new EventEmitter();
  socket.connected = false;
  socket.sent = [];
  socket.stored = [...history];
  socket.joinReply = { ok: true };
  socket.answerSends = true;
  socket.emit = (event, payload, ack) => {
    if (event === 'chat:join') {
      ack(socket.joinReply);
    } else if (event === 'chat:send') {
      socket.sent.push(payload);
      if (!socket.answerSends) return;
      if (socket.sendReply) {
        ack(socket.sendReply);
        return;
      }
      let saved = socket.stored.find(
        (item) => item.clientId === payload.clientId
      );
      if (!saved) {
        saved = message(socket.stored.length + 1, {
          user: ME,
          content: payload.content,
          clientId: payload.clientId,
        });
        socket.stored.push(saved);
      }
      ack({ ok: true, message: saved });
    }
  };
  socket.receive = (event, payload) =>
    EventEmitter.prototype.emit.call(socket, event, payload);
  socket.open = () => {
    socket.connected = true;
    socket.receive('connect');
  };
  socket.drop = () => {
    socket.connected = false;
    socket.receive('disconnect', 'transport close');
  };
  socket.connect = () => {};
  socket.disconnect = () => {
    socket.disconnected = true;
    socket.connected = false;
  };

  const requests = [];
  const fetchMessages = async (query) => {
    requests.push(query);
    if (socket.fetchError) throw socket.fetchError;
    const { before, after, limit } = query;
    let list = socket.stored;
    if (before) list = list.filter((item) => item.id < before);
    if (after) list = list.filter((item) => item.id > after);
    const page = after ? list.slice(0, limit) : list.slice(-limit);
    return { messages: page, hasMore: list.length > limit };
  };

  let state;
  let ids = 0;
  const client = createChatClient({
    socket,
    workspaceId: WORKSPACE,
    user: ME,
    fetchMessages,
    onChange: (next) => (state = next),
    createId: () => `client-${++ids}`,
    pageSize: 3,
    ackTimeoutMs: 30,
    ...options,
  });
  const contents = () => state.messages.map((item) => item.content);
  const connected = () => waitUntil(() => state.status === 'connected');
  return {
    socket,
    client,
    requests,
    contents,
    connected,
    state: () => state,
  };
};

test('joins, loads the latest page and pages backwards', async () => {
  const history = [1, 2, 3, 4, 5].map((number) => message(number));
  const { socket, client, contents, connected, state } = setup({ history });
  assert.equal(state().status, 'connecting');

  socket.open();
  await connected();
  assert.deepEqual(contents(), ['m3', 'm4', 'm5']);
  assert.equal(state().hasMore, true);

  await client.loadOlder();
  assert.deepEqual(contents(), ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.equal(state().hasMore, false);
});

test('shows a sent message once, whether the ack or the broadcast wins', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();

  client.send('  chào  ');
  await waitUntil(() => state().messages[0]?.id);
  socket.receive('chat:message', socket.stored[0]);
  socket.receive('chat:message', socket.stored[0]);
  assert.equal(state().messages.length, 1);
  assert.equal(state().messages[0].content, 'chào');

  // Bản phát đến trước ack.
  socket.answerSends = false;
  client.send('hai');
  const saved = message(2, {
    user: ME,
    content: 'hai',
    clientId: socket.sent[1].clientId,
  });
  socket.receive('chat:message', saved);
  assert.deepEqual(
    state().messages.map((item) => item.id),
    ['0001', '0002']
  );
});

test('ignores empty messages and messages from other workspaces', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();
  assert.equal(client.send('   '), false);
  socket.receive('chat:message', message(1, { workspaceId: 'other' }));
  assert.equal(state().messages.length, 0);
});

test('queues messages while offline and sends them once after reconnecting', async () => {
  const { socket, client, connected, contents, state } = setup();
  socket.open();
  await connected();
  socket.drop();
  assert.equal(state().status, 'offline');

  client.send('một');
  client.send('hai');
  assert.equal(socket.sent.length, 0);
  assert.deepEqual(
    state().messages.map((item) => item.status),
    ['sending', 'sending']
  );

  socket.open();
  await waitUntil(() => state().messages.every((item) => item.id));
  assert.deepEqual(contents(), ['một', 'hai']);
  assert.equal(socket.stored.length, 2);
});

test('resends with the same clientId when the connection drops before the ack', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();

  socket.answerSends = false;
  client.send('có thể đã lưu');
  socket.drop();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(state().messages[0].status, 'sending');

  socket.answerSends = true;
  socket.open();
  await waitUntil(() => state().messages[0].id);
  assert.equal(socket.sent.length, 2);
  assert.equal(socket.sent[0].clientId, socket.sent[1].clientId);
  assert.equal(state().messages.length, 1);
});

test('marks a message failed on timeout or rejection and can retry it', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();

  socket.answerSends = false;
  client.send('chậm');
  await waitUntil(() => state().messages[0].status === 'failed');

  socket.answerSends = true;
  socket.sendReply = { ok: false, code: 'rate-limited', message: 'Quá nhanh' };
  client.retry(state().messages[0].clientId);
  await waitUntil(() => state().messages[0].error === 'Quá nhanh');

  socket.sendReply = null;
  client.retry(state().messages[0].clientId);
  await waitUntil(() => state().messages[0].id);
  assert.equal(new Set(socket.sent.map((item) => item.clientId)).size, 1);

  socket.answerSends = false;
  client.send('bỏ');
  await waitUntil(() => state().messages[1].status === 'failed');
  client.discard(state().messages[1].clientId);
  assert.equal(state().messages.length, 1);
});

test('fetches missed messages after reconnecting', async () => {
  const history = [1, 2, 3].map((number) => message(number));
  const { socket, connected, contents, requests } = setup({ history });
  socket.open();
  await connected();

  socket.drop();
  socket.stored.push(...[4, 5, 6, 7].map((number) => message(number)));
  socket.open();
  await connected();
  assert.deepEqual(contents(), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']);
  assert.deepEqual(
    requests.slice(1).map((query) => query.after),
    ['0003', '0006']
  );
});

test('falls back to the latest page when too much was missed', async () => {
  const { socket, connected, contents, state } = setup({
    history: [message(1)],
    options: { maxCatchUpPages: 1 },
  });
  socket.open();
  await connected();
  socket.drop();
  socket.stored.push(...[2, 3, 4, 5, 6].map((number) => message(number)));
  socket.open();
  await connected();
  assert.deepEqual(contents(), ['m4', 'm5', 'm6']);
  assert.equal(state().hasMore, true);
});

test('stops for good when access is revoked', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();
  socket.answerSends = false;
  client.send('đang gửi');

  socket.receive('chat:revoked', { workspaceId: 'other' });
  assert.equal(state().status, 'connected');
  socket.receive('chat:revoked', { workspaceId: WORKSPACE });
  assert.equal(state().status, 'revoked');
  assert.equal(socket.disconnected, true);
  assert.equal(state().messages[0].status, 'failed');

  assert.equal(client.send('nữa'), false);
  socket.receive('chat:message', message(9));
  socket.receive('disconnect');
  socket.open();
  await tick();
  assert.equal(state().status, 'revoked');
  assert.equal(state().messages.length, 1);
});

test('treats a forbidden join, send or history request as revoked', async () => {
  const join = setup();
  join.socket.joinReply = { ok: false, code: 'forbidden', message: 'Cấm' };
  join.socket.open();
  await waitUntil(() => join.state().status === 'revoked');
  assert.equal(join.state().error, 'Cấm');

  const send = setup();
  send.socket.open();
  await send.connected();
  send.socket.sendReply = { ok: false, code: 'forbidden' };
  send.client.send('x');
  await waitUntil(() => send.state().status === 'revoked');

  const history = setup();
  history.socket.fetchError = { response: { status: 403, data: {} } };
  history.socket.open();
  await waitUntil(() => history.state().status === 'revoked');
});

test('stays usable when history cannot be loaded', async () => {
  const { socket, client, connected, state } = setup();
  socket.fetchError = new Error('network');
  socket.open();
  await connected();
  assert.match(state().error, /lịch sử/);
  socket.fetchError = null;
  client.send('vẫn gửi được');
  await waitUntil(() => state().messages[0]?.id);
});

test('stops retrying when the login token is rejected', async () => {
  const { socket, state } = setup();
  socket.receive('connect_error', new Error('xhr poll error'));
  assert.equal(state().status, 'connecting');
  socket.receive('connect_error', new Error('unauthorized'));
  assert.equal(state().status, 'unauthorized');
  assert.equal(socket.disconnected, true);
});

test('destroy detaches from the socket', async () => {
  const { socket, client, connected, state } = setup();
  socket.open();
  await connected();
  client.destroy();
  socket.receive('chat:message', message(1));
  assert.equal(state().messages.length, 0);
  assert.equal(socket.listenerCount('chat:message'), 0);
  assert.equal(socket.disconnected, true);
});

test('server session revocation stops pending sends and detaches its listener on destroy', async () => {
  const { socket, client, state, connected } = setup();
  socket.open();
  await connected();
  socket.receive('auth:revoked');
  assert.equal(state().status, 'unauthorized');
  assert.equal(socket.disconnected, true);
  assert.equal(client.send('must not send'), false);
  client.destroy();
  assert.equal(socket.listenerCount('auth:revoked'), 0);
});
