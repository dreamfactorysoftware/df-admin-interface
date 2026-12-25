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
  const facts = {
    mode: 'preview',
    scannedAt: '2026-12-25T16:17:06Z',
    scanError: null,
    tables: [
      { name: 'members', columns: { masked: 1 } },
      { name: 'ssn_vault', columns: { masked: 1 } },
      { name: 'claims', columns: { masked: 0 } },
    ],
  };

  it('names the keys that read it unmasked', () => {
    expect(personalData(facts, [caller()], 'claims')).toEqual({
      state: 'open',
      // Not the one in ssn_vault, which it cannot read.
      columns: 1,
      readers: ['Claims dashboard'],
    });
    expect(
      personalData(facts, [caller({ active: false })], 'claims').readers
    ).toEqual([]);
  });

  it('is settled once masking is on', () => {
    expect(
      personalData({ ...facts, mode: 'on' }, [caller()], 'claims')
    ).toMatchObject({ state: 'masked', readers: [] });
  });

  it('does not call a database clean that nobody looked at', () => {
    const none = { ...facts, tables: [], scannedAt: null };
    expect(personalData(none, [], 'claims').state).toBe('notScanned');
    expect(
      personalData({ ...none, scanError: 'timeout' }, [], 'claims').state
    ).toBe('failed');
    expect(personalData({ ...facts, tables: [] }, [], 'claims').state).toBe(
      'none'
    );
  });
});
