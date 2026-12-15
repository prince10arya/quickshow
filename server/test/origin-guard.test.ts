import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { originGuard } from '../src/middlewares/origin-guard.middleware.js';

const CLIENT = 'http://localhost:5173';
const ALLOWED = [CLIENT];

const run = (guard: ReturnType<typeof originGuard>, method: string, headers: Record<string, string> = {}) => {
  const req = { method, get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
  let outcome: unknown = 'not called';
  guard(req, {} as Response, (arg?: unknown) => {
    outcome = arg;
  });
  return outcome as { statusCode?: number; code?: string } | undefined;
};

test('blocks a state-changing request from another origin with 403', () => {
  const result = run(originGuard(ALLOWED), 'POST', { origin: 'https://evil.example' });
  assert.equal(result?.statusCode, 403);
  assert.equal(result?.code, 'CROSS_ORIGIN_BLOCKED');
});

test('blocks PUT, PATCH and DELETE from another origin too', () => {
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal(run(originGuard(ALLOWED), method, { origin: 'https://evil.example' })?.statusCode, 403, method);
  }
});

test('allows a state-changing request from the client origin', () => {
  assert.equal(run(originGuard(ALLOWED), 'POST', { origin: CLIENT }), undefined);
});

test('a Referer with a path still matches the origin', () => {
  assert.equal(run(originGuard(ALLOWED), 'POST', { referer: `${CLIENT}/a/b?c=1` }), undefined);
});

test('allows every configured origin', () => {
  const guard = originGuard([CLIENT, 'https://app.test']);
  assert.equal(run(guard, 'POST', { origin: 'https://app.test' }), undefined);
  assert.equal(run(guard, 'POST', { origin: 'https://evil.test' })?.statusCode, 403);
});

test('never blocks safe methods', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    assert.equal(run(originGuard(ALLOWED), method, { origin: 'https://evil.example' }), undefined, method);
  }
});

test('falls back to Referer when Origin is missing', () => {
  assert.equal(run(originGuard(ALLOWED), 'POST', { referer: `${CLIENT}/movies` }), undefined);
  assert.equal(run(originGuard(ALLOWED), 'POST', { referer: 'https://evil.example/x' })?.statusCode, 403);
});

test('allows a request with neither Origin nor Referer (not a browser page)', () => {
  assert.equal(run(originGuard(ALLOWED), 'POST'), undefined);
});

test('rejects an unparseable Origin', () => {
  assert.equal(run(originGuard(ALLOWED), 'POST', { origin: 'null' })?.statusCode, 403);
});

test('is off when CLIENT_URL is not configured (development default)', () => {
  assert.equal(run(originGuard([]), 'POST', { origin: 'https://evil.example' }), undefined);
});
