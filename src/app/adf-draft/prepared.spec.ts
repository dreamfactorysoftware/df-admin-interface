import type { DraftCaller, RoleLine } from './draft-model';
import { bodyOf, newCaller } from './draft-model';
import {
  KeptAnswer,
  RoleNow,
  callersIn,
  closedOf,
  preparedOf,
} from './prepared';

const TABLES = ['claims', 'members'];
const line = (table: string, can: string, more: object = {}) => ({
  service: 'shop',
  component: `_table/${table}/*`,
  can,
  filters: [],
  requestorMask: 3,
  ...more,
});
const LIST = {
  service: 'shop',
  component: '_table/',
  can: 'r',
  filters: [],
  requestorMask: 3,
};
const region = { name: 'region', operator: '=', value: '3' };
const NEW = {
  name: 'Prepared by Claude: Loans',
  roles: [
    {
      ref: 'r1',
      id: null,
      name: 'Loans',
      description: 'For loans',
      access: [
        line('claims', 'r', { filters: [region], filterOp: 'AND' }),
        LIST,
      ],
    },
  ],
  keys: [{ ref: 'k1', id: null, name: 'Loans', role: 'r1' }],
  limits: [
    { role: 'r1', calls: 60, per: 'minute' },
    { role: 'r1', calls: 1000, per: 'day' },
  ],
  data: [
    {
      role: 'r1',
      service: 'shop',
      table: 'claims',
      column: 'email',
      gets: 'real' as const,
      why: 'Letters',
      ai: true,
    },
  ],
};
const kept = (draft: object, more: object = {}): KeptAnswer => ({
  id: 'a1',
  draft: draft as KeptAnswer['draft'],
  callers: [{ role: 'r1', key: 'k1', kind: 'agent', name: 'Loans' }],
  ...more,
});
const NOW: RoleNow = {
  rights: 'abc',
  name: 'Loans role',
  callers: [
    { id: 'key:4', name: 'Loans' },
    { id: 'key:5', name: 'Batch' },
  ],
  lines: [
    {
      service: 'shop',
      component: '_table/claims/*',
      verbMask: 1,
      requestorMask: 1,
      filters: [region],
      filterOp: 'AND',
    } as RoleLine,
  ],
  access: {},
  limit: { rate: 5, period: 'minute' },
};
const read = (answer: KeptAnswer, now: RoleNow | null = NOW) =>
  callersIn(
    answer,
    () => now,
    name => (name === 'shop' ? 'tables' : null),
    () => TABLES
  );
const callersOf = (answer: KeptAnswer, now?: RoleNow | null) => {
  const found = read(answer, now);
  if (!Array.isArray(found)) throw new Error(found.why);
  return found.map((one, i) => newCaller(i + 1, one));
};
const sent = (callers: DraftCaller[]) =>
  bodyOf(
    callers,
    {
      tables: () => TABLES,
      columns: () => [{ name: 'email', stands: 'personal', kind: 'email' }],
    } as never,
    () => false
  );

describe('a draft that was kept for a person', () => {
  it('is sent as it was prepared, nothing less', () => {
    const [caller] = callersOf(kept(NEW));
    expect(caller).toMatchObject({ name: 'Loans', kind: 'agent' });
    const body = sent([caller]);
    expect(body.limits.map(({ calls, per }) => [calls, per])).toEqual([
      [60, 'minute'],
      [1000, 'day'],
    ]);
    expect(body.roles[0]).toMatchObject({
      id: null,
      name: 'Loans',
      description: 'For loans',
    });
    for (const one of NEW.roles[0].access) {
      expect(body.roles[0].access).toContainEqual(one);
    }
    expect(body.data).toEqual([
      expect.objectContaining({
        column: 'email',
        gets: 'real',
        why: 'Letters',
        ai: true,
      }),
    ]);
  });

  const change = (more: object = {}) => ({
    ...NEW,
    roles: [
      {
        ref: 'r1',
        id: 7,
        basedOn: 'abc',
        access: [{ ...line('claims', 'ru'), filters: null }],
        ...more,
      },
    ],
    keys: [],
    limits: [],
    data: [],
    for: ['key:5'],
  });

  it('changes a caller that is there, and leaves what it does not name', () => {
    const [caller] = callersOf(kept(change()));
    expect(caller).toMatchObject({
      name: 'Batch',
      existing: { role: 7, caller: 'key:5', rights: 'abc' },
      limit: NOW.limit,
      touched: ['shop'],
    });
    expect(caller.access['shop'].tables['claims']).toMatchObject({
      verbs: ['read', 'change'],
      filters: [region],
    });
    const [gone] = callersOf(kept(change({ access: [], remove: ['shop'] })));
    expect(sent([gone]).roles[0].remove).toEqual(['shop']);
  });

  it('is out of date once somebody changed the role or the API is gone', () => {
    const changed = { why: 'changed' };
    expect(read(kept(change({ basedOn: 'older' })))).toEqual(changed);
    expect(read(kept(change()), null)).toEqual(changed);
    const access = [{ ...line('claims', 'r'), service: 'gone' }];
    expect(read(kept(change({ access })))).toEqual(changed);
  });

  it.each([
    [
      'an end of what is decided',
      { data: [{ ...NEW.data[0], until: '2027-01-01' }] },
    ],
    ['a role without a key', { keys: [] }],
    ['two keys for one role', { keys: [NEW.keys[0], NEW.keys[0]] }],
    ['an owner of the key', { keys: [{ ...NEW.keys[0], contactId: 3 }] }],
    [
      'access to every API',
      {
        roles: [
          {
            ...NEW.roles[0],
            access: [{ ...line('claims', 'r'), service: null }],
          },
        ],
      },
    ],
  ])('says so where it has %s, which has no place here', (_, more) => {
    expect(read(kept({ ...NEW, ...more }))).toEqual({ why: 'more' });
  });

  it('says what became of it, and that a server of before says nothing', () => {
    const used = { by: 'Dana', at: '2026-12-01T10:00:00Z', changeId: 'c1' };
    expect(closedOf({ id: 'a', state: 'used', used })).toEqual({
      why: 'used',
      by: 'Dana',
      at: used.at,
      change: 'c1',
    });
    const live = { changeId: 'c1', notes: [{ about: 'leaves', text: 'x' }] };
    expect(closedOf({ id: 'a', state: 'used', used, live })).toMatchObject({
      change: 'c1',
      noted: true,
    });
    expect(closedOf({ id: 'a', state: 'replaced', replacedBy: 'b' })).toEqual({
      why: 'replaced',
      by: 'b',
    });
    expect(closedOf(kept(NEW))).toBeNull();
  });

  it('knows who prepared it', () => {
    const madeBy = { name: 'Dana', client: 'Claude', ai: true };
    expect(preparedOf(kept(NEW, { madeBy, notes: ['x'] }))).toEqual({
      id: 'a1',
      name: 'Dana',
      client: 'Claude',
      ai: true,
      title: 'Prepared by Claude: ',
      notes: ['x'],
    });
  });
});
