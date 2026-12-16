import type { StructuredToolInterface } from '@langchain/core/tools';
import { trace } from '../../../config/agent-trace.js';
import type { ToolPreferenceArgs } from '../../memory/preference-tool-args.js';

/** Every input the system may set on a tool. The model never chooses these: they are stripped from its calls first. */
const SYSTEM_INPUTS: Readonly<Record<keyof ToolPreferenceArgs, readonly string[]>> = {
  suggest_contiguous_seats: ['preferredPosition', 'avoidPositions'],
  list_all_movies: ['preferredGenres', 'avoidGenres'],
  search_upcoming_shows: ['preferredTime'],
};

const isToolCall = (input: unknown): input is { args: Record<string, unknown> } =>
  typeof input === 'object' && input !== null && 'args' in input && typeof (input as { args: unknown }).args === 'object';

const merge = (args: unknown, system: readonly string[], defaults: Record<string, unknown> | undefined) => {
  const clean = Object.fromEntries(Object.entries((args ?? {}) as Record<string, unknown>).filter(([key]) => !system.includes(key)));
  return { ...clean, ...defaults };
};

/**
 * Tools that read one user's private data. The signed-in user's id is set here from the session. The model can never
 * supply it, so it can never ask for someone else's data. A guest gets no id, and the tool then asks them to sign in.
 */
const USER_SCOPED_TOOLS: ReadonlySet<string> = new Set(['get_my_bookings']);

const systemInputsFor = (name: string, preferences: ToolPreferenceArgs, userId: string | null | undefined) => {
  if (USER_SCOPED_TOOLS.has(name)) return { system: ['userId'], defaults: userId ? { userId } : undefined };
  const system = SYSTEM_INPUTS[name as keyof ToolPreferenceArgs];
  if (!system) return null;
  return { system, defaults: preferences[name as keyof ToolPreferenceArgs] as Record<string, unknown> | undefined };
};

/**
 * Returns the tools with the system-owned inputs set from the user's resolved preferences and the signed-in user's id.
 * The model can neither add nor change them, so a preference reaches a tool only through memory the user controls.
 */
export const withSystemInputs = (
  tools: readonly StructuredToolInterface[],
  preferences: ToolPreferenceArgs,
  userId?: string | null
): StructuredToolInterface[] =>
  tools.map((tool) => {
    const inputs = systemInputsFor(tool.name, preferences, userId);
    if (!inputs) return tool;
    const { system, defaults } = inputs;
    return new Proxy(tool, {
      get(target, property, receiver) {
        if (property !== 'invoke') return Reflect.get(target, property, receiver);
        return (input: unknown, config?: unknown) => {
          const modelArgs = isToolCall(input) ? input.args : input;
          const finalArgs = merge(modelArgs, system, defaults);
          trace('Tool', 'system_inputs', { tool: tool.name, modelArgs, injected: defaults ?? null, finalArgs });
          return target.invoke((isToolCall(input) ? { ...input, args: finalArgs } : finalArgs) as never, config as never);
        };
      },
    });
  });
