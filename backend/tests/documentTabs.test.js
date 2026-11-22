import { jest } from '@jest/globals';
import { createRequire } from 'node:module';
import path from 'node:path';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import Activity from '../src/models/Activity.js';
import Comment from '../src/models/Comment.js';
import Document from '../src/models/Document.js';
import DocumentState from '../src/models/DocumentState.js';
import DocumentTab from '../src/models/DocumentTab.js';
import DocumentUpdate from '../src/models/DocumentUpdate.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import { migrateDocumentTabs } from '../src/migrations/documentTabs.js';
import { createDocumentPersistence } from '../src/services/documentPersistence.js';
import { getRealtimeAccess } from '../src/services/realtimeAuthorization.js';
import {
  realtimeEvents,
  TABS_CHANGED,
} from '../src/services/realtimeEvents.js';
import { parseRoomName } from '../src/socket/yjsGateway.js';
import {
  DIGITS,
  isValidOrderKey,
  keyBetween,
} from '../src/utils/fractionalIndex.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { prosemirrorJSONToYDoc } = require('y-prosemirror');
const { editorSchema } = await import('../src/utils/editorSchema.js');

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');

let mongo;
let workspace;
let users;
let tokens;

const call = (method, url, role = 'owner') =>
  request(app)[method](url).set('Authorization', `Bearer ${tokens[role]}`);
const documentsUrl = () => `/api/workspaces/${workspace._id}/documents`;
const tabsUrl = (documentId) => `${documentsUrl()}/${documentId}/tabs`;
const createDocument = async (title = 'Tabbed document') => {
  const response = await call('post', documentsUrl()).send({ title });
  expect(response.status).toBe(201);
  return response.body.document;
};
const createTab = async (documentId, title, role = 'owner') => {
  const response = await call('post', tabsUrl(documentId), role).send({
    title,
  });
  expect(response.status).toBe(201);
  return response.body.tab;
};
const listTabs = async (documentId, role = 'owner') => {
  const response = await call('get', tabsUrl(documentId), role);
  expect(response.status).toBe(200);
  return response.body.tabs;
};
const paragraph = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const updateFor = (text) => {
  const ydoc = prosemirrorJSONToYDoc(
    editorSchema,
    paragraph(text),
    'prosemirror'
  );
  try {
    return Buffer.from(Y.encodeStateAsUpdate(ydoc));
  } finally {
    ydoc.destroy();
  }
};
const validComment = {
  body: 'Review',
  quote: 'Hello',
  anchor: {
    from: { tname: 'prosemirror', assoc: 0 },
    to: { tname: 'prosemirror', assoc: 0 },
  },
};

beforeAll(async () => {
  process.env.JWT_SECRET = 'document-tabs-test';
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }
});

