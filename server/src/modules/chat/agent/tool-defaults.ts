import type { StructuredToolInterface } from '@langchain/core/tools';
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
 * Returns the tools with the system-owned inputs set from the user's resolved preferences. The model can neither add
 * nor change them, so a preference reaches a tool only through memory the user controls.
 */
export const withToolPreferences = (
  tools: readonly StructuredToolInterface[],
  preferences: ToolPreferenceArgs
): StructuredToolInterface[] =>
  tools.map((tool) => {
    const system = SYSTEM_INPUTS[tool.name as keyof ToolPreferenceArgs];
    if (!system) return tool;
    const defaults = preferences[tool.name as keyof ToolPreferenceArgs] as Record<string, unknown> | undefined;
    return new Proxy(tool, {
      get(target, property, receiver) {
        if (property !== 'invoke') return Reflect.get(target, property, receiver);
        return (input: unknown, config?: unknown) =>
          target.invoke(
            (isToolCall(input) ? { ...input, args: merge(input.args, system, defaults) } : merge(input, system, defaults)) as never,
            config as never
          );
      },
    });
  });
