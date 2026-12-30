import { realValues, valuesCaller } from '../access/real-values.fixture';
import type { RealValues, ValuesCaller } from '../access/real-values';
import {
  actionWords,
  byAgent,
  personalWords,
  isLookUp,
  askedFor,
  callerName,
  ending,
  groupCalls,
  knownSince,
  recordedWords,
  againWords,
  needsLook,
  noneSince,
  nowFor,
  pathOf,
  personBeside,
  personalAsked,
  reasonOf,
  touchesPersonal,
} from './call-words';
import { aCall, aCaller } from './calls-testing';
import type { Call, Used } from './calls.types';
import { leaving, leavingWords } from './leaving';

const today = new Date(2026, 11, 25, 15, 0);
const answered = (extra: Partial<Call> = {}) =>
  aCall({ status: 200, outcome: 'ok', reason: null, rows: 10, ...extra });

describe('groups of calls', () => {
  it('calls the try of an empty write what it is', () => {
    const tried = aCall({
      status: 400,
      outcome: 'failed',
      writeCheck: 'allowed',
    });
    expect(ending(groupCalls([tried])[0])).toBe('Write check, allowed');
    expect(ending(groupCalls([tried, tried])[0])).toBe(
      '2 write checks, allowed'
    );
  });

  it('joins equal calls and keeps the newest first', () => {
    const groups = groupCalls([
      aCall({ id: 5 }),
      answered({ id: 4 }),
      aCall({ id: 3 }),
      aCall({ id: 2, verb: 'DELETE' }),
    ]);
    expect(groups.map(g => g.calls.map(c => c.id))).toEqual([[5, 3], [4], [2]]);
  });

  it('names the agent beside the key it uses, and keeps its calls apart', () => {
    const tool = { name: 'get_data', server: 'data_agent', client: null };
    const byIt = aCall({ byAgent: 'Data agent', tool });
    expect(byAgent(byIt)).toBe('by Data agent');
    expect(groupCalls([byIt, aCall()])).toHaveLength(2);
    expect(byAgent(aCall())).toBe('');
    // With a key of its own it is the caller.
    expect(byAgent(aCall({ caller: 'Loans', byAgent: 'Loans' }))).toBe('');
    // Older servers know only that a tool was used.
    expect(byAgent(aCall({ tool }))).toBe('by an AI agent');
  });

  it('keeps calls apart that a covered column left empty', () => {
    const answered = { status: 200, outcome: 'ok', reason: null } as const;
    const groups = groupCalls([
      aCall({ ...answered, id: 3, rows: 0, noRows: { filter: ['score'] } }),
      aCall({ ...answered, id: 2, rows: 4, noRows: null }),
      aCall({ ...answered, id: 1, rows: 4 }),
    ]);
    expect(groups.map(({ calls }) => calls.length)).toEqual([1, 2]);
  });

  it('names the person who was signed in beside a key', () => {
    const beside = (extra: object) => aCall({ userId: 9, ...extra });
    expect(personBeside(beside({ user: 'Dora Hale' }))).toBe('Dora Hale');
    expect(personBeside(beside({ user: 'Dora Hale' }), 9)).toBe('You');
    expect(personBeside(beside({ user: null }))).toBe('');
    expect(personBeside(aCall())).toBe('');
    // The person is the caller, or named with the page.
    expect(
      personBeside(beside({ caller: 'Dora Hale', user: 'Dora Hale' }))
    ).toBe('');
    expect(
      personBeside(
        beside({ user: 'Dora Hale', caller: 'admin', builtIn: true })
      )
    ).toBe('');
  });

  it('never adds a test from here to the calls of a key', () => {
    expect(groupCalls([aCall(), aCall({ console: true })])).toHaveLength(2);
  });

  it('keeps the calls of a deleted key apart from those of the next one', () => {
    const calls = [aCall(), aCall({ keyDeleted: true })];
    expect(groupCalls(calls)).toHaveLength(2);
  });

  it('says how it ended', () => {
    const [group] = groupCalls([
      answered({ rows: 1200 }),
      answered({ rows: 4 }),
    ]);
    expect(ending(group)).toBe('2 answered, 1,204 rows');
    expect(ending(groupCalls([aCall()])[0])).toBe('Refused 401');
    expect(ending(groupCalls([answered({ rows: null })])[0])).toBe(
      'Answered 200'
    );
  });

  it('gives no number where only some calls are noted', () => {
    const stranger = aCall({
      appId: null,
      caller: null,
      reason: 'unknown_key',
      sampled: true,
    });
    expect(ending(groupCalls([stranger, stranger])[0])).toBe('Refused 401');
    expect(callerName(stranger)).toBe('Unknown key');
  });

  it('says You for the own calls, not for those of a key', () => {
    const mine = { userId: 1, user: 'Dora Hale' };
    const name = (extra: object, me = 1) =>
      callerName(aCall({ ...mine, ...extra }), me);
    expect(name({ caller: null })).toBe('You');
    expect(name({ caller: 'Dora Hale' })).toBe('You');
    expect(name({ caller: 'Dora Hale' }, 2)).toBe('Dora Hale');
    expect(name({ caller: 'Web' })).toBe('Web');
  });
});

