import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
const { resolvePreferences } = await import('../src/modules/memory/preference-resolver.js');

const SEAT = 'preferred_seat_position';
const GENRE = 'preferred_genre';
const day = (n: number) => new Date(Date.UTC(2026, 0, n));
const stored = (key: string, value: string, o: { polarity?: 'positive' | 'negative'; source?: 'explicit' | 'inferred'; status?: 'active' | 'candidate' | 'inactive' | 'rejected'; at?: number } = {}) => ({
  key,
  value,
  polarity: o.polarity ?? 'positive',
  source: o.source ?? 'explicit',
  status: o.status ?? 'active',
  updatedAt: day(o.at ?? 1),
});
const claim = (key: string, value: string, polarity: 'positive' | 'negative' = 'positive') => ({ key, value, polarity });
const shape = (r: ReturnType<typeof resolvePreferences>) => r.resolved.map((p) => `${p.key}=${p.value}${p.polarity === 'negative' ? '!' : ''}@${p.tier}`);

describe('resolvePreferences priority', () => {
  it('current instruction beats the saved preference, and says what it overrides', () => {
    const r = resolvePreferences({ current: [claim(SEAT, 'front')], stored: [stored(SEAT, 'back')] });
    assert.deepEqual(shape(r), [`${SEAT}=front@current_instruction`]);
    assert.deepEqual(r.resolved[0]?.overrides, [claim(SEAT, 'back')]);
    assert.deepEqual(r.clarifications, []);
  });

  it('this booking\'s temporary preference beats the saved one; the current message beats the temporary one', () => {
    const session = [{ ...claim(SEAT, 'middle'), recordedAt: day(5).toISOString() }];
    assert.deepEqual(shape(resolvePreferences({ session, stored: [stored(SEAT, 'back')] })), [`${SEAT}=middle@current_instruction`]);
    assert.deepEqual(shape(resolvePreferences({ current: [claim(SEAT, 'front')], session, stored: [stored(SEAT, 'back')] })), [
      `${SEAT}=front@current_instruction`,
    ]);
  });

  it('explicit beats implicit beats candidate; inactive and rejected rows are ignored', () => {
    const base = [stored(SEAT, 'front', { source: 'inferred', at: 9 }), stored(SEAT, 'middle', { status: 'candidate', at: 9 })];
    assert.deepEqual(shape(resolvePreferences({ stored: [...base, stored(SEAT, 'back', { at: 1 })] })), [`${SEAT}=back@explicit`]);
    assert.deepEqual(shape(resolvePreferences({ stored: base })), [`${SEAT}=front@implicit`]);
    assert.deepEqual(shape(resolvePreferences({ stored: [base[1] as never] })), [`${SEAT}=middle@candidate`]);
    assert.deepEqual(shape(resolvePreferences({ stored: [stored(SEAT, 'back', { status: 'inactive' }), stored(SEAT, 'front', { status: 'rejected' })] })), []);
  });

  it('the latest of two explicit statements wins', () => {
    const r = resolvePreferences({ stored: [stored(SEAT, 'back', { at: 1 }), stored(SEAT, 'front', { at: 2 })] });
    assert.deepEqual(shape(r), [`${SEAT}=front@explicit`]);
  });
});

describe('resolvePreferences polarity and multiple values', () => {
  it('keeps several compatible values for a multi-valued key', () => {
    const r = resolvePreferences({ stored: [stored(GENRE, 'sci-fi'), stored(GENRE, 'comedy')] });
    assert.deepEqual(shape(r).sort(), [`${GENRE}=comedy@explicit`, `${GENRE}=sci-fi@explicit`]);
  });

  it('applies a negative preference, and a current dislike beats a saved like', () => {
    assert.deepEqual(shape(resolvePreferences({ stored: [stored(GENRE, 'horror', { polarity: 'negative' })] })), [`${GENRE}=horror!@explicit`]);
    const r = resolvePreferences({ current: [claim(GENRE, 'horror', 'negative')], stored: [stored(GENRE, 'horror'), stored(GENRE, 'drama')] });
    assert.deepEqual(shape(r).sort(), [`${GENRE}=drama@explicit`, `${GENRE}=horror!@current_instruction`]);
  });

  it('a stronger like beats a weaker dislike of the same value', () => {
    const r = resolvePreferences({ stored: [stored(GENRE, 'horror'), stored(GENRE, 'horror', { polarity: 'negative', source: 'inferred' })] });
    assert.deepEqual(shape(r), [`${GENRE}=horror@explicit`]);
  });

  it('keeps a dislike next to an unrelated positive for a single-valued key', () => {
    const r = resolvePreferences({ stored: [stored(SEAT, 'back'), stored(SEAT, 'front', { polarity: 'negative' })] });
    assert.deepEqual(shape(r).sort(), [`${SEAT}=back@explicit`, `${SEAT}=front!@explicit`].sort());
  });
});

describe('resolvePreferences clarification', () => {
  it('does not guess when one message names two incompatible values', () => {
    const r = resolvePreferences({ current: [claim(SEAT, 'front'), claim(SEAT, 'back')], stored: [stored(SEAT, 'middle')] });
    assert.deepEqual(r.resolved, []);
    assert.deepEqual(r.clarifications, [{ key: SEAT, values: ['back', 'front'] }]);
  });

  it('does not guess when one message likes and dislikes the same value', () => {
    const r = resolvePreferences({ current: [claim(GENRE, 'horror'), claim(GENRE, 'horror', 'negative')] });
    assert.deepEqual(r.clarifications, [{ key: GENRE, values: ['horror'] }]);
  });

  it('a clash on one key never hides the others', () => {
    const r = resolvePreferences({ current: [claim(SEAT, 'front'), claim(SEAT, 'back'), claim('preferred_format', 'IMAX')] });
    assert.deepEqual(shape(r), ['preferred_format=IMAX@current_instruction']);
    assert.equal(r.clarifications.length, 1);
  });

  it('is empty without input and does not change its input', () => {
    assert.deepEqual(resolvePreferences({}), { resolved: [], clarifications: [] });
    const input = { current: [claim(SEAT, 'front')], stored: [stored(SEAT, 'back')] };
    const copy = structuredClone(input);
    resolvePreferences(input);
    assert.deepEqual(input, copy);
  });
});
