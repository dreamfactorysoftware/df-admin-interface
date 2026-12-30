import { STATE_KINDS, movedBy } from './changes';

describe('what a write changed', () => {
  it('is everything after a draft was made live', () => {
    expect(movedBy('/api/v2/system/rule_draft/apply')).toEqual(STATE_KINDS);
  });

  it('is people and values after somebody decided about data', () => {
    expect(movedBy('/api/v2/system/data_decision/yes')).toEqual([
      'people',
      'values',
    ]);
  });

  it('is nothing after a draft was only checked', () => {
    expect(movedBy('/api/v2/system/rule_draft/check')).toEqual([]);
    expect(movedBy('/api/v2/system/rule_draft/check?change_id=a')).toEqual([]);
  });
});
