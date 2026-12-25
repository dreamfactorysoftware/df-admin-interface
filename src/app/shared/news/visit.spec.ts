import { VISIT_GAP, stepVisit } from './visit';

describe('stepVisit', () => {
  const T = 1_800_000_000_000;

  it('has no earlier visit the first time', () => {
    expect(stepVisit(null, T)).toEqual({
      start: T,
      seen: T,
      previous: null,
      used: null,
      usedNow: null,
    });
  });

  it('stays in the same visit after a reload', () => {
    const rec = { ...stepVisit(null, T), previous: T - 9e7, used: [1] };
    expect(stepVisit(rec, T + VISIT_GAP)).toEqual({
      ...rec,
      seen: T + VISIT_GAP,
    });
  });

  it('starts a new visit after a pause and keeps what was known by then', () => {
    const rec = { ...stepVisit(null, T), usedNow: [4, 5] };
    const next = stepVisit(rec, T + VISIT_GAP + 1);
    expect(next.previous).toBe(T);
    expect(next.used).toEqual([4, 5]);
  });

  it('does not go back when another tab was here later', () => {
    const rec = stepVisit(null, T);
    expect(stepVisit(rec, T - 5000).seen).toBe(T);
  });
});
