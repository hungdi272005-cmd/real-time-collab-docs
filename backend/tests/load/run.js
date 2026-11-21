import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Document from '../../src/models/Document.js';
import DocumentState from '../../src/models/DocumentState.js';
import DocumentUpdate from '../../src/models/DocumentUpdate.js';
import Workspace from '../../src/models/Workspace.js';
import User from '../../src/models/User.js';
import WorkspaceMember from '../../src/models/WorkspaceMember.js';
import { readConfig, validateLoadUri, summarize } from './config.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { WebSocket } = require('ws');
const { readVarString } = require('lib0/decoding');
const { yDocToProsemirrorJSON } = require('y-prosemirror');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const config = readConfig(process.argv.slice(2));
if (config.help) {
  console.log(
    'npm run test:load -- --clients 10 --writers 7 --documents 1 --duration 10 --interval 500 --initial-chars 20000 --ramp-ms 100 --timeout 30000 --max-sync-ms 2000 --max-save-ms 3000 [--output report.json]'
  );
  process.exit(0);
}
const uri = validateLoadUri(
  process.env.LOAD_MONGODB_URI || 'mongodb://127.0.0.1:27017/collab_load_test'
);
const report = {
  startedAt: new Date().toISOString(),
  config,
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: os.cpus()[0]?.model,
    logicalCpus: os.cpus().length,
    totalMemoryGiB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
  },
  passed: false,
  errors: [],
};
const workspaceId = new mongoose.Types.ObjectId();
const userIds = Array.from(
  { length: config.clients },
  () => new mongoose.Types.ObjectId()
);
const documents = [];
const clients = [];
const operations = new Map();
const sequences = Array(config.writers).fill(0);
const connectionTimes = [];
const propagationTimes = [];
const saveTimes = [];
const resources = [];
// y-websocket registers one process-exit listener per provider in Node.
// These are intentional simulated clients, and provider.destroy removes them.
const previousMaxListeners = process.getMaxListeners();
process.setMaxListeners(
  Math.max(previousMaxListeners, config.clients + config.documents + 10)
);
const secret = randomBytes(32).toString('hex');
let child;
let port;
let measuring = false;
let intentionalStop = false;
let writerTimer;
let serverOutput = '';
let interrupted = false;
const interrupt = () => {
  interrupted = true;
};
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
const waitUntil = async (condition, label, timeout = config.timeout) => {
  const deadline = performance.now() + timeout;
  while (!(await condition())) {
    if (interrupted) throw new Error('Load test interrupted');
    if (child?.exitCode !== null && child?.signalCode === null)
      throw new Error('Load server exited unexpectedly');
    if (performance.now() > deadline) throw new Error(`Timed out: ${label}`);
    await sleep(10);
  }
};
const startServer = async () => {
  const reservation = net.createServer();
  reservation.listen(port || 0, '127.0.0.1');
  await once(reservation, 'listening');
  port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  serverOutput = '';
  child = fork(
    fileURLToPath(new URL('./server.fixture.js', import.meta.url)),
    [],
    {
      env: {
        ...process.env,
        JWT_SECRET: secret,
        MONGODB_URI: uri,
        HOST: '127.0.0.1',
        PORT: String(port),
      },
      silent: true,
      execArgv: [],
    }
  );
  child.stdout.on('data', (data) => {
    serverOutput = (serverOutput + data.toString()).slice(-16000);
  });
  child.stderr.on('data', (data) => {
    serverOutput = (serverOutput + data.toString()).slice(-16000);
  });
  child.on('message', (message) => {
    if (measuring && message.type === 'metrics') resources.push(message);
  });
  await waitUntil(
    () => serverOutput.includes('Unified API/chat/Yjs server listening'),
    'server startup'
  );
};
const stopServer = async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = once(child, 'exit');
    child.kill('SIGKILL');
    await stopped;
  }
};
const connect = async (index, recovery = false) => {
  const started = performance.now();
  const room = index % config.documents;
  const doc = new Y.Doc();
  const ticket = jwt.sign(
    {
      purpose: 'yjs-connect',
      workspaceId: String(workspaceId),
      documentId: String(documents[room]._id),
      role: index < config.writers ? 'editor' : 'viewer',
    },
    secret,
    {
      subject: String(userIds[index]),
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: '60s',
    }
  );
  const provider = new WebsocketProvider(
    `ws://127.0.0.1:${port}/yjs`,
    `document:${documents[room]._id}`,
    doc,
    {
      connect: false,
      disableBc: true,
      maxBackoffTime: 50,
      WebSocketPolyfill: WebSocket,
      params: { ticket },
    }
  );
  const client = { index, room, doc, provider, checkpoint: null };
  clients.push(client);
  doc.getXmlFragment('prosemirror').observeDeep((events) => {
    if (!measuring || recovery) return;
    for (const event of events) {
      if (!(event.target instanceof Y.XmlText)) continue;
      for (const delta of event.delta) {
        if (typeof delta.insert !== 'string') continue;
        for (const match of delta.insert.matchAll(/\[(\d+):(\d+)\]/g)) {
          const operation = operations.get(`${match[1]}:${match[2]}`);
          if (!operation || operation.room !== room || operation.completed)
            continue;
          operation.seen.add(index);
          if (operation.seen.size === operation.recipients) {
            operation.completed = true;
            propagationTimes.push(performance.now() - operation.started);
          }
        }
      }
    }
  });
  provider.messageHandlers[4] = (_encoder, decoder) => {
    const status = JSON.parse(readVarString(decoder));
    if (status.status !== 'saved') {
      report.errors.push(`Persistence error on client ${index}`);
      return;
    }
    client.checkpoint = Y.decodeSnapshot(
      Buffer.from(status.checkpoint, 'base64')
    );
    if (!measuring || recovery) return;
    for (const operation of operations.values()) {
      if (
        operation.author !== index ||
        operation.acknowledged ||
        !operation.clock
      )
        continue;
      if ((client.checkpoint.sv.get(doc.clientID) || 0) >= operation.clock) {
        operation.acknowledged = true;
        saveTimes.push(performance.now() - operation.started);
      }
    }
  };
  provider.on('connection-close', (event) => {
    if (!intentionalStop)
      report.errors.push(
        `Client ${index} disconnected (${event?.code || 'no code'})`
      );
  });
  provider.on('connection-error', () => {
    if (!intentionalStop)
      report.errors.push(`Client ${index} connection error`);
  });
  provider.connect();
  // Do not hide overload behind automatic retries with the same ticket.
  provider.shouldConnect = false;
  await waitUntil(
    () => provider.synced && client.checkpoint,
    `client ${index} sync`
  );
  if (!recovery) connectionTimes.push(performance.now() - started);
  return client;
};
const json = (client) => yDocToProsemirrorJSON(client.doc, 'prosemirror');
const isSaved = (client) =>
  client.checkpoint &&
  Y.equalSnapshots(client.checkpoint, Y.snapshot(client.doc));
