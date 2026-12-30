import { columnCount, notCheckedToo } from './column-count';
import { ReadPeriod, readPeriod } from './read-period';

const NOW = Date.parse('2026-12-26T22:00:00Z');
const say = (over: Partial<ReadPeriod>) =>
  readPeriod(
    {
      reads: 16,
      notKnown: 0,
      since: new Date('2026-12-26T01:22:00Z'),
      days: 30,
      ...over,
    },
    date => date.toISOString().slice(0, 16),
    NOW
  );

describe('readPeriod', () => {
  it('never says a longer time than the record has', () => {
    expect(say({}).known).toEqual({
      key: 'readPeriod.since',
      params: { count: '16', when: '2026-12-26T01:22' },
    });
    const old = new Date('2026-01-01T00:00:00Z');
    expect(say({ since: old }).known).toEqual({
      key: 'readPeriod.days',
      params: { count: '16', days: 30 },
    });
  });

  it('says what came before the record, and calls it earlier only when it was', () => {
    expect(say({ notKnown: 94, earlier: true }).notKnown).toEqual({
      key: 'readPeriod.earlier',
      params: { count: '94' },
    });
    expect(say({ notKnown: 1 }).notKnown?.key).toBe('readPeriod.moreOne');
    expect(
      say({ notKnown: 2, earlier: true, byAdmins: true }).notKnown?.key
    ).toBe('readPeriod.earlierAdmins');
    expect(say({}).notKnown).toBeNull();
  });

  it('tells no call from calls that cannot be told apart', () => {
    expect(say({ reads: 0 }).known.key).toBe('readPeriod.noneSince');
    expect(say({ reads: 1 }).known.key).toBe('readPeriod.sinceOne');
    expect(say({ reads: null, notKnown: 3 })).toEqual({
      known: { key: 'readPeriod.notTold', params: {} },
      notKnown: null,
    });
  });
});

describe('columnCount', () => {
  it('is one sum with its two parts', () => {
    expect(columnCount(5, 7)).toEqual({
      key: 'columnCount.both',
      params: { all: 12, personal: 5, review: 7 },
    });
    expect(columnCount(1, 0)?.key).toBe('columnCount.personalOne');
    expect(columnCount(0, 7)?.key).toBe('columnCount.review');
    expect(columnCount(0, 0)).toBeNull();
    expect(notCheckedToo(19)?.params).toEqual({ count: 19 });
    expect(notCheckedToo(0)).toBeNull();
  });
});
