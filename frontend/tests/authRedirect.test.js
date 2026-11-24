import test from 'node:test';
import assert from 'node:assert/strict';
import { safeReturnTo } from '../src/pages/Auth/authRedirect.js';

globalThis.window = { location: { origin: 'https://syncdoc.example' } };

test('preserves an internal document route with query and fragment', () => {
  assert.equal(
    safeReturnTo({
      pathname: '/workspaces/w1/documents/d1/editor',
      search: '?tab=t1',
      hash: '#comments',
    }),
    '/workspaces/w1/documents/d1/editor?tab=t1#comments'
  );
});

test('rejects external, protocol-relative and auth-loop redirects', () => {
  assert.equal(safeReturnTo('https://attacker.example'), '/dashboard');
  assert.equal(safeReturnTo('//attacker.example/path'), '/dashboard');
  assert.equal(safeReturnTo('/login?returnTo=/login'), '/dashboard');
  assert.equal(safeReturnTo('/register'), '/dashboard');
});

test('supports a local invitation path', () => {
  assert.equal(
    safeReturnTo('/invite/abc123?workspace=w1'),
    '/invite/abc123?workspace=w1'
  );
});
