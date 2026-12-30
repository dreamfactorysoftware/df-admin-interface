import { NOTHING_MASKS, RealValues } from 'src/app/shared/access/real-values';
import {
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import {
  KeyRecord,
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
  people: [person(1, 'Paula', [3]), person(2, 'Tom')],
  admins: [person(1, 'Dora'), person(2, 'Eve')],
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
  values: NOTHING_MASKS,
  ...over,
});

const PERSONAL: PersonalColumn[] = [
  { name: 'full_name', tier: 'identity' },
  { name: 'ssn', tier: 'restricted' },
];

const read = (s: ReaderSources, table = 'members', personal = PERSONAL) =>
  tableReaders(s, 'claims', table, personal);

describe('tableReaders', () => {
  it('lists keys, people, AI servers and admins that get the rows', () => {
    const all = read(sources());
    expect(all.keys?.map(k => k.name)).toEqual(['Dashboard']);
    expect(all.people?.map(p => [p.name, p.changes])).toEqual([
      ['Paula', true],
    ]);
    expect(all.agents?.map(a => [a.name, a.through])).toEqual([
      ['Data agent', ['Dashboard']],
    ]);
    expect(all.admins).toHaveLength(2);
    expect(all.roleless).toEqual(['admin']);
    expect(all.unusedRoles).toEqual([{ id: 3, name: 'Writer' }]);
    expect(all.peopleWithoutRole).toEqual(['Tom']);
  });

  it('says every way into an AI server, and what each may do', () => {
    const ways = (s: ReaderSources, table = 'members') =>
      read(s, table).agents?.[0]?.ways.map(w => [w.by, w.name, w.changes]);
    expect(ways(sources())).toEqual([
      ['key', 'Dashboard', false],
      ['admin', '', true],
    ]);
    expect(ways(sources(), 'ssn_vault')).toEqual([['admin', '', true]]);
    const [server] = sources().servers ?? [];
    const open = { ...server, asksRole: false };
    expect(
      ways(sources({ servers: [{ ...open, verbs: { claims: 1 } }] }))
    ).toEqual([
      ['key', 'Dashboard', false],
      ['person', 'Paula', false],
      ['admin', '', false],
    ]);
    expect(
      read(sources({ servers: [{ ...open, verbs: { claims: 0 } }] })).agents
    ).toEqual([]);
  });

  it('says of each way into an AI server what the server says of it', () => {
    const agent = valuesCaller('agent', 'mcp:15:key:1', { values: 'masked' });
    const admin = valuesCaller('agent_as_admin', 'admins');
    const ways = (values: RealValues) =>
      read(sources({ values })).agents?.[0]?.ways.map(w => [w.by, w.sight]);
    expect(ways(realValues([agent, admin]))).toEqual([
      ['key', 'masked'],
      ['admin', 'clear'],
    ]);
    // A way the server does not list lets nobody in.
    expect(ways(realValues([admin]))).toEqual([['admin', 'clear']]);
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

  it('says with which keys somebody reads it, and when they were here', () => {
    const [paula] =
      read(
        sources({
          people: [{ ...person(1, 'Paula', [3]), lastSignIn: null }],
        })
      ).people ?? [];
    expect(paula.keys).toEqual(
      sources()
        .keys?.filter(k => k.active && k.roleId === 3)
        .map(k => k.name)
    );
    expect(paula.lastSignIn).toBeNull();
  });

  it('says how personal data arrives', () => {
    const sight = (values: RealValues | null, personal = PERSONAL) =>
      read(sources({ values }), 'members', personal).keys?.[0].sight;
    const key = (over: object) => realValues([valuesCaller('key', 1, over)]);
    expect(sight(NOTHING_MASKS)).toBe('clear');
    expect(sight(NOTHING_MASKS, [])).toBe('none');
    expect(sight(null)).toBe('unknown');
    expect(sight(key({ values: 'masked' }))).toBe('masked');
    expect(sight(key({}))).toBe('clear');
    const strict = key({ exceptRestricted: true });
    expect(sight(strict)).toBe('partly');
    // Without a class a column counts as restricted.
    const note = { name: 'note', tier: null };
    expect(sight(strict, [note])).toBe('masked');
    expect(sight(strict, [{ ...note, byName: true }])).toBe('unknown');
  });

  it('holds an admin with a role to that role', () => {
    const admins = [person(1, 'Dora'), person(2, 'Eve', [2])];
    expect(read(sources({ admins })).admins?.map(a => a.name)).toEqual([
      'Dora',
    ]);
  });

  it('tells admins who get real values from the others', () => {
    const values = realValues([
      valuesCaller('admins', 'admins', {
        values: 'masked',
        peopleReal: [{ name: 'Dora', until: null }],
      }),
    ]);
    expect(read(sources({ values })).admins?.map(a => a.sight)).toEqual([
      'clear',
      'masked',
    ]);
  });
});

describe('the last call of a key', () => {
  const at = new Date('2026-12-27T09:00:00Z');
  const tested = (lastTestAt: string | null) =>
    read(
      sources({
        keys: [{ ...key(1, 'Dashboard', 1), lastUsedAt: at }],
        values: realValues([valuesCaller('key', 1, { lastTestAt })]),
      })
    ).keys?.[0].tested;

  it('is no use when it was a test', () => {
    expect(tested('2026-12-27T09:00:01Z')).toBe(true);
    expect(tested('2026-12-27T08:00:00Z')).toBe(false);
    expect(tested(null)).toBe(false);
  });
});

describe('the last call of a key by the log', () => {
  const [real, test] = ['2026-12-20', '2026-12-27'].map(d => new Date(d));
  const last = (realAt: Date | null, lastTestAt: string | null) => {
    const [reader] =
      read(
        sources({
          keys: [{ ...key(1, 'Dashboard', 1), lastUsedAt: test, realAt }],
          values: realValues([valuesCaller('key', 1, { lastTestAt })]),
        })
      ).keys ?? [];
    return [reader.lastUsedAt, reader.tested];
  };

  it('is the real one, whatever was tested after it', () => {
    expect(last(real, test.toISOString())).toEqual([real, false]);
    expect(last(null, test.toISOString())).toEqual([test, true]);
    expect(last(null, null)).toEqual([test, true]);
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
      { name: 'email', tier: null, byName: true },
    ]);
  });
});

