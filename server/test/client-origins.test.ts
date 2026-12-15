import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClientOrigins } from '../src/config/client-origins.js';

// Regression: a deployed client got a CORS error because CLIENT_URL was copied with a trailing slash
// ("https://app.vercel.app/"). `cors` echoed it as written, and a browser origin never has a trailing slash.

test('returns an empty list when CLIENT_URL is not set', () => {
  assert.deepEqual(parseClientOrigins(undefined), []);
  assert.deepEqual(parseClientOrigins(''), []);
  assert.deepEqual(parseClientOrigins('  '), []);
});

test('strips a trailing slash', () => {
  assert.deepEqual(parseClientOrigins('https://app.vercel.app/'), ['https://app.vercel.app']);
});

test('strips any path, query or hash: only the origin matters', () => {
  assert.deepEqual(parseClientOrigins('https://app.vercel.app/login?x=1#top'), ['https://app.vercel.app']);
});

test('keeps a non-default port and lowercases the host', () => {
  assert.deepEqual(parseClientOrigins('HTTP://LocalHost:5173'), ['http://localhost:5173']);
});

test('accepts several comma-separated origins and trims spaces', () => {
  assert.deepEqual(parseClientOrigins('https://a.test/ , https://b.test'), ['https://a.test', 'https://b.test']);
});

test('removes duplicates', () => {
  assert.deepEqual(parseClientOrigins('https://a.test,https://a.test/'), ['https://a.test']);
});

test('throws a clear error for a value that is not a URL', () => {
  assert.throws(() => parseClientOrigins('quickshow.vercel.app'), /CLIENT_URL.*quickshow\.vercel\.app/);
});
