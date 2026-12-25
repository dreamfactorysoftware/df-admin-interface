import { columnState, uncheckedWhy } from './column-state';
import { column } from './dm-testing';
import { EvidenceLine, MaskedColumn } from './data-masking.types';

const clear = (texts: string[], over: Partial<MaskedColumn> = {}) =>
  column({
    verdict: 'clear',
    class: null,
    tier: null,
    evidence: {
      total: 0,
      thresholdReview: 40,
      thresholdMask: 70,
      lines: texts.map(
        (text): EvidenceLine => ({
          kind: 'name',
          points: /^\+/.test(text) ? 15 : 0,
          text,
        })
      ),
    },
    ...over,
  });
const noMatch = 'Column name "status" matches no class';

describe('column state', () => {
  it.each([
    [[noMatch], 'noMatch'],
    [[noMatch, 'Only 0 non-null values sampled'], 'noValues'],
    [['+Column name "name"', 'Only 4 non-null values sampled'], 'fewValues'],
    [[noMatch, 'Key column, never classified'], 'key'],
    [[], 'noMatch'],
  ])('%j is not checked: %s', (lines, why) => {
    expect(uncheckedWhy(clear(lines))).toBe(why);
    expect(columnState(clear(lines))).toBe('unchecked');
  });

  it('values that spoke against the name are an answer', () => {
    const c = clear(['+Column name "name"', '0% of values are known names']);
    expect(columnState(c)).toBe('clear');
  });

  it('a person deciding is an answer; a found column keeps its verdict', () => {
    expect(columnState(clear([noMatch], { source: 'admin' }))).toBe('clear');
    expect(columnState(column({ verdict: 'masked' }))).toBe('masked');
    expect(columnState(column({ verdict: 'review' }))).toBe('review');
  });
});
