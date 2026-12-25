import { Caller } from '../shared/access/access.types';
import { column } from './dm-testing';
import { AccessSettings, ActivityEvent } from './data-masking.types';
import {
  MaskingPeople,
  columnNames,
  maskingImpact,
  parseActor,
  seenCallers,
  splitSeen,
} from './masking-impact';

const caller = (over: Partial<Caller> = {}): Caller =>
  ({
    keyId: 1,
    name: 'Portal',
    active: true,
    roleId: 7,
    roleName: 'Read',
    roleActive: true,
    rows: [
      {
        service: 'crm',
        component: '*',
        verbMask: 1,
        requestorMask: 1,
      },
    ],
    ...over,
  }) as Caller;

const line = (
  id: number,
  actor: string,
  target: string,
  text = 'Would mask 2 columns'
): ActivityEvent => ({
  id,
  at: new Date(Date.UTC(2026, 9, 1, 0, id)).toISOString(),
  actor,
  kind: 'preview',
  text,
  target,
});

const access = (scope: 'all' | 'except_restricted'): AccessSettings => ({
  admins: { mode: 'none', grants: [], available: [] },
  ai: 'masked',
  roles: [{ roleId: 7, name: 'Read', enabled: true, scope }],
});

const columns = [
  column({ id: 'crm.a.ssn', service: 'crm', table: 'a', column: 'ssn' }),
  column({
    id: 'crm.a.email',
    service: 'crm',
    table: 'a',
    column: 'email',
    class: 'email',
    tier: 'identity',
  }),
  column({ id: 'crm.a.state', service: 'crm', table: 'a', verdict: 'clear' }),
];
const services = [{ service: 'crm', label: 'CRM', tables: [] }];
const people = (over: Partial<MaskingPeople> = {}): MaskingPeople => ({
  keys: [caller()],
  access: null,
  log: [],
  ...over,
});
const impact = (over: Partial<MaskingPeople> = {}) =>
  maskingImpact('preview', columns, services, people(over));

describe('masking impact', () => {
  it('reads who a line is about', () => {
    expect(parseActor('API key: Portal')).toEqual({
      kind: 'key',
      name: 'Portal',
      viaAi: false,
    });
    expect(parseActor('API key: Bot (AI session)').viaAi).toBe(true);
    expect(parseActor('Ada (AI session)').kind).toBe('ai');
    expect(parseActor('Ada')).toEqual({
      kind: 'person',
      name: 'Ada',
      viaAi: false,
    });
  });

  it('sums the log up per caller: each table once, as last seen', () => {
    const seen = seenCallers([
      line(1, 'API key: Portal', 'crm.a', 'Would mask 1 column'),
      line(2, 'API key: Portal', 'crm.a'),
      line(3, 'API key: Portal', 'crm.b'),
      line(4, 'Ada', 'crm.a'),
    ]);
    expect(seen.map(s => [s.name, s.columns, s.tables.length])).toEqual([
      ['Ada', 2, 1],
      ['Portal', 4, 2],
    ]);
  });

  it('keeps deleted keys and databases apart', () => {
    const seen = seenCallers([
      line(1, 'API key: Portal', 'crm.a'),
      line(2, 'API key: Old', 'crm.a'),
      line(3, 'API key: Portal', 'gone.a'),
      line(4, 'Ada', 'gone.a'),
    ]);
    const { now, gone } = splitSeen(seen, ['Portal'], new Set(['crm.a']));
    expect(now.map(s => [s.name, s.tables.length])).toEqual([['Portal', 1]]);
    expect(gone.map(s => s.name)).toEqual(['Ada', 'Old']);
  });

  it('lists the personal columns a key can read, and when it last did', () => {
    const got = impact({ log: [line(5, 'API key: Portal', 'crm.a')] });
    expect(got.scanned).toBe(3);
    expect(got.columns.length).toBe(2);
    expect(got.callers?.[0].masked.map(c => c.column)).toEqual([
      'ssn',
      'email',
    ]);
    expect(got.callers?.[0].lastSeen).toBeTruthy();
  });

  it('a role with access keeps real values, within its scope', () => {
    const some = impact({ access: access('except_restricted') }).callers![0];
    expect(some.real.map(c => c.column)).toEqual(['email']);
    expect(some.masked.map(c => c.column)).toEqual(['ssn']);
    const all = impact({ access: access('all') }).callers![0];
    expect(all.masked).toEqual([]);
  });

  it('leaves out keys that do not work or reach nothing', () => {
    const got = impact({
      keys: [
        caller({ active: false }),
        caller({ roleActive: false }),
        caller({ rows: [] }),
      ],
    });
    expect(got.callers).toEqual([]);
  });

  it('is unknown, not nobody, when keys or a role could not be read', () => {
    expect(impact({ keys: null }).callers).toBeNull();
    expect(
      impact({ keys: [caller({ accessKnown: false })] }).callers
    ).toBeNull();
  });

  it('names a few columns and counts the rest', () => {
    expect(columnNames(columns, 1)).toBe('a.ssn +2');
  });
});
