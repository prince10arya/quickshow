import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionCookieOptions, sessionCookieClearOptions } from '../src/modules/auth/auth-cookie.js';

// Regression: refreshing the page logged the user out in development.
// Browsers (Chrome, Edge) reject `SameSite=None` cookies that are not `Secure`, so the session
// cookie was never stored over http://localhost and the silent re-login after a reload got 401.

for (const nodeEnv of ['development', 'test', 'production'] as const) {
  test(`${nodeEnv}: a SameSite=None cookie is always Secure (browsers drop it otherwise)`, () => {
    const options = sessionCookieOptions(nodeEnv);
    if (options.sameSite === 'none') assert.equal(options.secure, true);
  });
}

test('development: cookie is stored over plain http (Lax, not Secure)', () => {
  const options = sessionCookieOptions('development');
  assert.equal(options.sameSite, 'lax');
  assert.equal(options.secure, false);
  assert.equal(options.httpOnly, true);
});

test('production: cookie works across sites (None + Secure) and is httpOnly', () => {
  const options = sessionCookieOptions('production');
  assert.equal(options.sameSite, 'none');
  assert.equal(options.secure, true);
  assert.equal(options.httpOnly, true);
});

test('cookie lasts 7 days by default and accepts a custom max age (sliding renewal)', () => {
  assert.equal(sessionCookieOptions('production').maxAge, 7 * 24 * 60 * 60 * 1000);
  assert.equal(sessionCookieOptions('production', 5_000).maxAge, 5_000);
});

test('cookie is sent for every path', () => {
  assert.equal(sessionCookieOptions('development').path, '/');
});

test('logout clears the cookie with the same attributes it was set with', () => {
  for (const nodeEnv of ['development', 'production'] as const) {
    const { maxAge: _maxAge, ...expected } = sessionCookieOptions(nodeEnv);
    assert.deepEqual(sessionCookieClearOptions(nodeEnv), expected);
  }
});
