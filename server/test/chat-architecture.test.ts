import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';

const serverDir = process.cwd();
const chatDir = join(serverDir, 'src', 'modules', 'chat');
const mcpToolsDir = join(serverDir, '..', 'mcp-tools-service', 'src', 'tools');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFiles(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []
  );

const importsOf = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\b[^;]*?from\s+'([^']+)'/gm)].map((match) => match[1] as string);

test('the server does not host LLM tools: tools live in mcp-tools-service and are discovered over MCP', async () => {
  assert.equal(existsSync(join(chatDir, 'tools')), false, 'no tools directory under server/src/modules/chat');
  const factory = readFileSync(join(chatDir, 'agent', 'agent.factory.ts'), 'utf8');
  assert.match(factory, /getMcpChatTools/);
  const mcpClient = readFileSync(join(chatDir, 'agent', 'mcp-client.ts'), 'utf8');
  assert.match(mcpClient, /@langchain\/mcp-adapters/);
});

test('agent code never reaches the database directly (no ORM/db imports in agent/ or prompts/)', () => {
  const files = [...sourceFiles(join(chatDir, 'agent')), ...sourceFiles(join(chatDir, 'prompts'))];
  assert.ok(files.length >= 4);
  for (const file of files) {
    for (const specifier of importsOf(file)) {
      assert.ok(
        !/drizzle-orm|config\/db|\.repository\.js$|\/db\//.test(specifier) || /agent-event\.repository\.js$/.test(specifier),
        `${file} imports ${specifier}`
      );
    }
  }
});

test('services and the context module stay framework agnostic (no express imports)', () => {
  const files = [
    join(chatDir, 'chat.service.ts'),
    join(chatDir, 'chat.composition.ts'),
    ...sourceFiles(join(serverDir, 'src', 'modules', 'context')),
    ...sourceFiles(join(chatDir, 'agent')),
  ];
  for (const file of files) {
    assert.ok(!importsOf(file).includes('express'), `${file} imports express`);
  }
});

test('the controller never touches the database', () => {
  for (const specifier of importsOf(join(chatDir, 'chat.controller.ts'))) {
    assert.ok(!/drizzle-orm|config\/db|\.repository\.js$/.test(specifier), `controller imports ${specifier}`);
  }
});

test('every tool the prompt and the booking session rely on is registered by mcp-tools-service', async (t) => {
  if (!existsSync(mcpToolsDir)) return t.skip('mcp-tools-service sources not present');
  const registered = new Set(
    readdirSync(mcpToolsDir)
      .filter((name) => name.endsWith('.tool.ts'))
      .flatMap((name) => [...readFileSync(join(mcpToolsDir, name), 'utf8').matchAll(/^\s{2}name:\s*'([a-z_]+)'/gm)].map((m) => m[1] as string))
  );
  assert.ok(registered.size >= 7, `found ${[...registered].join(', ')}`);

  const { buildSystemPrompt } = await import('../src/modules/chat/prompts/system-prompt.js');
  const { BOOKING_TOOL_NAMES } = await import('../src/modules/booking-sessions/booking-session.types.js');
  const promptTools = [...buildSystemPrompt().matchAll(/`([a-z_]+)`/g)].map((m) => m[1] as string);
  assert.ok(promptTools.length >= 7);
  for (const tool of [...promptTools, ...BOOKING_TOOL_NAMES]) {
    assert.ok(registered.has(tool), `${tool} is not registered by mcp-tools-service`);
  }
});