beforeEach(async () => {
  await Promise.all(
    [
      Activity,
      Comment,
      Document,
      DocumentState,
      DocumentTab,
      DocumentUpdate,
      User,
      Workspace,
      WorkspaceMember,
    ].map((model) => model.deleteMany({}))
  );
  users = {};
  tokens = {};
  for (const role of ['owner', 'editor', 'viewer', 'outsider']) {
    users[role] = await User.create({
      name: role,
      email: `${new mongoose.Types.ObjectId()}@example.com`,
      passwordHash: 'test',
    });
    tokens[role] = jwt.sign(
      { userId: String(users[role]._id) },
      process.env.JWT_SECRET
    );
  }
  workspace = await Workspace.create({
    name: 'Workspace',
    ownerId: users.owner._id,
  });
  await WorkspaceMember.insertMany(
    ['owner', 'editor', 'viewer'].map((role) => ({
      workspaceId: workspace._id,
      userId: users[role]._id,
      role,
    }))
  );
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

describe('fractional order keys', () => {
  test('always produce a key strictly between the bounds', () => {
    let keys = [keyBetween()];
    // Chèn lặp lại ở đầu, cuối và giữa: thứ tự chuỗi phải giữ nguyên.
    for (let index = 0; index < 300; index += 1) {
      const position = index % 3;
      if (position === 0) keys.unshift(keyBetween(null, keys[0]));
      else if (position === 1) keys.push(keyBetween(keys.at(-1), null));
      else {
        const middle = Math.floor(keys.length / 2);
        keys.splice(middle, 0, keyBetween(keys[middle - 1], keys[middle]));
      }
    }
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every(isValidOrderKey)).toBe(true);
    expect(keyBetween('1', '2')).toBe('1V');
    expect(() => keyBetween('b', 'a')).toThrow();
    expect(() => keyBetween('a0', null)).toThrow();
    expect([...DIGITS].sort().join('')).toBe(DIGITS);
  });
});

describe('Document tab API', () => {
  test('a new document starts with a default tab that reuses its id', async () => {
    const document = await createDocument();
    expect(document.tabCount).toBe(1);
    const tabs = await listTabs(document._id, 'viewer');
    expect(tabs).toEqual([
      expect.objectContaining({
        _id: document._id,
        documentId: document._id,
        title: 'Tab 1',
        isDefault: true,
      }),
    ]);
    const opened = await call('get', `${documentsUrl()}/${document._id}`);
    expect(opened.body.tabs).toHaveLength(1);
  });

  test('editors create, rename, reorder and soft-delete tabs', async () => {
    const document = await createDocument();
    const second = await createTab(document._id, '  Phụ lục  ', 'editor');
    const third = await createTab(document._id, undefined, 'editor');
    expect(second.title).toBe('Phụ lục');
    expect(third.title).toBe('Tab 3');
    expect((await listTabs(document._id)).map((tab) => tab._id)).toEqual([
      document._id,
      second._id,
      third._id,
    ]);

    const renamed = await call(
      'patch',
      `${tabsUrl(document._id)}/${second._id}`,
      'editor'
    ).send({ title: 'Ngân sách' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.tab.title).toBe('Ngân sách');

    const toFront = await call(
      'post',
      `${tabsUrl(document._id)}/${third._id}/move`,
      'editor'
    ).send({ afterTabId: null });
    expect(toFront.status).toBe(200);
    const between = await call(
      'post',
      `${tabsUrl(document._id)}/${second._id}/move`
    ).send({ afterTabId: third._id });
    expect(between.status).toBe(200);
    expect((await listTabs(document._id)).map((tab) => tab.title)).toEqual([
      'Tab 3',
      'Ngân sách',
      'Tab 1',
    ]);

    const removed = await call(
      'delete',
      `${tabsUrl(document._id)}/${second._id}`,
      'editor'
    );
    expect(removed.status).toBe(200);
    expect((await listTabs(document._id)).map((tab) => tab._id)).toEqual([
      third._id,
      document._id,
    ]);
    // Xóa mềm: bản ghi vẫn còn để khôi phục sau này.
    const stored = await DocumentTab.findById(second._id);
    expect(stored.isDeleted).toBe(true);
    expect(String(stored.deletedBy)).toBe(String(users.editor._id));
    expect((await Document.findById(document._id)).tabCount).toBe(2);
    expect(
      (await Activity.find({ documentId: document._id }).sort({ _id: 1 })).map(
        (activity) => activity.action
      )
    ).toEqual(['CREATED_TAB', 'CREATED_TAB', 'RENAMED_TAB', 'DELETED_TAB']);

    const missing = await call(
      'patch',
      `${tabsUrl(document._id)}/${second._id}`
    ).send({ title: 'Again' });
    expect(missing.status).toBe(404);
  });

  test('viewers and outsiders cannot change tabs; invalid input is rejected', async () => {
    const document = await createDocument();
    expect(
      (await call('post', tabsUrl(document._id), 'viewer').send({})).status
    ).toBe(403);
    expect(
      (
        await call(
          'delete',
          `${tabsUrl(document._id)}/${document._id}`,
          'viewer'
        )
      ).status
    ).toBe(403);
    expect((await call('get', tabsUrl(document._id), 'outsider')).status).toBe(
      403
    );
    for (const title of ['', '   ', 42, 'x'.repeat(101)])
      expect(
        (await call('post', tabsUrl(document._id)).send({ title })).status
      ).toBe(400);
    expect(
      (
        await call('patch', `${tabsUrl(document._id)}/not-an-id`).send({
          title: 'A',
        })
      ).status
    ).toBe(400);
    expect(
      (
        await call(
          'post',
          `${tabsUrl(document._id)}/${document._id}/move`
        ).send({})
      ).status
    ).toBe(400);
    const other = await createDocument('Other');
    expect(
      (
        await call(
          'post',
          `${tabsUrl(document._id)}/${document._id}/move`
        ).send({ afterTabId: other._id })
      ).status
    ).toBe(404);
  });

  test('the last tab cannot be deleted, even by concurrent requests', async () => {
    const document = await createDocument();
    expect(
      (await call('delete', `${tabsUrl(document._id)}/${document._id}`)).status
    ).toBe(409);
    const second = await createTab(document._id, 'Second');
    const results = await Promise.all(
      [document._id, second._id].map((tabId) =>
        call('delete', `${tabsUrl(document._id)}/${tabId}`)
      )
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await listTabs(document._id)).toHaveLength(1);
    expect((await Document.findById(document._id)).tabCount).toBe(1);
  });

  test('tab changes are published for open realtime rooms', async () => {
    const document = await createDocument();
    const events = [];
    const listener = (event) => events.push(event);
    realtimeEvents.on(TABS_CHANGED, listener);
    try {
      const tab = await createTab(document._id, 'Second');
      await call('delete', `${tabsUrl(document._id)}/${tab._id}`);
      expect(events).toEqual([
        { documentId: document._id, deletedTabId: null },
        { documentId: document._id, deletedTabId: tab._id },
      ]);
    } finally {
      realtimeEvents.off(TABS_CHANGED, listener);
    }
  });

  test('documents created before tabs get their default tab lazily', async () => {
    const legacy = await Document.create({
      workspaceId: workspace._id,
      createdBy: users.owner._id,
      title: 'Legacy',
    });
    const before = legacy.updatedAt;
    const results = await Promise.all([
      call('get', tabsUrl(legacy._id)),
      call('get', tabsUrl(legacy._id)),
    ]);
    for (const result of results) {
      expect(result.status).toBe(200);
      expect(result.body.tabs.map((tab) => tab._id)).toEqual([
        String(legacy._id),
      ]);
    }
    const stored = await Document.findById(legacy._id);
    expect(stored.tabCount).toBe(1);
    // Khởi tạo tab không được đẩy tài liệu lên đầu danh sách "mới sửa".
    expect(stored.updatedAt).toEqual(before);
  });
});

describe('tabs in realtime tickets and access checks', () => {
  test('tickets are bound to one active tab', async () => {
    const document = await createDocument();
    const tab = await createTab(document._id, 'Second');
    const ticketFor = (body) =>
      call(
        'post',
        `${documentsUrl()}/${document._id}/yjs-ticket`,
        'viewer'
      ).send(body);

    const legacy = await ticketFor(undefined);
    expect(legacy.status).toBe(200);
    expect(legacy.body.tabId).toBe(document._id);
    const scoped = await ticketFor({ tabId: tab._id });
    expect(scoped.body.tabId).toBe(tab._id);
    expect(scoped.body.room).toBe(`document:${document._id}:tab:${tab._id}`);
    expect(jwt.decode(scoped.body.ticket)).toMatchObject({
      documentId: document._id,
      tabId: tab._id,
    });

    await call('delete', `${tabsUrl(document._id)}/${tab._id}`);
    expect((await ticketFor({ tabId: tab._id })).status).toBe(404);
    const foreign = await createDocument('Foreign');
    expect((await ticketFor({ tabId: foreign._id })).status).toBe(404);
  });

  test('access is revoked when the tab is deleted or belongs elsewhere', async () => {
    const document = await createDocument();
    const other = await createDocument('Other');
    const tab = await createTab(document._id, 'Second');
    const access = (tabId, documentId = document._id) =>
      getRealtimeAccess({
        documentId,
        tabId,
        workspaceId: String(workspace._id),
        userId: String(users.editor._id),
      });
    expect(await access(tab._id)).toEqual({ role: 'editor' });
    expect(await access(document._id)).toEqual({ role: 'editor' });
    expect(await access(other._id)).toEqual({ reason: 'tab-deleted' });
    await call('delete', `${tabsUrl(document._id)}/${tab._id}`);
    expect(await access(tab._id)).toEqual({ reason: 'tab-deleted' });
  });

  test('room names map legacy rooms onto the default tab', () => {
    const documentId = new mongoose.Types.ObjectId().toHexString();
    const tabId = new mongoose.Types.ObjectId().toHexString();
    expect(parseRoomName(`document:${documentId.toUpperCase()}`)).toEqual({
      documentId,
      tabId: documentId,
      roomName: `document:${documentId}:tab:${documentId}`,
    });
    expect(parseRoomName(`document:${documentId}:tab:${tabId}`)).toEqual({
      documentId,
      tabId,
      roomName: `document:${documentId}:tab:${tabId}`,
    });
    expect(parseRoomName(`document:${documentId}:tab:`)).toBeNull();
    expect(parseRoomName(`document:${documentId}:tab:${tabId}:x`)).toBeNull();
  });
});

describe('per-tab content', () => {
  test('each tab persists its own Yjs state and exports in tab order', async () => {
    const document = await createDocument();
    const tab = await createTab(document._id, 'Second');
    const persistence = createDocumentPersistence({
      batchDelayMs: 5,
      onError: () => {},
    });
    const docs = [new Y.Doc(), new Y.Doc()];
    try {
      await persistence.bind(document._id, docs[0]);
      await persistence.bind(tab._id, docs[1]);
      const write = (ydoc, text) => {
        const fragment = ydoc.getXmlFragment('prosemirror');
        const node = new Y.XmlElement('paragraph');
        node.insert(0, [new Y.XmlText(text)]);
        fragment.insert(fragment.length, [node]);
      };
      write(docs[0], 'Default body');
      write(docs[1], 'Second body');
      await persistence.flushNow(document._id);
      await persistence.flushNow(tab._id);

      const exported = await call('get', `${tabsUrl(document._id)}/content`);
      expect(exported.status).toBe(200);
      expect(exported.body.title).toBe('Tabbed document');
      expect(exported.body.tabs.map((item) => item.title)).toEqual([
        'Tab 1',
        'Second',
      ]);
      const texts = exported.body.tabs.map((item) => JSON.stringify(item));
      expect(texts[0]).toContain('Default body');
      expect(texts[0]).not.toContain('Second body');
      expect(texts[1]).toContain('Second body');

      await persistence.closeAll();
      // Gộp snapshot ghi bản JSON vào đúng tab; tab mặc định ghi cả Document.
      expect(
        JSON.stringify((await DocumentTab.findById(tab._id)).content)
      ).toContain('Second body');
      expect(
        JSON.stringify((await Document.findById(document._id)).content)
      ).toContain('Default body');
      expect(
        JSON.stringify((await Document.findById(document._id)).content)
      ).not.toContain('Second body');
      expect(
        await DocumentState.countDocuments({ documentId: document._id })
      ).toBe(2);
    } finally {
      await persistence.closeAll();
      docs.forEach((ydoc) => ydoc.destroy());
    }
  });

  test('deleted tabs cannot be bound to a realtime room', async () => {
    const document = await createDocument();
    const tab = await createTab(document._id, 'Second');
    await call('delete', `${tabsUrl(document._id)}/${tab._id}`);
    const persistence = createDocumentPersistence({ onError: () => {} });
    const ydoc = new Y.Doc();
    try {
      await expect(persistence.bind(tab._id, ydoc)).rejects.toThrow(/deleted/);
    } finally {
      ydoc.destroy();
      await persistence.closeAll();
    }
  });
});

describe('comments per tab', () => {
  test('comments are listed per tab and hidden with a deleted tab', async () => {
    const document = await createDocument();
    const tab = await createTab(document._id, 'Second');
    const comments = `${documentsUrl()}/${document._id}/comments`;
    const onDefault = await call('post', comments, 'viewer').send(validComment);
    const onSecond = await call('post', comments, 'viewer').send({
      ...validComment,
      tabId: tab._id,
    });
    expect(onDefault.status).toBe(201);
    expect(onDefault.body.comment.tabId).toBe(document._id);
    expect(onSecond.body.comment.tabId).toBe(tab._id);

    const list = async (tabId) =>
      (
        await call('get', comments).query(tabId ? { tabId } : {})
      ).body.comments.map((comment) => comment._id);
    expect(await list()).toEqual([onDefault.body.comment._id]);
    expect(await list(tab._id)).toEqual([onSecond.body.comment._id]);

    await call('delete', `${tabsUrl(document._id)}/${tab._id}`);
    expect((await call('get', comments).query({ tabId: tab._id })).status).toBe(
      404
    );
    expect(
      (
        await call(
          'patch',
          `${comments}/${onSecond.body.comment._id}`,
          'viewer'
        ).send({ body: 'Edited' })
      ).status
    ).toBe(404);
    expect(
      (
        await call('post', comments, 'viewer').send({
          ...validComment,
          tabId: tab._id,
        })
      ).status
    ).toBe(404);
  });
});

describe('migration of documents created before tabs', () => {
  test('moves legacy Yjs state and comments onto the default tab in place', async () => {
    const legacy = await Document.create({
      workspaceId: workspace._id,
      createdBy: users.owner._id,
      title: 'Legacy',
      content: paragraph('Projection only'),
    });
    // Mô phỏng database cũ: index unique trên documentId, dữ liệu chưa có tabId.
    await DocumentState.collection.dropIndexes();
    await DocumentState.collection.createIndex(
      { documentId: 1 },
      { unique: true }
    );
    await DocumentState.collection.insertOne({
      documentId: legacy._id,
      snapshot: updateFor('Legacy state'),
    });
    await DocumentUpdate.collection.insertOne({
      documentId: legacy._id,
      updateData: updateFor('Legacy update'),
      createdAt: new Date(),
    });
    await Comment.collection.insertOne({
      workspaceId: workspace._id,
      documentId: legacy._id,
      authorId: users.owner._id,
      body: 'Old comment',
      quote: 'Legacy',
      anchor: validComment.anchor,
      isDeleted: false,
      replies: [],
    });

    const result = await migrateDocumentTabs({ log: () => {} });
    expect(result).toEqual({
      documents: 1,
      states: 1,
      updates: 1,
      comments: 1,
    });
    expect(await migrateDocumentTabs({ log: () => {} })).toEqual({
      documents: 0,
      states: 0,
      updates: 0,
      comments: 0,
    });
    expect(String((await DocumentState.findOne()).tabId)).toBe(
      String(legacy._id)
    );
    expect(String((await Comment.findOne()).tabId)).toBe(String(legacy._id));
    const indexes = await DocumentState.collection.indexes();
    expect(
      indexes.find((index) => index.key.documentId === 1)?.unique
    ).toBeFalsy();

    // Nội dung tab mặc định lấy từ trạng thái Yjs cũ, không dựng lại từ JSON.
    const exported = await call('get', `${tabsUrl(legacy._id)}/content`);
    const text = JSON.stringify(exported.body.tabs[0].content);
    expect(text).toContain('Legacy state');
    expect(text).toContain('Legacy update');
    expect(text).not.toContain('Projection only');

    // Index cũ đã bỏ: tab thứ hai có trạng thái Yjs riêng.
    const tab = await createTab(legacy._id, 'Second');
    const persistence = createDocumentPersistence({ onError: () => {} });
    const ydoc = new Y.Doc();
    try {
      await persistence.bind(tab._id, ydoc);
      await persistence.close(tab._id);
      expect(
        await DocumentState.countDocuments({ documentId: legacy._id })
      ).toBe(2);
    } finally {
      ydoc.destroy();
    }
  });

  test('the default tab reads legacy state even before migration runs', async () => {
    const legacy = await Document.create({
      workspaceId: workspace._id,
      createdBy: users.owner._id,
      title: 'Legacy',
      content: paragraph('Projection only'),
    });
    await DocumentUpdate.collection.insertOne({
      documentId: legacy._id,
      updateData: updateFor('Unmigrated state'),
      createdAt: new Date(),
    });
    const persistence = createDocumentPersistence({ onError: () => {} });
    const ydoc = new Y.Doc();
    try {
      await persistence.bind(legacy._id, ydoc);
      const text = ydoc.getXmlFragment('prosemirror').toString();
      expect(text).toContain('Unmigrated state');
      expect(text).not.toContain('Projection only');
      await persistence.close(legacy._id);
      expect(
        await DocumentUpdate.countDocuments({ documentId: legacy._id })
      ).toBe(0);
      expect(String((await DocumentState.findOne()).tabId)).toBe(
        String(legacy._id)
      );
    } finally {
      ydoc.destroy();
    }
  });
});
