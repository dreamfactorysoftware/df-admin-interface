import { VISIT_GAP, stepVisit } from './visit';

describe('stepVisit', () => {
  const T = 1_800_000_000_000;

  it('has no earlier visit the first time', () => {
    expect(stepVisit(null, T)).toEqual({
      start: T,
      seen: T,
      previous: null,
    });
  });

  it('stays in the same visit after a reload', () => {
    const rec = { ...stepVisit(null, T), previous: T - 9e7 };
    expect(stepVisit(rec, T + VISIT_GAP)).toEqual({
      ...rec,
      seen: T + VISIT_GAP,
    });
  });

  it('starts a new visit after a pause', () => {
    const next = stepVisit(stepVisit(null, T), T + VISIT_GAP + 1);
    expect(next.previous).toBe(T);
  });

  it('does not go back when another tab was here later', () => {
    const rec = stepVisit(null, T);
    expect(stepVisit(rec, T - 5000).seen).toBe(T);
  });
});
