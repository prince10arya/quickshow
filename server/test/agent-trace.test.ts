import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

// env is read once at import, so each mode runs in its own process.
const run = (nodeEnv: string) =>
  spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '-e',
      `const { trace } = await import('./src/config/agent-trace.ts');
       const loop = {}; loop.self = loop;
       trace('Memory', 'preference_saved', { key: 'preferred_genre', value: 'sci-fi' });
       trace('Tool', 'result', { output: 'x'.repeat(5000) });
       trace('X', 'circular', loop);`,
    ],
    { env: { ...process.env, NODE_ENV: nodeEnv }, encoding: 'utf8' }
  );

describe('agent trace', () => {
  it('prints values on one clipped line in development, and survives unserialisable data', () => {
    const result = run('development');
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[0]!, /\[Trace:Memory\] preference_saved \{"key":"preferred_genre","value":"sci-fi"\}/);
    assert.ok(lines[1]!.length < 600 && lines[1]!.includes('chars)'));
  });

  it('prints nothing outside development', () => {
    const result = run('test');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), '');
  });
});