const edit = () => {
  for (let index = 0; index < config.writers; index++) {
    const client = clients[index];
    if (!client.provider.wsconnected) continue;
    const sequence = ++sequences[index];
    const operation = {
      author: index,
      room: client.room,
      started: performance.now(),
      seen: new Set(),
      recipients: clients.filter((item) => item.room === client.room).length,
      clock: null,
      completed: false,
      acknowledged: false,
    };
    operations.set(`${index}:${sequence}`, operation);
    const text = client.doc
      .getXmlFragment('prosemirror')
      .get(index + 1)
      .get(0);
    text.insert(text.length, `[${index}:${sequence}]`);
    operation.clock = Y.decodeStateVector(Y.encodeStateVector(client.doc)).get(
      client.doc.clientID
    );
  }
};

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  report.environment.mongodb = (
    await mongoose.connection.db.admin().serverInfo()
  ).version;
  await Promise.all([
    Document.init(),
    DocumentState.init(),
    DocumentUpdate.init(),
    WorkspaceMember.init(),
  ]);
  await Workspace.create({
    _id: workspaceId,
    name: 'Realtime load test',
    ownerId: userIds[0],
  });
  await User.insertMany(
    userIds.map((id) => ({
      _id: id,
      name: 'Load test',
      email: `${id}@test.invalid`,
    }))
  );
  await WorkspaceMember.insertMany(
    userIds.map((userId, index) => ({
      workspaceId,
      userId,
      role: index < config.writers ? 'editor' : 'viewer',
    }))
  );
  for (let room = 0; room < config.documents; room++) {
    documents.push(
      await Document.create({
        workspaceId,
        createdBy: userIds[0],
        title: `Load test ${room}`,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: config['initial-chars']
                ? [{ type: 'text', text: 'x'.repeat(config['initial-chars']) }]
                : [],
            },
            ...userIds.map(() => ({
              type: 'paragraph',
              content: [{ type: 'text', text: ' ' }],
            })),
          ],
        },
      })
    );
  }
  await startServer();
  console.log(
    `Connecting ${config.clients} clients (${config.writers} writers, ${config.documents} documents)...`
  );
  const connections = [];
  for (let index = 0; index < config.clients; index++) {
    const connection = connect(index);
    // Attach rejection immediately while later clients are still ramping up.
    connection.catch(() => {});
    connections.push(connection);
    await sleep(config['ramp-ms']);
  }
  await Promise.all(connections);
  measuring = true;
  const workloadStarted = performance.now();
  console.log(
    `Editing for ${config.duration}s at ${config.interval}ms/writer...`
  );
  edit();
  writerTimer = setInterval(edit, config.interval);
  await waitUntil(
    () => performance.now() - workloadStarted >= config.duration * 1000,
    'workload duration',
    config.duration * 1000 + config.timeout
  );
  clearInterval(writerTimer);
  report.workloadElapsedMs = performance.now() - workloadStarted;
  await waitUntil(
    () =>
      propagationTimes.length === operations.size &&
      saveTimes.length === operations.size &&
      clients.every(isSaved),
    'all edits replicated and saved'
  );
  for (let room = 0; room < config.documents; room++) {
    const members = clients.filter((client) => client.room === room);
    const expected = json(members[0]);
    for (const client of members)
      assert.deepEqual(json(client), expected, 'Clients diverged');
    for (let index = room; index < config.writers; index += config.documents) {
      const text = members[0].doc
        .getXmlFragment('prosemirror')
        .get(index + 1)
        .get(0)
        .toString();
      const expectedText =
        ' ' +
        Array.from(
          { length: sequences[index] },
          (_value, sequence) => `[${index}:${sequence + 1}]`
        ).join('');
      assert.equal(text, expectedText, 'Missing or duplicated edits');
    }
  }
  report.converged = true;
  report.operations = operations.size;
  report.actualOperationsPerSecond =
    operations.size / (report.workloadElapsedMs / 1000);
  report.initialSyncMs = summarize(connectionTimes);
  report.allRecipientsSyncMs = summarize(propagationTimes);
  report.saveAckMs = summarize(saveTimes);
  report.server = {
    sampleCount: resources.length,
    peakRssMiB: Math.round(
      Math.max(0, ...resources.map((s) => s.rssBytes)) / 1024 ** 2
    ),
    peakHeapMiB: Math.round(
      Math.max(0, ...resources.map((s) => s.heapBytes)) / 1024 ** 2
    ),
    cpuPercent: summarize(resources.map((s) => s.cpuPercent)),
    eventLoopP95Ms: summarize(resources.map((s) => s.eventLoopP95Ms)),
  };
  report.loadGeneratorRssMiB = Math.round(
    process.memoryUsage().rss / 1024 ** 2
  );
  measuring = false;
  intentionalStop = true;
  const expectedByRoom = documents.map((_document, room) =>
    json(clients.find((client) => client.room === room))
  );
  console.log(
    'All edits saved. Killing and restarting isolated server to verify recovery...'
  );
  await stopServer();
  clients.forEach(({ provider }) => provider.destroy());
  await startServer();
  for (let room = 0; room < config.documents; room++) {
    const recovered = await connect(room, true);
    assert.deepEqual(
      json(recovered),
      expectedByRoom[room],
      'Recovered content differs'
    );
    await waitUntil(() => isSaved(recovered), 'recovery save acknowledgement');
  }
  report.recoveredAfterKill = true;
  report.checks = {
    noConnectionOrPersistenceErrors: report.errors.length === 0,
    syncP95WithinBudget:
      report.allRecipientsSyncMs.p95 <= config['max-sync-ms'],
    saveP95WithinBudget: report.saveAckMs.p95 <= config['max-save-ms'],
    converged: report.converged,
    recoveredAfterKill: report.recoveredAfterKill,
  };
  report.passed = Object.values(report.checks).every(Boolean);
  if (!report.checks.syncP95WithinBudget)
    report.errors.push(`Sync p95 exceeded ${config['max-sync-ms']} ms`);
  if (!report.checks.saveP95WithinBudget)
    report.errors.push(`Save p95 exceeded ${config['max-save-ms']} ms`);
} catch (error) {
  report.errors.push(error.message);
  report.serverLogTail = serverOutput.slice(-4000);
} finally {
  clearInterval(writerTimer);
  measuring = false;
  intentionalStop = true;
  report.operations = operations.size;
  report.completedReplication = propagationTimes.length;
  report.completedSaveAcknowledgements = saveTimes.length;
  report.initialSyncMs = summarize(connectionTimes);
  report.allRecipientsSyncMs = summarize(propagationTimes);
  report.saveAckMs = summarize(saveTimes);
  if (!report.server)
    report.server = {
      sampleCount: resources.length,
      peakRssMiB: Math.round(
        Math.max(0, ...resources.map((s) => s.rssBytes)) / 1024 ** 2
      ),
      peakHeapMiB: Math.round(
        Math.max(0, ...resources.map((s) => s.heapBytes)) / 1024 ** 2
      ),
      cpuPercent: summarize(resources.map((s) => s.cpuPercent)),
      eventLoopP95Ms: summarize(resources.map((s) => s.eventLoopP95Ms)),
    };
  clients.forEach(({ provider, doc }) => {
    provider.destroy();
    doc.destroy();
  });
  await stopServer();
  if (mongoose.connection.readyState === 1) {
    const ids = documents.map((document) => document._id);
    await Promise.all([
      Document.deleteMany({ workspaceId }),
      DocumentState.deleteMany({ documentId: { $in: ids } }),
      DocumentUpdate.deleteMany({ documentId: { $in: ids } }),
      WorkspaceMember.deleteMany({ workspaceId }),
      Workspace.deleteOne({ _id: workspaceId }),
    ]);
  }
  await mongoose.disconnect();
  report.finishedAt = new Date().toISOString();
  const output = config.output
    ? path.resolve(config.output)
    : fileURLToPath(
        new URL(
          `../../test-results/realtime-load/${Date.now()}-${config.clients}-clients.json`,
          import.meta.url
        )
      );
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  console.log(`Report: ${output}`);
  if (!report.passed) process.exitCode = 1;
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
  process.setMaxListeners(previousMaxListeners);
}
