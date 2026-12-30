import { activityParams } from './activity-params';
import { usedByTest } from './call-counts';
import { ending, joinBursts, within } from './call-words';
import { aCall, aChange } from './calls-testing';
import { changeTitle } from './change-words';
import { earlier, others, periodWith, tested } from './nearest-calls';
import { addressFacts } from './df-address-facts.service';

const now = new Date(2026, 11, 26, 9, 0);
const real = {
  ...usedByTest(aCall()),
  test: undefined,
  tests: 0,
  ok: 15,
  refused: 0,
};
const counted = {
  rows: [real, usedByTest(aCall({ console: true }))],
  atLeast: false,
  tests: 'all' as const,
  recorded: {},
};

describe('what there is instead of an empty list', () => {
  const last = aCall({ at: new Date(2026, 11, 25, 23, 9) });

  it('names the last call and how many there are in that period', () => {
    expect(periodWith(last.at, now)).toBe(1);
    expect(earlier({ console: false }, last, counted, now)?.text).toBe(
      'Last call yesterday 23:09, 15 in 24 hours'
    );
    expect(periodWith(new Date(2026, 1, 1), now)).toBeNull();
  });

  it('counts calls that ended another way by the rule of the list', () => {
    const refused = { outcome: ['refused' as const] };
    expect(others({ ...refused, console: false }, counted)?.text).toBe(
      '15 calls that ended another way'
    );
    expect(others(refused, { ...counted, tests: null })).toBeNull();
  });

  it('links to the tests that are hidden', () => {
    const page = { rows: [aCall({ console: true })], before: null };
    expect(tested({ appId: 4, console: false }, page)).toMatchObject({
      text: '1 test',
      params: { key: 4, tests: 1 },
    });
  });
});

describe('the address of Activity', () => {
  it('asks for calls, for tests, or for what pages read', () => {
    expect(activityParams({})['tests']).toBeUndefined();
    expect(activityParams({ console: false })['tests']).toBe(0);
    expect(activityParams({ console: true })['tests']).toBe(1);
    expect(activityParams({ console: true, lookup: true })).toMatchObject({
      tests: undefined,
      pages: 1,
    });
  });
});

describe('calls in one go', () => {
  const at = (id: number, second: number, extra = {}) =>
    aCall({
      id,
      at: new Date(2026, 11, 25, 14, 0, second),
      outcome: 'ok',
      status: 200,
      reason: null,
      rows: 5,
      ...extra,
    });

  it('are one line, in the order of time', () => {
    const lines = joinBursts([
      at(9, 50),
      at(8, 12),
      at(7, 11, { table: 'loan', resource: '_table/loan' }),
      at(6, 11),
      at(5, 10),
    ]);
    expect(lines.map(({ id, calls }) => [id, calls.length])).toEqual([
      ['9', 1],
      ['8', 3],
      ['7', 1],
    ]);
    const { calls } = lines[1];
    expect(ending(lines[1], within(calls))).toBe(
      '3 answered in 2 seconds, 15 rows'
    );
  });

  it('are not joined when there are only two', () => {
    expect(joinBursts([at(2, 1), at(1, 0)])).toHaveLength(2);
  });
});

describe('a key with a new value', () => {
  it('is replaced, not just changed', () => {
    const key = (field: string) =>
      aChange({ type: 'key', changes: [{ field, old: null, new: null }] });
    expect(changeTitle(key('api_key'))).toBe('Replaced key');
    expect(changeTitle(key('is_active'))).toBe('Changed key');
  });
});

describe('what is known of an address', () => {
  const row = (address: string, firstAt: string) => ({ address, firstAt });
  const meta = {
    recorded: true,
    since: '2026-12-20 00:00:00',
    truncated: false,
    withoutAddress: { calls: 0, lastAt: null },
  };
  const today = new Date(2026, 11, 26, 12, 0);

  it('says what sets it apart', () => {
    const only = [row('192.0.2.7', '2026-12-26 11:00:00')];
    expect(
      addressFacts('192.0.2.7', { resource: only, meta }, '192.0.2.7', today)
    ).toEqual([
      'the only address of this key',
      'first seen today',
      'same as yours now',
    ]);
    // Behind a proxy every caller has the same private one.
    const inside = [row('10.0.0.1', '2026-12-21 11:00:00')];
    expect(
      addressFacts('10.0.0.1', { resource: inside, meta }, '10.0.0.1', today)[1]
    ).toContain('a proxy that does not tell callers apart');
  });

  it('is silent about what the log cannot tell', () => {
    const two = [
      row('192.0.2.7', '2026-12-26 11:00:00'),
      row('192.0.2.8', '2026-12-21 11:00:00'),
    ];
    const short = { ...meta, since: '2026-12-26 10:00:00' };
    const facts = (resource: typeof two, m: object) =>
      addressFacts('192.0.2.7', { resource, meta: m }, undefined, today);
    expect(facts(two, short)).toEqual([]);
    expect(facts(two, { ...meta, truncated: true })).toEqual([]);
    expect(addressFacts('192.0.2.7', null, undefined, today)).toEqual([]);
  });
});
