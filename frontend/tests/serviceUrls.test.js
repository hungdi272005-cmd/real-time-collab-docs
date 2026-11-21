import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveYjsUrl } from '../src/api/serviceUrls.js';

test('Yjs shares the API host and port by default', () => {
  assert.equal(resolveYjsUrl(), 'ws://localhost:5000/yjs');
  assert.equal(resolveYjsUrl({ apiUrl: '' }), 'ws://localhost:5000/yjs');
  assert.equal(
    resolveYjsUrl({ apiUrl: 'http://127.0.0.1:9000/api/' }),
    'ws://127.0.0.1:9000/yjs'
  );
});
test('HTTPS deployments use WSS without localhost or API query parameters', () => {
  assert.equal(
    resolveYjsUrl({ apiUrl: 'https://syncdoc.onrender.com/api?x=1#fragment' }),
    'wss://syncdoc.onrender.com/yjs'
  );
  assert.equal(
    resolveYjsUrl({
      apiUrl: '/api',
      pageUrl: 'https://app.example.com/editor',
    }),
    'wss://app.example.com/yjs'
  );
});
test('explicit standalone Yjs configuration is still supported', () => {
  assert.equal(
    resolveYjsUrl({ yjsUrl: 'ws://127.0.0.1:1234/' }),
    'ws://127.0.0.1:1234'
  );
  assert.equal(
    resolveYjsUrl({ yjsUrl: 'wss://ws.example.com/custom/' }),
    'wss://ws.example.com/custom'
  );
  assert.throws(() => resolveYjsUrl({ apiUrl: 'file:///api' }));
});