describe('words for a call', () => {
  it('shows the path as sent', () => {
    expect(pathOf(aCall())).toBe('claims/_table/ssn_vault');
    expect(pathOf(aCall(), false)).toBe('_table/ssn_vault');
    expect(pathOf(aCall({ resource: null }), false)).toBe('/');
  });

  it('says what was done to records, not to the list of columns', () => {
    const verb = 'GET';
    expect(actionWords(aCall({ verb }))).toBe('Read ssn_vault');
    expect(actionWords(aCall({ verb, resource: '_schema/ssn_vault' }))).toBe(
      ''
    );
  });

  it('says what was asked for', () => {
    const query =
      'fields=claim_id,amount; filter=member_id = ?, status in ?; order=amount desc; limit=50';
    expect(askedFor(aCall({ query }))).toBe(
      'claim_id, amount where member_id = ?, status in ?, by amount desc, limit 50'
    );
    expect(askedFor(aCall({ query: 'limit=5' }))).toBe('all fields, limit 5');
    expect(askedFor(aCall({ query: null }))).toBe('');
    const counted = aCall({ query: 'filter=ssn = ?; count_only=true' });
    expect(askedFor(counted)).toBe('number of records where ssn = ?');
    expect(personalAsked(counted, ['ssn'])).toEqual([]);
    expect(askedFor(aCall({ verb: 'POST', query: 'records=3' }))).toBe(
      '3 records'
    );
  });

  it('names the reason, and what has changed since', () => {
    expect(reasonOf(aCall())).toBe(
      'The role Claims analyst did not cover reading ssn_vault.'
    );
    expect(reasonOf(aCall(), 'allowed')).toContain('It does now.');
    expect(
      reasonOf(aCall({ outcome: 'failed', reason: null, status: 500 }))
    ).toBe('The answer was 500.');
  });

  it('knows which personal columns were asked for', () => {
    const columns = ['ssn', 'full_name'];
    expect(personalAsked(aCall(), columns)).toEqual(['ssn']);
    expect(personalAsked(aCall({ query: 'limit=5' }), columns)).toEqual(
      columns
    );
    expect(personalAsked(aCall({ query: 'fields=id,…' }), columns)).toEqual(
      columns
    );
    const personal = new Map([['members', columns]]);
    expect(touchesPersonal(aCall(), personal)).toBe(false);
    expect(
      touchesPersonal(
        aCall({ query: 'related=members_by_member_id' }),
        personal
      )
    ).toBe(true);
  });
});

describe('a refused call today', () => {
  const used = (extra: Partial<Used> = {}): Used => ({
    appId: 4,
    caller: 'Claims dashboard',
    roleId: 7,
    service: 'claims',
    table: 'ssn_vault',
    verb: 'GET',
    ok: 0,
    refused: 1,
    limited: 0,
    failed: 0,
    rows: 0,
    lastAt: null,
    ...extra,
  });
  const facts = {
    now: 'refused' as const,
    kept: false,
    used: [] as Used[],
    exists: true,
    today,
  };
  const once = groupCalls([aCall()])[0];

  it('is judged by the role of the key', () => {
    expect(nowFor(aCall(), aCaller())).toBe('refused');
    const members = aCall({ resource: '_table/members/1', table: 'members' });
    expect(nowFor(members, aCaller())).toBe('allowed');
    expect(nowFor(aCall(), aCaller({ active: false }))).toBe('stopped');
    expect(nowFor(aCall(), aCaller({ roleActive: false }))).toBe('roleOff');
  });

  it('is not judged where something else decides', () => {
    expect(nowFor(aCall(), undefined)).toBe('unknown');
    expect(nowFor(aCall({ userId: 3 }), aCaller())).toBe('unknown');
    expect(nowFor(aCall({ agent: 'Bot' }), aCaller())).toBe('unknown');
    expect(nowFor(aCall(), aCaller({ accessKnown: false }))).toBe('unknown');
  });

  it('needs nobody when it happened once', () => {
    expect(needsLook(once, facts)).toBeNull();
  });

  it('needs somebody when the key got answers there before', () => {
    expect(needsLook(once, { ...facts, used: [used({ ok: 9 })] })).toBe(
      'before'
    );
    expect(
      needsLook(once, { ...facts, used: [used({ ok: 9, appId: 5 })] })
    ).toBeNull();
  });

  it('needs somebody when a key keeps asking for a table that exists', () => {
    const [often] = groupCalls([aCall(), aCall(), aCall()]);
    expect(needsLook(often, facts)).toBe('again');
    expect(needsLook(often, { ...facts, exists: false })).toBeNull();
    expect(needsLook(often, { ...facts, exists: null })).toBeNull();
    expect(needsLook(once, { ...facts, used: [used({ refused: 8 })] })).toBe(
      'again'
    );
  });

  it('says that it keeps asking only of the present', () => {
    const last = new Date(2026, 11, 26, 4, 36);
    expect(againWords(last, new Date(2026, 11, 26, 9, 0))).toBe(
      'keeps asking, last today 04:36'
    );
    expect(againWords(last, new Date(2026, 11, 28, 9, 0))).toBe(
      'kept asking until Dec 26, 04:36'
    );
  });

  it('is settled by a choice, a stopped key, a test or a week', () => {
    const [often] = groupCalls([aCall(), aCall(), aCall()]);
    expect(needsLook(often, { ...facts, kept: true })).toBeNull();
    expect(needsLook(often, { ...facts, now: 'stopped' })).toBeNull();
    const [tests] = groupCalls([1, 2, 3].map(() => aCall({ console: true })));
    expect(needsLook(tests, facts)).toBeNull();
    expect(
      needsLook(often, { ...facts, today: new Date(2027, 0, 2) })
    ).toBeNull();
  });
});

