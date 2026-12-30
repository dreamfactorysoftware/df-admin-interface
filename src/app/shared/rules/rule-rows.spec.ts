import { rowsOf } from './rule-rows';
import { RULE_FIXTURES, bookOf } from './rules.fixture';

describe('the rows of a large server', () => {
  const book = bookOf(RULE_FIXTURES.large);
  const api = book.apis.find(one => book.tables(one).names.length > 1);
  const name = api?.name ?? '';

  it('stay folded until somebody asks', () => {
    const rows = rowsOf(book, { layout: 'counts' });
    expect(rows.every(({ kind }) => kind === 'api')).toBe(true);
  });

  it('show the tables of the one API that was asked for', () => {
    const rows = rowsOf(book, {
      layout: 'counts',
      apis: one => one.name === name,
    });
    expect(rows[0]).toMatchObject({ kind: 'api', id: name, open: true });
    expect(rows.length).toBe(1 + (api ? book.tables(api).names.length : 0));
  });
});

describe('a table no key reads', () => {
  const book = bookOf(RULE_FIXTURES.small);
  const kinds = (of: typeof book) =>
    rowsOf(of, { layout: 'lines' }).flatMap(row =>
      row.kind === 'closed' ? [row.table] : []
    );

  it('is one line, unless a role without a key may read it', () => {
    const [table] = kinds(book);
    expect(table).toBeDefined();
    const { who } = book.seats[0];
    const waiting = Object.create(book, {
      rule: {
        value: (
          one: string,
          ...place: Parameters<typeof book.rule> extends [string, ...infer Rest]
            ? Rest
            : never
        ) =>
          one === who && place[1] === table
            ? { ...book.rule(one, place[0], null), verbs: ['read'] }
            : book.rule(one, ...place),
      },
      closed: { value: book.closed.bind(book) },
    }) as typeof book;
    expect(kinds(waiting)).not.toContain(table);
  });
});
