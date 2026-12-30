import type {
  RealValues,
  ValuesCaller,
} from 'src/app/shared/access/real-values';
import {
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { countBy } from 'src/app/shared/calls/call-counts';
import type { Used } from 'src/app/shared/calls/calls.types';
import { Caller } from 'src/app/shared/access/access.types';
import {
  LimitRecord,
  describeUse,
  describeWhen,
  limitOn,
  personalData,
} from './hub.logic';

const NOW = new Date(2026, 11, 25, 15, 0);
const caller = (extra: Partial<Caller> = {}): Caller => ({
  keyId: 4,
  name: 'Claims dashboard',
  apiKey: 'k',
  active: true,
  roleId: 1,
  roleName: 'Claims analyst',
  roleActive: true,
  rows: [
    {
      service: 'claims',
      component: '_table/members/*',
      verbMask: 1,
      requestorMask: 1,
    },
  ],
  calls: 0,
  lastUsedAt: null,
  lastDeniedAt: null,
  lastService: null,
  neverUsed: true,
  topServices: [],
  usageKnown: true,
  ...extra,
});
const keys = (texts: { key: string }[]) =>
  texts.map(text => text.key.replace('services.hub.', ''));

describe('describeWhen', () => {
  it.each([
    [new Date(2026, 11, 25, 14, 2), 'today', { time: '14:02' }],
    [new Date(2026, 11, 24, 23, 59), 'yesterday', { time: '23:59' }],
    [new Date(2026, 11, 3, 9, 0), 'on', { date: 'Dec 3' }],
    [new Date(2025, 11, 3, 9, 0), 'on', { date: 'Dec 3, 2025' }],
  ])('names %s', (date, key, params) => {
    expect(describeWhen(date, NOW)).toEqual({
      key: `services.hub.when.${key}`,
      params,
    });
  });
});

describe('limitOn', () => {
  const limit = (extra: Partial<LimitRecord>): LimitRecord => ({
    id: 1,
    type: 'instance.service',
    rate: 60,
    period: 'minute',
    isActive: true,
    serviceId: 10,
    roleId: null,
    ...extra,
  });

  it('names the one a call meets first', () => {
    const limits = [
      limit({ id: 1 }),
      limit({ id: 2, rate: 600, period: 'hour' }),
      limit({ id: 3, type: 'instance.role', roleId: 1, rate: 5 }),
    ];
    expect(limitOn(limits, 10)?.id).toBe(2);
    expect(limitOn(limits, 10, 1)?.id).toBe(3);
  });

  it('leaves out what holds for other APIs, for some calls, or is off', () => {
    const limits = [
      limit({ serviceId: 11 }),
      limit({ type: 'instance.service.endpoint' }),
      limit({ isActive: false }),
    ];
    expect(limitOn(limits, 10, 1)).toBeNull();
  });
});

describe('describeUse', () => {
  it('waits for the first call', () => {
    const use = describeUse(caller(), 'claims');
    expect(use.light).toBe('warn');
    expect(keys(use.texts)).toEqual(['use.waiting']);
  });

  it('counts the calls to this API, not all of them', () => {
    const use = describeUse(
      caller({
        neverUsed: false,
        calls: 90,
        lastUsedAt: NOW,
        lastService: 'claims',
        topServices: [
          { service: 'claims', requests: 59 },
          { service: 'lending', requests: 31 },
        ],
      }),
      'claims'
    );
    expect(use.light).toBe('ok');
    expect(use.texts[0].params).toEqual({ count: 59 });
    expect(use.texts).toHaveLength(2);
  });

  it('says that the last call was refused', () => {
    const use = describeUse(
      caller({ lastDeniedAt: NOW, neverUsed: false }),
      'claims'
    );
    expect(use.light).toBe('open');
  });

  it('claims nothing when the report does not name this API', () => {
    const topServices = ['a', 'b', 'c'].map(service => ({
      service,
      requests: 9,
    }));
    expect(
      describeUse(
        caller({ neverUsed: false, calls: 40, topServices }),
        'claims'
      )
    ).toEqual({ light: 'idle', texts: [] });
    expect(
      describeUse(caller({ neverUsed: false, usageKnown: false }), 'claims')
    ).toEqual({ light: 'idle', texts: [] });
  });

  it('says that a key was only tested', () => {
    const [count] = countBy(
      [{ appId: 4, tests: 2, lastAt: null } as Used],
      'key'
    ).values();
    const counts = new Map([[4, { ...count, calls: 0 }]]);
    const use = describeUse(caller(), 'claims', { counts });
    expect(use).toEqual({
      light: 'warn',
      texts: [{ key: 'home.onlyTested' }],
    });
  });

  it('names a stopped key and a role that is off', () => {
    expect(
      keys(describeUse(caller({ active: false }), 'claims').texts)
    ).toEqual(['use.stopped']);
    expect(
      keys(describeUse(caller({ roleActive: false }), 'claims').texts)
    ).toEqual(['use.roleOff']);
  });
});

describe('personalData', () => {
  const dashboard = valuesCaller('key', 4, {
    name: 'Claims dashboard',
    reads: [reads('claims', 'members', { ssn: 'real' })],
  });
  const partner = valuesCaller('key', 9, {
    name: 'Partner',
    values: 'masked',
    reads: [reads('claims', 'members', { ssn: 'masked' })],
  });
  const facts = {
    values: realValues([dashboard, partner]),
    scannedAt: '2026-12-25T16:17:06Z',
    scanError: null,
    tables: [
      { name: 'members', columns: { masked: 1 } },
      { name: 'ssn_vault', columns: { masked: 1 } },
      { name: 'claims', columns: { masked: 0 } },
    ],
  };
  const of = (callers: ValuesCaller[], over: Partial<RealValues> = {}) =>
    personalData({ ...facts, values: realValues(callers, over) }, 'claims');

  it('counts what is read unmasked', () => {
    expect(personalData(facts, 'claims')).toEqual({
      state: 'open',
      // Not the one in ssn_vault, which nobody can read.
      columns: 1,
      said: 2,
      review: 0,
    });
  });

  it('is settled once nobody gets real values', () => {
    expect(of([partner])).toMatchObject({ state: 'masked', said: 2 });
    expect(of([], { newKeys: 'masked' }).state).toBe('masked');
    const newKeysColumns = [
      {
        service: 'claims',
        table: 'claims',
        column: 'ssn',
        values: 'real' as const,
      },
    ];
    expect(of([], { newKeys: 'masked', newKeysColumns }).state).toBe('unread');
  });

  it('counts the columns that wait for a decision, which are masked too', () => {
    const tables = [{ name: 'claims', columns: { masked: 1, review: 4 } }];
    const values = realValues([partner]);
    expect(personalData({ ...facts, values, tables }, 'claims')).toMatchObject({
      state: 'masked',
      said: 1,
      review: 4,
    });
    const waiting = [{ name: 'claims', columns: { masked: 0, review: 4 } }];
    expect(
      personalData({ ...facts, values, tables: waiting }, 'claims').state
    ).toBe('masked');
  });

  it('does not call it masked when nobody reads it', () => {
    expect(of([{ ...dashboard, active: false }]).state).toBe('unread');
  });

  it('does not call a database clean that nobody looked at', () => {
    const none = { ...facts, tables: [], scannedAt: null };
    expect(personalData(none, 'claims').state).toBe('notScanned');
    expect(
      personalData({ ...none, scanError: 'timeout' }, 'claims').state
    ).toBe('failed');
    const state = (more: object) =>
      personalData({ ...facts, tables: [], ...more }, 'claims').state;
    expect(state({})).toBe('empty');
    expect(state({ tables: [{ name: 'plans' }] })).toBe('none');
    expect(state({ scanError: 'timeout' })).toBe('failed');
  });

  it('is not all masked while a key gets an undecided column', () => {
    const wait = { service: 'claims', table: 'members', column: 'member_id' };
    const values = realValues([
      {
        ...valuesCaller('key', 4, {
          reads: [reads('claims', 'members', { ssn: 'masked' })],
        }),
        waiting: [wait],
      },
    ]);
    expect(personalData({ ...facts, values }, 'claims').state).toBe(
      'undecided'
    );
  });
});