describe('readersCsv', () => {
  const file = {
    instance: 'df.example.org',
    service: 'claims',
    table: 'members',
    checkedAt: new Date('2026-01-01T10:00:00.123Z'),
    checkedBy: 'Dora',
  };
  const csv = (s: ReaderSources) =>
    readersCsv(read(s), PERSONAL, file, k => k.split('readers.')[1]).split(
      '\r\n'
    );

  it('has a line per reader with when it was checked', () => {
    const [head, first] = csv(sources());
    expect(head.split(',')).toHaveLength(13);
    expect(first).toBe(
      'df.example.org,claims,members,kind.key,Dashboard,Analyst,reads,full_name; ssn,sight.clear,never,0,2026-01-01T10:00:00Z,Dora'
    );
  });

  it('has a line per way into an AI server, and people by name', () => {
    const lines = csv(sources());
    expect(lines.filter(l => l.includes('Data agent')).length).toBe(2);
    expect(lines.some(l => l.includes('Data agent,way.admin'))).toBe(true);
    expect(lines.some(l => l.includes('kind.person,Tom,noRole'))).toBe(true);
    expect(new Set(lines.map(l => l.split(',').length))).toEqual(new Set([13]));
  });

  it('says in the file when a group is empty or could not be read', () => {
    const lines = csv(sources({ people: null, agents: [], servers: [] }));
    expect(lines.some(l => l.includes('kind.person,notKnown'))).toBe(true);
    expect(lines.some(l => l.includes('kind.agent,nobody'))).toBe(true);
  });

  it('always writes names as text', () => {
    const lines = csv(sources({ keys: [key(1, '=1+1, "x"', 1)] }));
    expect(lines[1]).toContain(`"'=1+1, ""x"""`);
  });
});
