import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Regression: in production the client and the API were two *.vercel.app sites, so the session cookie was a
// third-party cookie. Browsers that block those dropped it and every page reload logged the user out.
// The client must reach the API through its own origin (/api rewrite), which makes the cookie first-party.
const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const rewrites = config.rewrites ?? [];

test('/api requests are proxied to the API server', () => {
  const api = rewrites.find((rule) => rule.source === '/api/:path*');
  assert.ok(api, 'missing /api rewrite');
  assert.match(api.destination, /^https:\/\/[^/]+\/api\/:path\*$/);
});

test('the /api rewrite comes before the SPA fallback, or the fallback would swallow API calls', () => {
  const apiIndex = rewrites.findIndex((rule) => rule.source === '/api/:path*');
  const fallbackIndex = rewrites.findIndex((rule) => rule.source === '/(.*)');
  assert.ok(fallbackIndex >= 0, 'missing SPA fallback');
  assert.ok(apiIndex < fallbackIndex);
});
