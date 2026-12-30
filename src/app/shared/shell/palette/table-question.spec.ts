import { TableReaders } from 'src/app/adf-data-explorer/table-readers';
import {
  realValues,
  reads,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import {
  AskedTable,
  columnSentence,
  columnsAsked,
  readersSentence,
  tablesAsked,
} from './table-question';

const table = (name: string, service = 'claims', api = 'Health claims') => ({
  service,
  api,
  table: name,
});
const TABLES: AskedTable[] = [
  table('members'),
  table('claims'),
  table('loan', 'lending', 'Commercial lending'),
  table('claims', 'lending', 'Commercial lending'),
];

describe('a question about a table', () => {
  it.each([
    ['who can read members', ['members']],
    ['Who can see the members table?', ['members']],
    ['who reads loan', ['loan']],
    ['which keys can access loan', ['loan']],
    ['who has access to loan', ['loan']],
    ['who can read claims', ['claims', 'claims']],
    ['who can read claims in commercial lending', ['claims']],
    ['who can read', []],
    ['who can read invoices', []],
    ['members', []],
  ])('%s', (text, names) =>
    expect(tablesAsked(text, TABLES).map(t => t.table)).toEqual(names)
  );
});

describe('its answer', () => {
  const people = (...names: string[]) => names.map(name => ({ name }));
  const answer = (over: object) =>
    readersSentence(
      {
        keys: [],
        agents: [],
        people: [],
        admins: [],
        ...over,
      } as unknown as TableReaders,
      TABLES[2]
    );

  it('names keys, agents and admins', () => {
    expect(
      answer({
        keys: people('Portal', 'Web'),
        agents: people('Data agent'),
        admins: people('Ann', 'Bo', 'Cy', 'Di', 'Ed'),
      })
    ).toBe(
      'The keys Portal and Web, the agent Data agent and the admins Ann, Bo, Cy and 2 more can read loan in Commercial lending.'
    );
  });

  it('names every way through an AI server', () => {
    const ways = [
      { by: 'key', name: 'Portal' },
      { by: 'person', name: 'Bo' },
      { by: 'admin', name: '' },
    ];
    expect(answer({ agents: [{ name: 'Data agent', ways }] })).toBe(
      'The agent Data agent (with the key Portal, signed in as Bo or signed in as an admin) can read loan in Commercial lending. No key and no admin can.'
    );
  });

  it('says which of them have none', () => {
    expect(answer({ admins: people('Ann') })).toBe(
      'The admin Ann can read loan in Commercial lending. No key and no agent can.'
    );
  });

  it('never passes unknown off as nobody', () => {
    expect(answer({ keys: null, admins: people('Ann') })).toBe(
      'The admin Ann can read loan in Commercial lending. No agent can. Which keys can could not be looked up.'
    );
    expect(
      answer({ keys: null, agents: null, people: null, admins: null })
    ).toBe(
      'Which keys, agents, users and admins can read loan in Commercial lending could not be looked up.'
    );
  });
});

describe('a question about a column', () => {
  const places = [
    { ...table('members'), columns: ['ssn', 'e_mail'] },
    { ...table('claims'), columns: ['ssn'] },
  ];
  it.each([
    ['who reads ssn', ['members', 'claims']],
    ['who gets ssn as stored', ['members', 'claims']],
    ['who can read members.ssn', ['members']],
    ['who can see the e_mail in members', ['members']],
    ['who reads plan', []],
    ['ssn', []],
  ])('%s', (text, names) =>
    expect(columnsAsked(text, places).map(t => t.table)).toEqual(names)
  );

  it('says how it arrives for each of them', () => {
    const [members] = places;
    const caller = (id: number, name: string, gets: string) =>
      valuesCaller('key', id, {
        name,
        reads: [reads('claims', 'members', { ssn: gets as never })],
      });
    const values = realValues([
      ...['A', 'B', 'C', 'D', 'E'].map((name, i) => caller(i, name, 'real')),
      caller(8, 'Web', 'masked'),
      caller(9, 'Kiosk', 'held'),
    ]);
    values.callers.push(
      valuesCaller('key', 10, {
        name: 'Print',
        reads: [
          {
            ...reads('claims', 'members', { ssn: 'masked' }),
            columns: [
              {
                ...reads('claims', 'members', { ssn: 'masked' }).columns[0],
                format: 'null',
              },
            ],
          },
        ],
      })
    );
    expect(columnSentence(values, { ...members, column: 'ssn' })).toBe(
      'ssn in members arrives as it is stored for A, B, C and 2 more, covered for Web, not at all for Print, held back until somebody decides for Kiosk.'
    );
    expect(columnSentence(values, { ...members, column: 'plan' })).toBe(
      'Whoever reads members gets plan as it is stored.'
    );
  });
});
