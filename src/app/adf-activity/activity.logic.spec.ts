import { KeyUse } from '../shared/news/news.types';
import { aCall } from '../shared/calls/calls-testing';
import { countOf } from '../shared/calls/call-counts';
import { Used } from '../shared/calls/calls.types';
import {
  callRows,
  matchesKey,
  needsLook,
  periodStart,
  shortTime,
  sortKeys,
  toCsv,
  totals,
} from './activity.logic';

const now = new Date(2026, 11, 25, 15, 0);
const key = (name: string, extra: Partial<KeyUse> = {}): KeyUse => ({
  id: 1,
  name,
  active: true,
  roleActive: true,
  createdAt: null,
  builtIn: false,
  lastUsedAt: null,
  lastService: null,
  lastStatus: null,
  lastDeniedAt: null,
  calledWhileStopped: false,
  refusalOpen: false,
  calls: 0,
  services: [],
  ...extra,
  others: {
    lastUsedAt: extra.lastUsedAt ?? null,
    lastDeniedAt: extra.lastDeniedAt ?? null,
    calls: extra.calls ?? 0,
    ...extra.others,
  },
});

describe('activity', () => {
  it('writes a time the way people say it', () => {
    expect(shortTime(new Date(2026, 11, 25, 0, 5), now)).toBe('Today 00:05');
    expect(shortTime(new Date(2026, 11, 24, 23, 59), now)).toBe(
      'Yesterday 23:59'
    );
    expect(shortTime(new Date(2026, 11, 3, 9, 7), now)).toBe('Dec 3, 09:07');
    expect(shortTime(new Date(2025, 11, 3, 9, 7), now)).toBe(
      'Dec 3, 2025, 09:07'
    );
    expect(shortTime(null, now)).toBe('');
  });

  it('answers whether a key was used today', () => {
    const today = key('a', { lastUsedAt: new Date(2026, 11, 25, 0, 1) });
    const yesterday = key('b', { lastUsedAt: new Date(2026, 11, 24, 23, 59) });
    expect(matchesKey(today, 'today', now)).toBe(true);
    expect(matchesKey(yesterday, 'today', now)).toBe(false);
    expect(matchesKey(key('c'), 'unused', now)).toBe(true);
  });

  it('puts refused keys first and built-in ones last', () => {
    const refused = key('refused', {
      lastDeniedAt: new Date(2026, 11, 24),
      refusalOpen: true,
    });
    const used = key('used', { lastUsedAt: now });
    const builtIn = key('admin', { builtIn: true, lastUsedAt: now });
    expect(
      sortKeys([builtIn, key('idle'), used, refused], now).map(k => k.name)
    ).toEqual(['refused', 'used', 'idle', 'admin']);
    expect(needsLook({ ...refused, refusalOpen: false }, now)).toBe(false);
    expect(needsLook({ ...refused, active: false }, now)).toBe(false);
  });

  it('leaves a stopped key and a role that is off in their place', () => {
    const denied = { lastDeniedAt: new Date(2026, 11, 25), refusalOpen: true };
    const stopped = key('b', {
      ...denied,
      active: false,
      calledWhileStopped: true,
    });
    const off = key('c', { ...denied, roleActive: false });
    expect([stopped, off].map(k => needsLook(k, now))).toEqual([false, false]);
    expect(
      sortKeys([stopped, off, key('a', { lastUsedAt: now })], now)[0].name
    ).toBe('a');
  });

  it('exports text that opens as text', () => {
    expect(toCsv([['a,b', 'say "x"', -3, '=1+1', null]])).toBe(
      `"a,b","say ""x""",-3,'=1+1,`
    );
  });
});

describe('activity of single calls', () => {
  const used = (extra: Partial<Used>): Used => ({
    appId: 4,
    caller: 'Claims dashboard',
    roleId: 7,
    service: 'claims',
    table: 'members',
    verb: 'GET',
    ok: 0,
    refused: 0,
    limited: 0,
    failed: 0,
    rows: 0,
    lastAt: null,
    ...extra,
  });
  const rows = [
    used({ ok: 61, failed: 1, lastAt: new Date(2026, 11, 25) }),
    used({ table: 'ssn_vault', refused: 12, lastAt: new Date(2026, 11, 24) }),
    used({ appId: 5, caller: 'Portal', service: 'lending', limited: 3 }),
    used({ appId: null, caller: null, refused: 2 }),
  ];

  it('adds up, per key as per API', () => {
    const [first, second] = totals(rows, 'key');
    expect(first).toMatchObject({ calls: 74, ok: 61, refused: 12, failed: 1 });
    expect(first.lastAt).toEqual(new Date(2026, 11, 25));
    expect(second).toMatchObject({ name: 'Portal', calls: 3 });
    const calls = (by: 'key' | 'api') =>
      totals(rows, by).reduce((sum, total) => sum + total.calls, 0);
    // Also those that nobody can be named for: they are in the list.
    expect(calls('key')).toBe(countOf(rows).calls);
    expect(calls('api')).toBe(calls('key'));
  });

  it('does not add a deleted key to the one that has its number now', () => {
    const [first, second] = totals(
      [
        used({ ok: 5 }),
        used({ ok: 2, caller: 'Old dashboard', keyDeleted: true }),
      ],
      'key'
    );
    expect(first).toMatchObject({ name: 'Claims dashboard', calls: 5 });
    expect(second).toMatchObject({
      name: 'Old dashboard',
      calls: 2,
      keyDeleted: true,
    });
  });

  it('has no line for a key that was only tested', () => {
    expect(totals([used({ tests: 3 })], 'key')).toEqual([]);
  });

  it('starts a period to the minute, also the last 24 hours', () => {
    expect(periodStart(1, now)).toEqual(new Date(2026, 11, 24, 15, 0));
    expect(periodStart(7, now)).toEqual(new Date(2026, 11, 18, 15, 0));
  });

  it('writes a line per call with its path and number', () => {
    const [head, line] = callRows([aCall({ console: true })]);
    expect(line).toHaveLength(head.length);
    const at = head.indexOf('Personal fields covered');
    expect(line.slice(at, at + 2)).toEqual(['not known', 'not known']);
    const [, told] = callRows([
      aCall({ maskedFields: ['ssn', 'email'], realFields: [] }),
    ]);
    expect(told.slice(at, at + 2)).toEqual(['ssn email', 'none']);
    expect(line).toEqual(
      expect.arrayContaining(['claims/_table/ssn_vault', '7f3a9c21', 'yes'])
    );
  });
});
