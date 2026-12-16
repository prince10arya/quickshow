import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePreferenceAnswer, parsePreferenceSignals } from '../src/modules/memory/preference-signal.parser.js';

const shape = (text: string) =>
  parsePreferenceSignals(text).signals.map((s) => [s.key, s.value, s.polarity, s.scope]);

describe('parsePreferenceSignals: permanent explicit statements', () => {
  it('captures format, genre and time preferences', () => {
    assert.deepEqual(shape('I always prefer IMAX movies, and I love sci-fi. I usually watch evening shows'), [
      ['preferred_format', 'IMAX', 'positive', 'permanent'],
      ['preferred_genre', 'sci-fi', 'positive', 'permanent'],
      ['preferred_time', 'evening', 'positive', 'permanent'],
    ]);
  });

  it('treats "only watch in" and "remember that" as permanent', () => {
    assert.deepEqual(shape('I only watch in 4dx'), [['preferred_format', '4DX', 'positive', 'permanent']]);
    assert.deepEqual(shape('Remember that I prefer evening shows'), [['preferred_time', 'evening', 'positive', 'permanent']]);
  });

  it('captures seat position preferences', () => {
    assert.deepEqual(shape('I always prefer back-row seats'), [['preferred_seat_position', 'back', 'positive', 'permanent']]);
    assert.deepEqual(shape('I usually sit in the front row'), [['preferred_seat_position', 'front', 'positive', 'permanent']]);
  });
});

describe('parsePreferenceSignals: negation', () => {
  it('stores a dislike as a negative signal, never as a positive preference', () => {
    assert.deepEqual(shape('I do not love horror movies'), [['preferred_genre', 'horror', 'negative', 'permanent']]);
    assert.deepEqual(shape("I don't prefer horror"), [['preferred_genre', 'horror', 'negative', 'permanent']]);
    assert.deepEqual(shape('I do not like horror movies'), [['preferred_genre', 'horror', 'negative', 'permanent']]);
    assert.deepEqual(shape('not into action'), [['preferred_genre', 'action', 'negative', 'permanent']]);
    assert.deepEqual(shape('I hate 3D'), [['preferred_format', '3D', 'negative', 'permanent']]);
  });
});

describe('parsePreferenceSignals: scope', () => {
  it('keeps a one-off request out of permanent memory', () => {
    assert.deepEqual(shape('I would like imax tonight'), [['preferred_format', 'IMAX', 'positive', 'session']]);
    assert.deepEqual(shape('book imax seats please'), [['preferred_format', 'IMAX', 'positive', 'session']]);
  });

  it('splits a permanent preference from a temporary override in one message', () => {
    assert.deepEqual(shape('I usually prefer back-row seats, but today book front-row seats for my friend.'), [
      ['preferred_seat_position', 'back', 'positive', 'permanent'],
      ['preferred_seat_position', 'front', 'positive', 'session'],
    ]);
    assert.deepEqual(shape('I prefer evening shows but today book morning shows'), [
      ['preferred_time', 'evening', 'positive', 'permanent'],
      ['preferred_time', 'morning', 'positive', 'session'],
    ]);
  });

  it('marks temporary cues (today, for my friend) as session scope even with a strong verb', () => {
    assert.deepEqual(shape('I love horror for tonight'), [['preferred_genre', 'horror', 'positive', 'session']]);
    assert.deepEqual(shape('I prefer front row seats for my mom'), [['preferred_seat_position', 'front', 'positive', 'session']]);
  });

  it('reports a bare "like" as ambiguous and does not call it permanent', () => {
    const parsed = parsePreferenceSignals('I like evening shows');
    assert.deepEqual(parsed.signals, []);
    assert.deepEqual(
      parsed.ambiguous.map((s) => [s.key, s.value]),
      [['preferred_time', 'evening']]
    );
  });
});

describe('parsePreferenceSignals: things that are not preferences', () => {
  it('ignores mentions with no preference or request wording', () => {
    for (const text of ['what horror movies are playing', 'I went back to the lobby', 'it was a great evening', 'hello']) {
      const parsed = parsePreferenceSignals(text);
      assert.deepEqual(parsed.signals, [], text);
      assert.deepEqual(parsed.ambiguous, [], text);
    }
  });

  it('is empty for empty or non-string input', () => {
    assert.deepEqual(parsePreferenceSignals('').signals, []);
    assert.deepEqual(parsePreferenceSignals(undefined as unknown as string).signals, []);
  });

  it('deduplicates repeated mentions within a message', () => {
    assert.deepEqual(shape('I love horror. I really love horror'), [['preferred_genre', 'horror', 'positive', 'permanent']]);
  });
});

describe('parsePreferenceSignals: retractions', () => {
  const retractions = (text: string) => parsePreferenceSignals(text).retractions.map((r) => [r.key, r.value]);

  it('reads a request to forget what was saved, and stores nothing', () => {
    assert.deepEqual(retractions('forget about horror'), [['preferred_genre', 'horror']]);
    assert.deepEqual(retractions('Please forget my back-row preference'), [['preferred_seat_position', 'back']]);
    assert.deepEqual(retractions('stop remembering that I like imax'), [['preferred_format', 'IMAX']]);
    assert.deepEqual(retractions('remove evening shows from my preferences'), [['preferred_time', 'evening']]);
    assert.deepEqual(parsePreferenceSignals('forget about horror').signals, []);
  });

  it('does not treat a booking request as a request to forget', () => {
    for (const text of ['forget it, book front-row seats', 'remove the front-row seats from my booking', 'I always prefer IMAX']) {
      assert.deepEqual(retractions(text), [], text);
    }
  });
});

describe('parsePreferenceAnswer', () => {
  it('reads "for good" and "just this time"', () => {
    for (const text of ['yes', 'Yes, always', 'remember it', 'from now on please']) assert.equal(parsePreferenceAnswer(text), 'permanent', text);
    for (const text of ['no', 'just for today', 'only this time', 'yes, but only this booking', 'not always']) assert.equal(parsePreferenceAnswer(text), 'session', text);
  });

  it('is null for anything else', () => {
    assert.equal(parsePreferenceAnswer('book two seats'), null);
    assert.equal(parsePreferenceAnswer(''), null);
    assert.equal(parsePreferenceAnswer(undefined as unknown as string), null);
  });
});
