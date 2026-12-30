import { ReaderSources } from '../adf-data-explorer/table-readers';
import { MaskedColumn } from '../adf-data-masking/data-masking.types';
import { PersonalColumn } from '../adf-data-masking/masking-impact';
import { NOTHING_MASKS } from '../shared/access/real-values';
import {
  reads,
  realValues,
  valuesCaller,
} from '../shared/access/real-values.fixture';
import {
  byKind,
  ReportReader,
  changesOf,
  clearedByHand,
  clearedBySample,
  readerNames,
  reportReaders,
} from './report-readers';

const column = (table: string, name: string, tier = 'identity') =>
  ({
    id: `crm.${table}.${name}`,
    service: 'crm',
    table,
    column: name,
    tier,
  }) as PersonalColumn;

const sources = (over: Partial<ReaderSources> = {}): ReaderSources => ({
  keys: [
    {
      id: 1,
      name: 'Portal',
      apiKey: 'x',
      active: true,
      roleId: 7,
      lastUsedAt: null,
      calls: null,
      usageKnown: false,
    },
  ],
  roles: [
    {
      id: 7,
      name: 'Read',
      active: true,
      rows: [
        {
          service: 'crm',
          component: '_table/*',
          verbMask: 1,
          requestorMask: 1,
          filtered: false,
        },
      ],
    },
  ],
  people: [],
  admins: [{ id: 1, name: 'Ada', active: true, roleIds: [] }],
  agents: [],
  servers: [
    {
      id: 1,
      name: 'bot',
      label: 'Bot',
      exposes: ['crm'],
      asksRole: false,
      takesKeys: true,
    },
  ],
  values: NOTHING_MASKS,
  ...over,
});

const email = 'crm.people.email';
const ssn = 'crm.vault.ssn';
const VALUES = realValues([
  valuesCaller('admins', 'admins', {
    name: 'Administrators',
    values: 'masked',
    people: ['Ada', 'Ben'],
    peopleReal: [{ name: 'Ben', until: null }],
    reads: [
      reads('crm', 'people', { email: 'masked' }),
      reads('crm', 'vault', { ssn: 'masked' }),
    ],
  }),
  valuesCaller('agent', 'mcp:1:key:1', {
    name: 'Bot, key Portal',
    reads: [reads('crm', 'people', { email: 'masked' })],
  }),
  valuesCaller('agent', 'mcp:1:role:7', {
    name: 'Bot, signed in as Read',
    reads: [reads('crm', 'people', { email: 'real' })],
  }),
  valuesCaller('key', 1, {
    name: 'Portal',
    role: 'Read',
    roleId: 7,
    createdBy: 'Ada',
    reads: [
      reads('crm', 'people', { email: 'real' }),
      reads('crm', 'vault', { ssn: 'masked' }),
    ],
  }),
  valuesCaller('key', 2, { name: 'Unused' }),
]);

describe('who reads personal data', () => {
  const columns = [
    column('people', 'email'),
    column('vault', 'ssn', 'restricted'),
  ];
  const all = (over: Partial<ReaderSources> = {}) =>
    reportReaders(sources({ values: VALUES, ...over }), columns)!;

  it('has a line for everybody who reads, and for each way into an agent', () => {
    expect(
      all().list.map(r => [r.name, r.sight, r.columns.map(c => c.id)])
    ).toEqual([
      ['Portal', 'partly', [email, ssn]],
      ['Bot, key Portal', 'masked', [email]],
      ['Bot, signed in as Read', 'clear', [email]],
      ['Administrators', 'masked', [email, ssn]],
    ]);
  });

  it('names the people behind each', () => {
    const { list } = all();
    expect(list.map(r => r.people)).toEqual([[], [], [], ['Ada', 'Ben']]);
    // The agent is used by whoever has the key.
    expect(list.map(r => r.createdBy)).toEqual(['Ada', 'Ada', null, null]);
    expect(list[3].real).toEqual(['Ben']);
    expect(readerNames(list.slice(2))).toEqual([
      'Bot, signed in as Read',
      'Ada',
      'Ben',
    ]);
  });

  it('says where a role shows only some rows', () => {
    const some = sources();
    some.roles![0].rows[0].filtered = true;
    expect(all({ roles: some.roles }).list.map(r => r.someRows)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('says which group an older server could not list', () => {
    const values = { ...VALUES, byCaller: false };
    expect(all({ values, admins: null }).unread).toEqual(['admin']);
    expect(all({ admins: null }).unread).toEqual([]);
    expect(reportReaders(sources({ values: null }), columns)).toBeNull();
  });

  it('puts the numbers that name one person first', () => {
    const kind = (name: string, is: string, tier: string) => ({
      ...column('t', name, tier),
      class: is,
    });
    const groups = byKind([
      kind('a', 'email', 'identity'),
      kind('b', 'special_category', 'restricted'),
      kind('c', 'tax_id', 'restricted'),
      kind('d', 'national_id', 'restricted'),
      kind('e', 'email', 'identity'),
    ]);
    expect(groups.map(g => [g.kind, g.columns.length])).toEqual([
      ['government', 2],
      ['special_category', 1],
      ['email', 2],
    ]);
    // Alone it keeps its own name.
    expect(byKind([kind('c', 'tax_id', 'restricted')])[0].kind).toBe('tax_id');
  });
});

describe('columns cleared by hand', () => {
  it('lists only what a person decided, and what is not known as null', () => {
    const base = { verdict: 'clear', service: 'crm', table: 't' };
    const got = clearedByHand([
      { ...base, id: 'a', column: 'a', source: 'admin' },
      { ...base, id: 'b', column: 'b', source: 'detected' },
      { ...base, id: 'c', column: 'c', source: 'admin', verdict: 'masked' },
    ] as MaskedColumn[]);
    expect(got.map(c => [c.id, c.by, c.at, c.reason])).toEqual([
      ['a', null, null, null],
    ]);
  });

  it('counts apart what came decided with made-up records', () => {
    const base = { verdict: 'clear', service: 'crm', table: 't' };
    const all = [
      { ...base, id: 'a', column: 'a', source: 'admin' },
      {
        ...base,
        id: 'b',
        column: 'b',
        source: 'admin',
        decidedBy: 'Sample data',
        madeBy: 'sample_data',
      },
      {
        ...base,
        id: 'c',
        column: 'c',
        source: 'admin',
        verdict: 'masked',
        madeBy: 'sample_data',
      },
    ] as MaskedColumn[];
    expect(clearedByHand(all).map(c => c.id)).toEqual(['a']);
    expect(clearedBySample(all)).toBe(1);
  });
});

describe('who may change rows', () => {
  const can = (way: string, name: string, role: string | null = null) => ({
    way,
    name,
    role,
    write: ['crm.t'],
    delete: [],
    writeTables: 1,
    deleteTables: 0,
  });
  const list = [can('key', 'Web', 'Desk'), can('admin', 'Ada')];
  const line = (over: object) =>
    changesOf(list, {
      people: [],
      role: null,
      ...over,
    } as never as ReportReader);

  it('is found by the kind, the name and the role', () => {
    expect(line({ kind: 'key', name: 'Web', role: 'Desk' })).toBe(list[0]);
    expect(line({ kind: 'agent', name: 'Web', role: 'Desk' })).toBeNull();
    const admins = { kind: 'admin', name: 'Administrators', people: ['Ada'] };
    expect(line(admins)).toBe(list[1]);
  });

  it('is not said where the server does not say it', () => {
    expect(changesOf([], list[0] as never)).toBeNull();
  });
});
