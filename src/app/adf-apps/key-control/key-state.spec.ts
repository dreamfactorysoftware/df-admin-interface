import { aCall, aCaller } from 'src/app/shared/calls/calls-testing';
import { Used } from 'src/app/shared/calls/calls.types';
import {
  KeyFacts,
  dayAndTime,
  keyState,
  newKeyCalled,
  refusalOpen,
  replacedIn,
  stopIn,
  tablesWithout,
  triesIn,
  useIn,
  whoStopped,
} from './key-state';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);
const key = (more: Partial<KeyFacts> = {}): KeyFacts => ({
  active: true,
  roleId: 1,
  roleActive: true,
  usageKnown: true,
  lastUsedAt: ago(5),
  lastDeniedAt: null,
  changedAt: ago(500),
  roleChangedAt: ago(400),
  ownRefusalAt: null,
  ...more,
});

describe('keyState', () => {
  it.each<[string, Partial<KeyFacts>, string]>([
    ['working', {}, 'ok'],
    ['waiting', { lastUsedAt: null }, 'warn'],
    [
      'waiting',
      { lastUsedAt: null, lastDeniedAt: ago(9), ownRefusalAt: ago(9) },
      'warn',
    ],
    [
      'working',
      {
        lastUsedAt: null,
        lastDeniedAt: ago(9),
        changedAt: ago(5),
        look: false,
      },
      'ok',
    ],
    ['working', { lastUsedAt: null, usageKnown: false }, 'ok'],
    ['refused', { lastDeniedAt: ago(3) }, 'open'],
    ['partly', { lastDeniedAt: ago(3), look: false }, 'ok'],
    // Refused for the key it had before.
    [
      'working',
      {
        lastDeniedAt: ago(3),
        look: false,
        week: { ok: 3, refused: 0, atLeast: false },
      },
      'ok',
    ],
    [
      'tested',
      {
        lastDeniedAt: ago(3),
        look: false,
        week: { ok: 0, refused: 0, atLeast: false, fresh: 'tested' },
      },
      'warn',
    ],
    ['refused', { lastDeniedAt: ago(3), look: true }, 'open'],
    ['refused', { look: true }, 'open'],
    [
      'refused',
      { look: true, week: { ok: 3, refused: 9, atLeast: false } },
      'open',
    ],
    // The dates count tests as well, the log does not.
    [
      'working',
      {
        lastDeniedAt: ago(3),
        look: false,
        week: { ok: 9, refused: 0, atLeast: false },
      },
      'ok',
    ],
    ['stopped', { active: false, look: true }, 'idle'],
    ['roleOff', { roleActive: false, look: true }, 'idle'],
    ['stopped', { active: false }, 'idle'],
    ['stoppedCalled', { active: false, lastDeniedAt: ago(3) }, 'idle'],
    ['roleOff', { roleActive: false }, 'idle'],
    ['roleOff', { roleActive: false, lastDeniedAt: ago(3) }, 'idle'],
    ['noRole', { roleId: null, lastDeniedAt: ago(3) }, 'idle'],
    ['builtIn', { roleId: null, builtIn: true }, 'idle'],
  ])('is %s for %j', (word, more, light) => {
    expect(keyState(key(more), NOW)).toEqual({ word, light });
  });
});

it('says how much of a key that mostly works was refused', () => {
  const week = { ok: 113, refused: 13, atLeast: false };
  expect(keyState(key({ look: true, week }), NOW)).toEqual({
    word: 'some',
    light: 'warn',
    refused: '13',
  });
});

it('keeps the first try of both keys', () => {
  const at = (minutes: number, more = {}) =>
    aCall({ at: ago(minutes), console: true, reason: null, ...more });
  const old = { reason: 'old_key', status: 400 } as const;
  const ok = { status: 200, outcome: 'ok' } as const;
  expect(
    triesIn([at(1, ok), at(5, ok), at(6), at(7, old), at(2, old)])
  ).toEqual({
    old: { status: 400, at: ago(7) },
    fresh: { status: 200, at: ago(5) },
  });
  expect(triesIn([at(6)]).fresh?.status).toBe(401);
  expect(triesIn([])).toEqual({ old: null, fresh: null });
});

describe('refusalOpen', () => {
  const open = (more: Partial<KeyFacts>) => refusalOpen(key(more), NOW);

  it('ends when the key or its role was changed since', () => {
    const lastDeniedAt = ago(30);
    expect(open({ lastDeniedAt })).toBe(true);
    expect(open({ lastDeniedAt, changedAt: ago(20) })).toBe(false);
    expect(open({ lastDeniedAt, roleChangedAt: ago(20) })).toBe(false);
  });

  it('does not count for a stopped key whether its role was changed', () => {
    expect(
      open({ active: false, lastDeniedAt: ago(3), roleChangedAt: ago(1) })
    ).toBe(true);
  });

  it('ends after a week', () => {
    expect(open({ lastDeniedAt: ago(8 * 24 * 60), changedAt: null })).toBe(
      false
    );
  });

  it('leaves out the check of this page', () => {
    const at = ago(3);
    expect(open({ active: false, lastDeniedAt: at, ownRefusalAt: at })).toBe(
      false
    );
    expect(open({ active: false, lastDeniedAt: at, changedAt: at })).toBe(
      false
    );
  });
});

