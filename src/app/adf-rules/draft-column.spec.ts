import { emptyAccess, newCaller } from '../adf-draft/draft-model';
import type { KeptDraft } from '../adf-draft/kept-drafts';
import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { sayIn } from '../shared/rules/say';
import { DRAFT, draftColumn } from './draft-column';

const book = bookOf(RULE_FIXTURES.small);
const say = sayIn('en', key =>
  key === 'rules.table.newCaller' ? 'A new caller' : undefined
);
const api = book.apis.find(
  one => one.kind === 'tables' && book.tables(one).names.length > 1
)!;
const [first, second] = book.tables(api).names;
const left = (...callers: Array<Parameters<typeof newCaller>[1]>) =>
  ({
    store: { callers: callers.map((more, i) => newCaller(i, more)) },
  }) as unknown as KeptDraft;
const reads = {
  [api.name]: {
    ...emptyAccess(),
    tables: { [first]: { verbs: ['read' as const], filters: [] } },
  },
};

describe('a draft beside what is in force', () => {
  it('is a column of its own that gets what the draft says', () => {
    const column = draftColumn(
      left({ name: 'Kiosk', access: reads }),
      book,
      say
    )!;
    expect(column).toMatchObject({ who: DRAFT, name: 'Kiosk', more: 0 });
    expect(column.book.rule(DRAFT, api, first)?.verbs).toEqual(['read']);
    expect(column.book.rule(DRAFT, api, second)?.verbs).toEqual([]);
    expect(column.book.rule(DRAFT, api)?.span?.counts.read).toBe(1);
    // It says nothing about what would arrive covered.
    expect(column.book.rule(DRAFT, api, first)?.values).toBeNull();
    // Nobody else is another one there.
    expect(column.book.seats.length).toBe(book.seats.length + 1);
  });

  it('keeps what the role of a known caller gets elsewhere', () => {
    const table = book
      .tables(api)
      .names.find(name =>
        book.seats.some(({ who }) => book.rule(who, api, name)?.verbs.length)
      )!;
    const seat = book.seats.find(
      ({ who }) => book.rule(who, api, table)?.verbs.length
    )!;
    const column = draftColumn(
      left({
        name: 'Known',
        existing: { role: seat.role.id, caller: null, rights: '' },
        access: { ...reads, other: emptyAccess() },
        touched: [],
      }),
      book,
      say
    )!;
    expect(column.book.rule(DRAFT, api, table)?.verbs).toEqual(
      book.rule(seat.who, api, table)?.verbs
    );
  });

  it('counts the others of the same draft, and has a word for no name', () => {
    expect(
      draftColumn(left({ access: reads }, { name: 'B' }), book, say)
    ).toMatchObject({ name: 'A new caller', more: 1 });
  });

  it('is not there while nobody gets anything with it', () => {
    expect(draftColumn(left({ name: 'Kiosk' }), book, say)).toBeNull();
    expect(draftColumn(left(), book, say)).toBeNull();
  });
});
