import { AccessSettings } from '../adf-data-masking/data-masking.types';
import {
  KeyRecord,
  Masking,
  PersonalColumn,
  ReaderSources,
  RoleAccess,
  listingKeys,
  personalColumns,
  readersCsv,
  tableReaders,
} from './table-readers';

const row = (component: string, verbMask = 1, service = 'claims') => ({
  service,
  component,
  verbMask,
  requestorMask: 1,
  filtered: false,
});
const role = (id: number, name: string, rows: RoleAccess['rows']) => ({
  id,
  name,
  active: true,
  rows,
});
const key = (id: number, name: string, roleId: number | null): KeyRecord => ({
  id,
  name,
  apiKey: `k${id}`,
  active: true,
  roleId,
  lastUsedAt: null,
  calls: 0,
  usageKnown: true,
});
const person = (id: number, name: string, roleIds: number[] = []) => ({
  id,
  name,
  active: true,
  roleIds,
});

const sources = (over: Partial<ReaderSources> = {}): ReaderSources => ({
  keys: [key(1, 'Dashboard', 1), key(2, 'Portal', 2), key(3, 'admin', null)],
  roles: [
    role(1, 'Analyst', [
      row('_table/members'),
      row('_table/members/*'),
      row('*', 1, 'agent'),
    ]),
    role(2, 'Lending', [row('*', 31, 'lending')]),
    role(3, 'Writer', [row('_table/*', 3)]),
  ],
  people: [person(1, 'Priya', [3]), person(2, 'Tom')],
  admins: [person(1, 'Dana'), person(2, 'Eve')],
  agents: [],
  servers: [
    {
      id: 15,
      name: 'agent',
      label: 'Data agent',
      exposes: ['claims'],
      asksRole: true,
      takesKeys: true,
    },
  ],
  masking: { on: false, access: null },
  ...over,
});

const PERSONAL: PersonalColumn[] = [
  { name: 'full_name', tier: 'identity' },
  { name: 'ssn', tier: 'restricted' },
];

const masked = (over: Partial<AccessSettings>): Masking => ({
  on: true,
  access: {
    admins: { mode: 'none', grants: [], available: [] },
    ai: 'masked',
    roles: [],
    ...over,
  } as unknown as AccessSettings,
});

const read = (s: ReaderSources, table = 'members', personal = PERSONAL) =>
  tableReaders(s, 'claims', table, personal, Date.parse('2026-01-01'));

describe('tableReaders', () => {
  it('lists keys, people, AI servers and admins that get the rows', () => {
    const all = read(sources());
    expect(all.keys?.map(k => k.name)).toEqual(['Dashboard']);
    expect(all.people?.map(p => [p.name, p.changes])).toEqual([
      ['Priya', true],
    ]);
    expect(all.agents?.map(a => [a.name, a.through])).toEqual([
      ['Data agent', ['Dashboard']],
    ]);
    expect(all.admins).toHaveLength(2);
    expect(all.roleless).toEqual(['admin']);
    expect(all.unusedRoles).toEqual([{ id: 3, name: 'Writer' }]);
    expect(all.peopleWithoutRole).toBe(1);
  });

  it('knows a table no key can read', () => {
    const s = sources();
    expect(read(s, 'ssn_vault').keys).toEqual([]);
    expect(read(s, 'ssn_vault').agents?.[0].through).toEqual([]);
  });

  it('names stopped keys apart', () => {
    const all = read(
      sources({ keys: [{ ...key(1, 'Dashboard', 1), active: false }] })
    );
    expect(all.keys).toEqual([]);
    expect(all.stopped).toEqual(['Dashboard']);
  });

  it('keeps "could not be read" apart from nobody', () => {
    expect(read(sources({ roles: null })).keys).toBeNull();
    expect(read(sources({ people: null })).people).toBeNull();
    const [server] = sources().servers ?? [];
    expect(
      read(sources({ servers: [{ ...server, exposes: null }] })).agents
    ).toBeNull();
  });

  it('says how personal data arrives', () => {
    const sight = (masking: Masking | null, personal = PERSONAL) =>
      read(sources({ masking }), 'members', personal).keys?.[0].sight;
    expect(sight({ on: false, access: null })).toBe('clear');
    expect(sight({ on: false, access: null }, [])).toBe('none');
    expect(sight(null)).toBe('unknown');
    expect(sight({ on: true, access: null })).toBe('unknown');
    expect(sight(masked({}))).toBe('masked');
    const analyst = (scope: string) =>
      masked({
        roles: [{ roleId: 1, enabled: true, scope }],
      } as unknown as Partial<AccessSettings>);
    expect(sight(analyst('all'))).toBe('clear');
    expect(sight(analyst('except_restricted'))).toBe('partly');
    expect(read(sources({ masking: analyst('all') })).agents?.[0].sight).toBe(
      'masked'
    );
  });

  it('holds an admin with a role to that role', () => {
    const admins = [person(1, 'Dana'), person(2, 'Eve', [2])];
    expect(read(sources({ admins })).admins?.map(a => a.name)).toEqual([
      'Dana',
    ]);
  });

  it('goes by the grants of admins, until they end', () => {
    const masking = masked({
      admins: {
        mode: 'selected',
        available: [],
        grants: [
          { adminId: 1, expiresAt: '2026-02-01T00:00:00Z' },
          { adminId: 2, expiresAt: '2025-12-01T00:00:00Z' },
        ],
      },
    } as unknown as Partial<AccessSettings>);
    expect(read(sources({ masking })).admins?.map(a => a.sight)).toEqual([
      'clear',
      'masked',
    ]);
  });
});

describe('listingKeys', () => {
  it('has the keys that may ask for the whole list', () => {
    const names = (table: string) =>
      listingKeys(sources(), 'claims', table).map(k => k.name);
    expect(names('members')).toEqual(['Dashboard']);
    expect(names('plan_rates')).toEqual([]);
  });
});

describe('personalColumns', () => {
  it('trusts a scan and goes by names without one', () => {
    const scan = new Map([['members', []]]);
    expect(personalColumns(scan, 'members', ['email'])).toEqual([]);
    expect(personalColumns(null, 'members', ['id', 'email'])).toEqual([
      { name: 'email', tier: null },
    ]);
  });
});

describe('readersCsv', () => {
  const file = {
    instance: 'df.example.org',
    service: 'claims',
    table: 'members',
    checkedAt: new Date('2026-01-01T10:00:00.123Z'),
    checkedBy: 'Dana',
  };
  const csv = (s: ReaderSources) =>
    readersCsv(read(s), PERSONAL, file, k => k.split('readers.')[1]).split(
      '\r\n'
    );

  it('has a line per reader with when it was checked', () => {
    const [head, first] = csv(sources());
    expect(head.split(',')).toHaveLength(13);
    expect(first).toBe(
      'df.example.org,claims,members,kind.key,Dashboard,Analyst,reads,full_name; ssn,sight.clear,never,0,2026-01-01T10:00:00Z,Dana'
    );
  });

  it('says in the file when a group is empty or could not be read', () => {
    const lines = csv(sources({ people: null, agents: [], servers: [] }));
    expect(lines.some(l => l.includes('kind.person,notKnown'))).toBe(true);
    expect(
      csv(sources()).some(l => l.includes('kind.person,peopleWithoutRole'))
    ).toBe(true);
    expect(lines.some(l => l.includes('kind.agent,nobody'))).toBe(true);
  });

  it('always writes names as text', () => {
    const lines = csv(sources({ keys: [key(1, '=1+1, "x"', 1)] }));
    expect(lines[1]).toContain(`"'=1+1, ""x"""`);
  });
});
