import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { withToolPreferences } from '../src/modules/chat/agent/tool-defaults.js';
import { toToolPreferenceArgs } from '../src/modules/memory/preference-tool-args.js';
import type { ResolvedPreference } from '../src/modules/memory/preference-resolver.js';

const pref = (key: string, value: string, tier: ResolvedPreference['tier'] = 'explicit', polarity: 'positive' | 'negative' = 'positive'): ResolvedPreference => ({
  key, value, polarity, tier, overrides: [],
});

describe('toToolPreferenceArgs', () => {
  it('maps resolved preferences onto the tools that can use them', () => {
    const args = toToolPreferenceArgs([
      pref('preferred_seat_position', 'back'),
      pref('preferred_seat_position', 'front', 'implicit', 'negative'),
      pref('preferred_genre', 'sci-fi', 'implicit'),
      pref('preferred_genre', 'horror', 'explicit', 'negative'),
      pref('preferred_time', 'evening', 'current_instruction'),
      pref('preferred_format', 'IMAX'),
    ]);
    assert.deepEqual(args, {
      suggest_contiguous_seats: { preferredPosition: 'back', avoidPositions: ['front'] },
      list_all_movies: { preferredGenres: ['sci-fi'], avoidGenres: ['horror'] },
      search_upcoming_shows: { preferredTime: 'evening' },
    });
  });

  it('an unconfirmed candidate never changes what the user sees', () => {
    assert.deepEqual(toToolPreferenceArgs([pref('preferred_seat_position', 'back', 'candidate'), pref('preferred_genre', 'drama', 'candidate')]), {});
    assert.deepEqual(toToolPreferenceArgs([]), {});
  });
});

describe('withToolPreferences', () => {
  const seen: Record<string, unknown>[] = [];
  const tool = (name: string) =>
    new DynamicStructuredTool({
      name,
      description: name,
      schema: z.object({ showId: z.string().optional(), preferredPosition: z.string().optional(), avoidPositions: z.array(z.string()).optional() }),
      func: async (input) => (seen.push(input as Record<string, unknown>), 'ok'),
    });

  it('sets the system inputs and overrides anything the model tried to set', async () => {
    seen.length = 0;
    const [seats] = withToolPreferences([tool('suggest_contiguous_seats')], { suggest_contiguous_seats: { preferredPosition: 'back' } });
    await seats!.invoke({ showId: 's1', preferredPosition: 'front', avoidPositions: ['back'] });
    assert.deepEqual(seen, [{ showId: 's1', preferredPosition: 'back' }]);
  });

  it('removes model-supplied system inputs when the user has no preference', async () => {
    seen.length = 0;
    const [seats] = withToolPreferences([tool('suggest_contiguous_seats')], {});
    await seats!.invoke({ showId: 's1', preferredPosition: 'front' });
    assert.deepEqual(seen, [{ showId: 's1' }]);
  });

  it('works for a tool call object, which is how the agent loop invokes tools', async () => {
    seen.length = 0;
    const [seats] = withToolPreferences([tool('suggest_contiguous_seats')], { suggest_contiguous_seats: { avoidPositions: ['front'] } });
    const message = await seats!.invoke({ type: 'tool_call', id: 'call_1', name: 'suggest_contiguous_seats', args: { showId: 's9', preferredPosition: 'front' } });
    assert.deepEqual(seen, [{ showId: 's9', avoidPositions: ['front'] }]);
    assert.equal((message as { tool_call_id?: string }).tool_call_id, 'call_1');
  });

  it('leaves other tools untouched, as the same object', () => {
    const other = tool('get_movie_details');
    assert.equal(withToolPreferences([other], { suggest_contiguous_seats: { preferredPosition: 'back' } })[0], other);
  });
});
