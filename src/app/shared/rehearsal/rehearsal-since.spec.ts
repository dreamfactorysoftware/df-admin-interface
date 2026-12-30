import { outcomeOf } from './rehearsal-since';
import type { CallsSince } from './rehearsal.types';

const calls = (over: Partial<CallsSince>): CallsSince => ({
  kind: 'key',
  id: '4',
  name: 'Web',
  known: true,
  calls: 4,
  ok: 4,
  ...over,
});

describe('outcomeOf', () => {
  it('says how the calls ended', () => {
    expect(outcomeOf(calls({}))).toMatchObject({
      id: 'key|4',
      light: 'ok',
      said: { key: 'since.all', params: { calls: '4' } },
    });
    expect(outcomeOf(calls({ calls: 1, ok: 1 }))?.said.key).toBe(
      'since.allOne'
    );
    expect(outcomeOf(calls({ calls: 0, ok: 0 }))).toMatchObject({
      light: 'idle',
      said: { key: 'since.none' },
    });
    expect(outcomeOf(calls({ ok: 1, refused: 2, limited: 1 }))).toMatchObject({
      light: 'bad',
      said: { key: 'since.refused', params: { ok: '1', n: '3' } },
    });
    expect(outcomeOf(calls({ ok: 3, failed: 1 }))?.said.key).toBe(
      'since.failed'
    );
  });

  it('claims nothing where the calls cannot be told apart', () => {
    expect(outcomeOf(calls({ known: false, calls: null }))).toBeNull();
    expect(outcomeOf(calls({ name: null }))).toBeNull();
  });
});