describe('since when', () => {
  const since = new Date(2026, 11, 20, 9, 0);

  it('never says "no calls" without a date', () => {
    expect(noneSince({}, { since }, today)).toBe(
      'No calls. Calls are recorded since Dec 20, 09:00.'
    );
    expect(
      noneSince({ since: new Date(2026, 11, 25, 0, 0) }, { since }, today)
    ).toBe('No calls since today 00:00');
    expect(noneSince({}, {}, today)).toBe('No calls recorded yet');
    expect(noneSince({}, { since }, today, true)).toBe(
      'No matching calls. Calls are recorded since Dec 20, 09:00.'
    );
  });

  it('names what is recorded for a shorter time, in the same sentence', () => {
    const refusedSince = new Date(2026, 11, 24, 8, 0);
    expect(
      noneSince({ outcome: ['refused'] }, { since, refusedSince }, today)
    ).toBe(
      'No refused calls. Calls are recorded since Dec 20, 09:00, refused calls since yesterday 08:00.'
    );
    expect(knownSince({}, { since, refusedSince: since }, today)).toBe(
      'Calls are recorded since Dec 20, 09:00.'
    );
    expect(knownSince({}, { since }, today)).toBe(
      'Calls are recorded since Dec 20, 09:00.'
    );
  });

  it('has the columns in it, and only what began after the time asked for', () => {
    const recorded = {
      since,
      refusedSince: new Date(2026, 11, 20, 9, 30),
      fieldsSince: new Date(2026, 11, 25, 1, 0),
    };
    expect(knownSince({}, recorded, today)).toBe(
      'Calls are recorded since Dec 20, 09:00, refused calls since Dec 20, 09:30, the columns in the answers since today 01:00.'
    );
    expect(knownSince({ since: new Date(2026, 11, 22) }, recorded, today)).toBe(
      'The columns in the answers are recorded since today 01:00.'
    );
    expect(recordedWords(recorded, date => `${date.getDate()}`)).toBe(
      'Calls are recorded since 20, the columns in the answers since 25.'
    );
    expect(recordedWords({})).toBe('');
  });

  it('is silent when the whole period is known', () => {
    expect(
      knownSince({ since: new Date(2026, 11, 24) }, { since }, today)
    ).toBe('');
  });
});

it('tells a look-up of a page from a test', () => {
  const call = (extra: object) => isLookUp(aCall({ console: true, ...extra }));
  expect(call({ userId: 1 })).toBe(true);
  expect(call({ userId: 1, verb: 'POST', resource: 'rpc' })).toBe(true);
  // With a key alone, or to change something.
  expect(call({ userId: null })).toBe(false);
  expect(call({ userId: 1, verb: 'DELETE' })).toBe(false);
  // Where the server says so itself.
  expect(call({ userId: 1, lookup: false })).toBe(false);
  expect(isLookUp(aCall({ userId: 1 }))).toBe(false);
});

