import { aCall } from 'src/app/shared/calls/calls-testing';
import type { Call, Used } from 'src/app/shared/calls/calls.types';
import {
  Rights,
  effectOf,
  effectWords,
  lastOf,
  touches,
  verdict,
} from './role-effect';
import { RoleRow } from './role-rows';

const row = (component: string, verbMask = 1, extra = {}): RoleRow => ({
  service: 'claims',
  component,
  verbMask,
  requestorMask: 1,
  filtered: false,
  filters: '',
  ...extra,
});
const role = (...rows: RoleRow[]): Rights => ({ active: true, rows });
const answered = (extra: Partial<Call> = {}) =>
  aCall({
    resource: '_table/members',
    table: 'members',
    outcome: 'ok',
    status: 200,
    reason: null,
    query: 'limit=5',
    ...extra,
  });
const members = role(row('_table/members/*'));

describe('verdict', () => {
  it('compares the exact path with the rows before and after', () => {
    expect(verdict(members, role(), answered())).toBe('refused');
    expect(verdict(members, members, answered())).toBe('passes');
    const single = role(row('_table/members/*', 0), row('_table/members'));
    expect(verdict(members, single, answered())).toBe('passes');
    expect(
      verdict(members, single, answered({ resource: '_table/members/7' }))
    ).toBe('refused');
  });

  it('leaves out what the saved role refuses already', () => {
    expect(verdict(role(), role(), answered())).toBe('passes');
    expect(verdict({ ...members, active: false }, role(), answered())).toBe(
      'passes'
    );
  });

  it('counts every call when the role is switched off', () => {
    expect(verdict(members, { ...members, active: false }, answered())).toBe(
      'refused'
    );
  });

  it('is not certain about records, related tables and scripts', () => {
    const some = role(
      row('_table/members/*', 1, { filtered: true, filters: 'state = IL' })
    );
    expect(verdict(members, some, answered())).toBe('records');
    expect(verdict(some, some, answered())).toBe('passes');
    expect(verdict(members, some, answered({ resource: '_schema' }))).toBe(
      'passes'
    );
    expect(verdict(some, members, answered())).toBe('passes');

    const both = role(row('_table/members/*'), row('_table/claims/*'));
    const related = answered({ query: 'related=claims_by_member_id' });
    expect(verdict(both, members, related)).toBe('related');
    expect(verdict(both, members, answered())).toBe('passes');

    const scripts = role(row('_table/members/*', 1, { requestorMask: 3 }));
    const only = role(row('_table/members/*', 1, { requestorMask: 2 }));
    expect(verdict(scripts, only, answered())).toBe('scripts');
  });
});

describe('verdict on calls of an admin', () => {
  const signedIn = answered({ userId: 1 });

  it('leaves them out, as no role applies to an admin', () => {
    expect(verdict(members, role(), signedIn, new Set([1]))).toBe('passes');
    expect(verdict(members, role(), signedIn, new Set([2]))).toBe('refused');
  });

  it('is not certain while the admins are not known', () => {
    expect(verdict(members, role(), signedIn, null)).toBe('admins');
    expect(verdict(members, role(), answered(), null)).toBe('refused');
  });
});

describe('touches', () => {
  it('is about one API and one method', () => {
    const more = role(row('_table/members/*', 3));
    expect(touches(members, more, 'claims', 'POST')).toBe(true);
    expect(touches(members, more, 'claims', 'GET')).toBe(false);
    expect(touches(members, role(), 'lending', 'GET')).toBe(false);
  });
});

describe('effectOf and its words', () => {
  const now = new Date(2026, 11, 25, 20, 0);
  const at = (hours: number, minutes: number) =>
    new Date(2026, 11, 25, hours, minutes);

  it('counts, names and dates the calls', () => {
    const calls = [
      answered({ id: 1, at: at(17, 52) }),
      answered({ id: 2, at: at(9, 0) }),
    ];
    const effect = effectOf(calls, false, members, role())!;
    expect(effectWords(effect, now)).toEqual([
      {
        key: 'roles.effect.refusedMany',
        params: {
          count: '2',
          who: 'Claims dashboard',
          what: 'members',
          last: 'today 17:52',
        },
      },
    ]);
    expect(effect.refused.filter).toEqual({
      appId: 4,
      service: 'claims',
      table: 'members',
      verb: 'GET',
    });
  });

  it('says nothing when no call is affected', () => {
    expect(effectOf([answered()], false, members, members)).toBeNull();
  });

  it('says at least when not all calls were read', () => {
    const effect = effectOf([answered()], true, members, role())!;
    expect(effectWords(effect, now)[0].key).toBe('roles.effect.atLeastOne');
  });

  it('names several and says what is not certain', () => {
    const both = role(row('_table/members/*'), row('_table/claims/*'));
    const calls = [
      answered({ table: 'claims', resource: '_table/claims', caller: 'A' }),
      answered({ table: 'claims', resource: '_table/claims', caller: 'B' }),
      answered({ table: 'claims', resource: '_table/claims', caller: 'C' }),
      answered({ query: 'related=claims_by_member_id' }),
    ];
    const effect = effectOf(calls, false, both, members)!;
    const [first, second] = effectWords(effect, now);
    expect(first.params).toMatchObject({ who: 'A and 2 other callers' });
    expect(second).toEqual({
      key: 'roles.effect.more',
      params: { count: '1' },
    });
    expect(
      effectWords(effectOf(calls.slice(3), false, both, members)!)
    ).toEqual([
      expect.objectContaining({ key: 'roles.effect.unsureOne' }),
      { key: 'roles.effect.why.related' },
    ]);
  });
});

describe('lastOf', () => {
  const used = (extra: Partial<Used>): Used => ({
    appId: 4,
    caller: 'A',
    roleId: 7,
    service: 'claims',
    table: 'members',
    verb: 'GET',
    ok: 1,
    refused: 0,
    limited: 0,
    failed: 0,
    rows: 1,
    lastAt: new Date(2026, 0, 2),
    ...extra,
  });

  it('takes the newest call that was let through', () => {
    const newer = new Date(2026, 0, 3);
    expect(lastOf([used({}), used({ lastAt: newer })])).toEqual({
      at: newer,
      before: false,
    });
    expect(lastOf([used({ ok: 0, refused: 2 })])).toBeNull();
  });

  it('knows when the last call was a refused one', () => {
    const at = new Date(2026, 0, 2);
    expect(lastOf([used({ refused: 1, lastRefusedAt: at })])).toEqual({
      at,
      before: true,
    });
  });
});