describe('tablesWithout', () => {
  const rows = [
    ['_table/claims/*', 1],
    ['_table/members', 1],
  ].map(([component, verbMask]) => ({
    service: 'claims',
    component: component as string,
    verbMask: verbMask as number,
    requestorMask: 1,
  }));

  it('lists what cannot be read in full', () => {
    const tables = ['claims', 'members', 'plans'];
    expect(tablesWithout(rows, 'claims', tables, 1)).toEqual([
      'members',
      'plans',
    ]);
    expect(tablesWithout(rows, 'claims', tables, 2)).toEqual(tables);
  });
});

describe('who stopped a key', () => {
  const entry = (more: object) =>
    ({
      action: 'changed',
      actor: null,
      via: null,
      changes: [],
      ...more,
    }) as any;
  const active = (value: unknown) => [{ field: 'is_active', new: value }];

  it('takes the newest change of the state', () => {
    const stop = entry({ changes: active(false) });
    const other = entry({ changes: [{ field: 'name' }] });
    expect(stopIn([other, stop, entry({ changes: active(true) })])).toBe(stop);
    expect(stopIn([entry({ changes: active(true) }), stop])).toBeNull();
    expect(stopIn([])).toBeNull();
  });

  it('does not call a key stopped that was made that way', () => {
    expect(
      stopIn([entry({ action: 'created', changes: active(false) })])
    ).toBeNull();
  });

  it('finds when the key was replaced, not when it was made', () => {
    const secret = [{ field: 'api_key', secret: true }];
    const replaced = entry({ changes: secret });
    const made = entry({ action: 'created', changes: secret });
    const other = entry({ changes: active(true) });
    expect(replacedIn([other, replaced, made])).toBe(replaced);
    expect(replacedIn([other, made])).toBeNull();
    // An older key had the same id.
    expect(replacedIn([made, replaced])).toBeNull();
  });

  it('names the person, or the way it was done', () => {
    expect(whoStopped(entry({ actor: 'Noel' }))).toMatchObject({
      key: 'person',
    });
    expect(whoStopped(entry({ via: 'console' })).key).toBe('commandLine');
    expect(whoStopped(entry({ via: 'CI' })).key).toBe('key');
    expect(whoStopped(entry({})).key).toBe('unknown');
    const own = entry({ actor: 'Noel', actorId: 3 });
    expect(whoStopped(own, 3).key).toBe('you');
    expect(whoStopped(own, 4).key).toBe('person');
  });

  it('counts calendar days', () => {
    const now = new Date(2026, 11, 25, 0, 30);
    const keyOf = (date: Date) => dayAndTime(date, now).key;
    expect(keyOf(new Date(2026, 11, 26, 0, 20))).toBe('apps.when.tomorrow');
    expect(keyOf(new Date(2026, 11, 25, 0, 10))).toBe('apps.when.today');
    expect(keyOf(new Date(2026, 11, 24, 23, 50))).toBe('apps.when.yesterday');
    expect(keyOf(new Date(2026, 11, 23, 23, 50))).toBe('apps.when.on');
  });
});

describe('who still calls with a key', () => {
  const from = ago(30 * 1440);
  const caller = aCaller({
    lastUsedAt: ago(9),
    createdAt: ago(9000),
    topServices: [{ service: 'claims', requests: 4 }],
  });
  const row = (more: Partial<Used>) =>
    ({
      appId: 1,
      service: 'claims',
      ok: 0,
      refused: 0,
      limited: 0,
      failed: 0,
      lastAt: null,
      ...more,
    }) as Used;
  const log = (rows: Used[], since: Date) => ({
    rows,
    since,
    truncated: false,
  });

  it('leaves tests out where the log knows them', () => {
    const tested = [row({ tried: 4 })];
    expect(useIn(caller, log(tested, ago(9500)), ago(9000))).toEqual({
      apis: [],
      since: '',
      lastAt: null,
      unused: true,
    });
  });

  it('says since when it counts, and keeps older callers', () => {
    const old = aCaller({ ...caller, lastUsedAt: ago(700) });
    const use = useIn(
      old,
      log([row({ service: 'files', ok: 2, lastAt: ago(3) })], ago(600)),
      from
    );
    expect(use).toMatchObject({
      apis: [
        { service: 'files', calls: 2 },
        { service: 'claims', calls: null },
      ],
      lastAt: ago(3),
      unused: false,
    });
    expect(use?.since).not.toBe('');
  });

  it('has the older statistics without a log', () => {
    expect(useIn(caller, null, from)).toMatchObject({
      apis: [{ service: 'claims', calls: 4 }],
      lastAt: ago(9),
    });
  });

  it('takes a call for one with the new key only when it was', () => {
    const at = (minute: number) => new Date(2026, 0, 5, 9, minute);
    const old = {
      id: 1,
      works: true,
      ended: false,
      replacedAt: at(0),
      endsAt: at(30),
      lastAt: at(5),
      from: '',
      newAt: null,
    };
    expect(newKeyCalled([at(5)], old)).toBe(false);
    expect(newKeyCalled([at(5)], { ...old, newAt: at(5) })).toBe(true);
    expect(newKeyCalled([at(31)], old)).toBe(true);
    expect(newKeyCalled([at(5)], undefined)).toBe(true);
    expect(newKeyCalled([], undefined)).toBe(false);
  });
});
