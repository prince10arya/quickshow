import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { withSystemInputs } from '../src/modules/chat/agent/tool-defaults.js';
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

describe('withSystemInputs', () => {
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
    const [seats] = withSystemInputs([tool('suggest_contiguous_seats')], { suggest_contiguous_seats: { preferredPosition: 'back' } });
    await seats!.invoke({ showId: 's1', preferredPosition: 'front', avoidPositions: ['back'] });
    assert.deepEqual(seen, [{ showId: 's1', preferredPosition: 'back' }]);
  });

  it('removes model-supplied system inputs when the user has no preference', async () => {
    seen.length = 0;
    const [seats] = withSystemInputs([tool('suggest_contiguous_seats')], {});
    await seats!.invoke({ showId: 's1', preferredPosition: 'front' });
    assert.deepEqual(seen, [{ showId: 's1' }]);
  });

  it('works for a tool call object, which is how the agent loop invokes tools', async () => {
    seen.length = 0;
    const [seats] = withSystemInputs([tool('suggest_contiguous_seats')], { suggest_contiguous_seats: { avoidPositions: ['front'] } });
    const message = await seats!.invoke({ type: 'tool_call', id: 'call_1', name: 'suggest_contiguous_seats', args: { showId: 's9', preferredPosition: 'front' } });
    assert.deepEqual(seen, [{ showId: 's9', avoidPositions: ['front'] }]);
    assert.equal((message as { tool_call_id?: string }).tool_call_id, 'call_1');
  });

  describe('signed-in user id', () => {
    const bookings = () =>
      new DynamicStructuredTool({
        name: 'get_my_bookings',
        description: 'bookings',
        schema: z.object({ scope: z.string().optional(), userId: z.string().optional() }),
        func: async (input) => (seen.push(input as Record<string, unknown>), 'ok'),
      });

    it("sets the user id from the session and overrides one the model made up", async () => {
      seen.length = 0;
      const [tool] = withSystemInputs([bookings()], {}, 'me');
      await tool!.invoke({ scope: 'past', userId: 'someone-else' });
      await tool!.invoke({ type: 'tool_call', id: 'c1', name: 'get_my_bookings', args: { userId: 'someone-else' } });
      assert.deepEqual(seen, [{ scope: 'past', userId: 'me' }, { userId: 'me' }]);
    });

    it('gives a guest no id at all, even if the model asks for one', async () => {
      seen.length = 0;
      const [tool] = withSystemInputs([bookings()], {}, null);
      await tool!.invoke({ userId: 'someone-else' });
      assert.deepEqual(seen, [{}]);
    });
  });

  it('leaves other tools untouched, as the same object', () => {
    const other = tool('get_movie_details');
    assert.equal(withSystemInputs([other], { suggest_contiguous_seats: { preferredPosition: 'back' } })[0], other);
  });
});
