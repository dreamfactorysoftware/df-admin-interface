import { SemanticEntry } from './semantic-catalog';
import { compareViews, entryView } from './semantic-entry-view';
import { enT } from './semantic-i18n.testing';

const view = (over: Partial<SemanticEntry>) =>
  entryView(
    {
      id: 4,
      service: 'claims',
      kind: 'term',
      name: 'denied claim',
      description: null,
      definition: {},
      status: 'approved',
      source: 'manual',
      stale_reason: null,
      approved_date: null,
      approved_by_id: null,
      created_date: '',
      last_modified_date: '',
      ...over,
    },
    enT
  );

describe('entryView', () => {
  it('a term: its meaning, and where it is found', () => {
    const v = view({
      definition: {
        meaning: 'The plan refused to pay.',
        synonyms: ['Denial'],
        maps_to: { table: 'claims', field: 'status', value: 3 },
      },
    });
    expect([v.title, v.says, v.code]).toEqual([
      'denied claim',
      'The plan refused to pay.',
      'claims.status = 3',
    ]);
    expect(v.run).toEqual({ id: 4 });
    expect(v.haystack).toContain('denial');
  });

  it.each([
    ['only words', { meaning: 'x' }, false],
    ['a column', { meaning: 'x', maps_to: { table: 't', field: 'f' } }, false],
    [
      'the value null',
      { meaning: 'x', maps_to: { table: 't', field: 'f', value: null } },
      true,
    ],
    [
      'a filter',
      { meaning: 'x', maps_to: { table: 't', filter: 'a > 1' } },
      true,
    ],
  ])('a term that is %s: can be run? %p', (_, definition, runs) => {
    expect(!!view({ definition }).run).toBe(runs);
  });

  it('a metric: what it calculates, in words', () => {
    const v = view({
      kind: 'metric',
      definition: {
        table: 'claims',
        aggregates: [
          { function: 'COUNT', field: '*' },
          { function: 'AVG', field: 'paid_cents' },
        ],
        group_by: ['status', 'plan'],
        filter: 'status = 2',
        unit: 'US cents',
        params: [{ name: 'since', type: 'date' }],
      },
    });
    expect(v.says).toBe('Count of rows, Average paid_cents by status, plan');
    expect(v.code).toBe('claims where status = 2');
    expect(v.unit).toBe('US cents');
    expect(v.params).toHaveLength(1);
  });

  it('a query leads with its question', () => {
    const v = view({
      kind: 'query',
      name: 'appeals by outcome',
      definition: { question: 'Which appeals were upheld?', table: 'appeals' },
    });
    expect([v.title, v.says, v.code]).toEqual([
      'Which appeals were upheld?',
      'appeals by outcome',
      'appeals',
    ]);
  });

  it.each([
    [{}, ''],
    [
      { order: 'principal desc', limit: 5 },
      ' sorted by principal descending, 5 rows at most',
    ],
    [{ order: 'a ASC, b  DESC,c' }, ' sorted by a, b descending, c'],
    [{ limit: 1 }, ', 1 row at most'],
  ])('a query: its sort and row limit, in words (%j)', (more, says) => {
    const definition = {
      question: 'q',
      table: 'loan',
      filter: 'a = 1',
      ...more,
    };
    expect(view({ kind: 'query', definition }).code).toBe(
      `loan where a = 1${says}`
    );
  });

  it('marks a note that warns, and nothing else', () => {
    const note = (severity: string) =>
      view({ kind: 'note', definition: { text: 'x', severity } }).warning;
    expect([note('warning'), note('info')]).toEqual([true, false]);
    expect(view({}).warning).toBe(false);
  });

  it.each([
    ['the plan  REFUSED to pay', ''],
    ['Denied claim.', ''],
    ['The plan refused to pay. Ask why.', 'The plan refused to pay. Ask why.'],
  ])('a description that only repeats the row is left out: %s', (d, shown) => {
    const definition = { meaning: 'The plan refused to pay.' };
    expect(view({ description: d, definition }).description).toBe(shown);
  });

  it('a note: its text and what it is about, with nothing to run', () => {
    const v = view({
      kind: 'note',
      definition: {
        text: 'Cents, not dollars.',
        applies_to: [
          { table: 'claims', field: 'paid_cents' },
          { table: 'fees' },
        ],
      },
    });
    expect([v.says, v.code, v.run]).toEqual([
      'Cents, not dollars.',
      'claims.paid_cents, fees',
      null,
    ]);
  });

  const LONG =
    'Amounts in the archive are in cents and were converted with the rate of the day';
  it.each([
    ['a sentence', 'In cents', 'In cents.', 'In cents', ''],
    [
      'the first of two',
      'In cents',
      'In cents. Divide\nby 100.',
      'In cents',
      'Divide by 100.',
    ],
    ['a shout', 'Never add!', 'Never add! Ask.', 'Never add!', 'Ask.'],
    [
      'how a long one starts',
      LONG,
      `${LONG} they were paid.`,
      `${LONG}…`,
      '…they were paid.',
    ],
    [
      'a chosen word',
      'claims',
      'claims are late.',
      'claims',
      'claims are late.',
    ],
    ['part of a word', 'claim', 'claims.', 'claim', 'claims.'],
  ])(
    'a note named after %s does not say it twice',
    (_, name, text, title, says) => {
      const v = view({ kind: 'note', name, definition: { text } });
      expect([v.title, v.says]).toEqual([title, says]);
      expect(v.haystack).toContain(text.toLowerCase());
    }
  );

  it('does not offer to run what the database no longer backs', () => {
    const definition = { question: 'q', table: 'gone' };
    expect(view({ kind: 'query', definition, status: 'stale' }).run).toBeNull();
  });

  it('marks AI drafts, until they are approved', () => {
    expect(view({ source: 'drafted', status: 'draft' }).aiDraft).toBe(true);
    expect(view({ source: 'drafted', status: 'approved' }).aiDraft).toBe(false);
    expect(view({ source: 'seeded', status: 'draft' }).aiDraft).toBe(false);
  });

  it.each([
    ['Paid by the plan. (AI draft, confidence 0.82)', 'Paid by the plan.'],
    ['(AI draft, confidence 1)', ''],
    ['Seeded from the database comment on claims.paid_cents.', ''],
    ['Seeded from the description of table claims.', ''],
    ['Written by hand', 'Written by hand'],
  ])('leaves out where a description came from: %s', (description, shown) => {
    expect(view({ description }).description).toBe(shown);
  });
});

it('sorts by kind, then by what the row is titled', () => {
  const rows = [
    view({ id: 1, name: 'b 10' }),
    view({ id: 2, name: 'b 9' }),
    view({ id: 3, name: 'A' }),
    view({
      id: 4,
      kind: 'query',
      name: 'a',
      definition: { question: 'Z?', table: 't' },
    }),
    view({
      id: 5,
      kind: 'query',
      name: 'z',
      definition: { question: 'A?', table: 't' },
    }),
    view({ id: 6, kind: 'metric' }),
  ];
  expect(rows.sort(compareViews).map(v => v.id)).toEqual([6, 5, 4, 3, 2, 1]);
});