describe('a call refused through a related table', () => {
  const related = {
    service: 'lending',
    resource: '_table/loan',
    table: 'loan',
    status: 403,
    role: 'Reader',
    query: 'limit=5; related=borrower_by_borrower_id',
  };
  const reader = (...tables: string[]) =>
    aCaller({
      rows: tables.map(table => ({
        service: 'lending',
        component: `_table/${table}/*`,
        verbMask: 1,
        requestorMask: 3,
      })),
    });
  const named = aCall({
    ...related,
    refusedService: 'lending',
    refusedTable: 'borrower',
  });

  it('names that table', () => {
    expect(reasonOf(named)).toBe(
      'The role Reader did not cover reading borrower, asked for with loan.'
    );
    expect(reasonOf({ ...named, refusedService: 'claims' })).toBe(
      'The role Reader did not cover reading claims/borrower, asked for with loan.'
    );
    // The one that was called itself.
    expect(reasonOf({ ...named, refusedTable: 'loan' })).toBe(
      'The role Reader did not cover reading loan.'
    );
  });

  it('is judged by the rights to that table', () => {
    expect(nowFor(named, reader('loan'))).toBe('refused');
    expect(nowFor(named, reader('loan', 'borrower'))).toBe('allowed');
  });

  it('claims nothing where the table was not written down', () => {
    const older = aCall(related);
    expect(nowFor(older, reader('loan'))).toBe('unknown');
    expect(nowFor(older, reader('members'))).toBe('refused');
    expect(reasonOf(older, 'unknown')).toBe(
      'The role Reader did not cover reading loan with borrower_by_borrower_id.'
    );
  });
});

describe('what would go out', () => {
  const scan = [
    {
      table: 'ssn_vault',
      column: 'ssn',
      verdict: 'masked',
      tier: 'restricted',
    },
    { table: 'ssn_vault', column: 'name', verdict: 'masked', tier: 'identity' },
    { table: 'ssn_vault', column: 'note', verdict: 'review', tier: null },
    { table: 'rates', column: 'rate', verdict: 'clear', tier: null },
  ] as const;
  const of = (values: RealValues | null) =>
    leaving('db', 'ssn_vault', { key: 7 }, [...scan], values, null);
  const key = (over: Partial<ValuesCaller>) =>
    realValues([valuesCaller('key', 7, over)]);

  it('follows what the key gets', () => {
    expect(of(key({ values: 'masked' }))).toMatchObject({
      clear: [],
      masked: ['ssn', 'name', 'note'],
    });
    expect(of(key({ exceptRestricted: true }))).toMatchObject({
      clear: ['name'],
      masked: ['ssn', 'note'],
    });
    expect(of(key({})).clear).toEqual(['ssn', 'name', 'note']);
  });

  it('says so when it is not known', () => {
    expect(of(null).unsure).toEqual(['ssn', 'name', 'note']);
    expect(
      leavingWords(leaving('db', 'x', { key: 7 }, null, null, null), 'x')
    ).toBe('Whether x holds personal data is not known.');
    expect(
      leavingWords(
        leaving('db', 'x', { key: 7 }, null, null, ['id', 'email']),
        'x'
      )
    ).toBe(
      'email would go out as stored. Judged by column names: x was not scanned.'
    );
    expect(
      leavingWords(
        leaving('db', 'rates', { key: 7 }, [...scan], null, null),
        'rates'
      )
    ).toBe('The last scan found no personal data in rates.');
  });
});

describe('who called, and what they got', () => {
  const call = (more: object) =>
    ({ caller: null, user: null, appId: 1, verb: 'GET', ...more }) as Call;

  it('names the pages of DreamFactory as what they are', () => {
    const docs = { builtIn: true, caller: 'api_docs' };
    expect(callerName(call(docs))).toBe('DreamFactory API docs');
    const mine = call({ ...docs, user: 'Dora', userId: 1 });
    expect(callerName(mine, 1)).toBe('You, in the API docs');
    expect(callerName(mine, 2)).toBe('Dora, in the API docs');
    expect(callerName(call({ caller: 'api_docs' }))).toBe('api_docs');
  });

  it('says how personal columns went out', () => {
    expect(
      personalWords([
        call({ realFields: ['ssn'], maskedFields: ['email'] }),
        call({ realFields: ['ssn', 'name'], maskedFields: [] }),
      ])
    ).toBe('as stored: ssn, name');
    expect(personalWords([call({ maskedFields: ['email'] })])).toBe(
      '1 column covered'
    );
    // What was left out is counted apart, where the server says so.
    const both = call({
      maskedFields: ['email', 'city', 'plan'],
      realFields: [],
      noneFields: ['city', 'plan'],
    });
    expect(personalWords([both])).toBe('1 column covered, 2 not given');
    expect(
      personalWords([
        call({
          maskedFields: ['city'],
          realFields: [],
          noneFields: ['city'],
        }),
      ])
    ).toBe('1 column not given');
    expect(personalWords([call({})])).toBe('');
  });

  it('names what a rule on rows was missing', () => {
    expect(reasonOf(aCall({ reason: 'needs_person' }))).toContain(
      'who is signed in'
    );
    expect(reasonOf(aCall({ reason: 'no_value' }))).toContain('not set');
  });
});
