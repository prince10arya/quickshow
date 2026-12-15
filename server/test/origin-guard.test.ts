import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { originGuard } from '../src/middlewares/origin-guard.middleware.js';

const CLIENT = 'http://localhost:5173';

const run = (guard: ReturnType<typeof originGuard>, method: string, headers: Record<string, string> = {}) => {
  const req = { method, get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
  let outcome: unknown = 'not called';
  guard(req, {} as Response, (arg?: unknown) => {
    outcome = arg;
  });
  return outcome as { statusCode?: number; code?: string } | undefined;
};

test('blocks a state-changing request from another origin with 403', () => {
  const result = run(originGuard(CLIENT), 'POST', { origin: 'https://evil.example' });
  assert.equal(result?.statusCode, 403);
  assert.equal(result?.code, 'CROSS_ORIGIN_BLOCKED');
});

test('blocks PUT, PATCH and DELETE from another origin too', () => {
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal(run(originGuard(CLIENT), method, { origin: 'https://evil.example' })?.statusCode, 403, method);
  }
});

test('allows a state-changing request from the client origin', () => {
  assert.equal(run(originGuard(CLIENT), 'POST', { origin: CLIENT }), undefined);
});

test('a trailing slash or path in CLIENT_URL does not break the match', () => {
  assert.equal(run(originGuard(`${CLIENT}/`), 'POST', { origin: CLIENT }), undefined);
});

test('never blocks safe methods', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    assert.equal(run(originGuard(CLIENT), method, { origin: 'https://evil.example' }), undefined, method);
  }
});

test('falls back to Referer when Origin is missing', () => {
  assert.equal(run(originGuard(CLIENT), 'POST', { referer: `${CLIENT}/movies` }), undefined);
  assert.equal(run(originGuard(CLIENT), 'POST', { referer: 'https://evil.example/x' })?.statusCode, 403);
});

test('allows a request with neither Origin nor Referer (not a browser page)', () => {
  assert.equal(run(originGuard(CLIENT), 'POST'), undefined);
});

test('rejects an unparseable Origin', () => {
  assert.equal(run(originGuard(CLIENT), 'POST', { origin: 'null' })?.statusCode, 403);
});

test('is off when CLIENT_URL is not configured (development default)', () => {
  assert.equal(run(originGuard(undefined), 'POST', { origin: 'https://evil.example' }), undefined);
});
