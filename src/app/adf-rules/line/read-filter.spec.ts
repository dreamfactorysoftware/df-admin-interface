import { RULE_FIXTURES, bookOf } from 'src/app/shared/rules/rules.fixture';
import { readFilterText } from './read-filter';

const book = bookOf(RULE_FIXTURES.small);
const say = (key: string, params: Record<string, unknown> = {}) =>
  [key, ...Object.values(params)].join(' ');
const read = (text: string, of = book) => readFilterText(text, of, say);

describe('a name in the line', () => {
  it('opens the rules at a table, however it is written', () => {
    for (const text of ['card_vault', 'Card Vault']) {
      const reading = read(text)!;
      expect(reading.entries).toHaveLength(1);
      expect(reading.entries[0]).toMatchObject({
        path: '/home',
        query: { table: 'card_vault' },
      });
      expect(reading.words[0].as).toBe('rules.line.table');
    }
  });

  it('opens them for a caller', () => {
    const [{ callers }] = book.seats.filter(seat => seat.callers.length);
    const entries = read(callers[0].name)!.entries;
    expect(entries.map(({ query }) => query)).toContainEqual({
      caller: callers[0].id,
    });
  });

  it('prefers the whole name to its beginnings', () => {
    const name = book.tables(book.apis[0]).names[0];
    const all = read(name)!.entries;
    expect(all.every(({ id }) => !id.includes(`${name}_`))).toBe(true);
  });

  it('leaves a sentence, two letters and the unknown to others', () => {
    for (const text of ['ca', 'zzz nothing', 'give the shop customer']) {
      expect(read(text)).toBeNull();
    }
  });

  it('takes two names for a caller or a role and a table, in either order', () => {
    const [{ who, role, callers }] = book.seats.filter(
      seat => seat.callers.length
    );
    const door = (caller: string) => ({
      caller,
      api: book.apis.find(api => book.tables(api).names.includes('card_vault'))!
        .name,
      columns: 'card_vault',
    });
    for (const text of [
      `${callers[0].name} card_vault`,
      `card vault ${callers[0].name}`,
    ]) {
      const reading = read(text)!;
      expect(reading.entries.map(({ query }) => query)).toContainEqual(
        door(callers[0].id)
      );
      expect(reading.words.map(({ as }) => as).sort()).toEqual([
        'rules.line.caller',
        'rules.line.table',
      ]);
    }
    if (role.name !== callers[0].name) {
      expect(
        read(`${role.name} card_vault`)!.entries.map(({ query }) => query)
      ).toContainEqual(door(who));
    }
    // One word more is a sentence.
    expect(read(`${callers[0].name} wants card_vault`)).toBeNull();
  });

  it('reads the two questions', () => {
    expect(read('only broken')!.entries[0].query).toEqual({ only: 'broken' });
    expect(read('personal data')!.entries[0].query).toEqual({
      only: 'personal',
    });
  });

  it('does not offer personal data where nothing is known about it', () => {
    expect(read('personal', bookOf(RULE_FIXTURES.plain))).toBeNull();
  });

  it('says once what a caller and a role of the same name get', () => {
    const [seat] = book.seats.filter(one => one.callers.length);
    const [caller] = seat.callers;
    const same = {
      ...book,
      apis: [],
      seats: [
        {
          ...seat,
          role: { ...seat.role, name: 'Portal' },
          callers: [{ ...caller, name: 'Portal' }],
        },
      ],
    } as unknown as typeof book;
    const { entries } = readFilterText('portal', same, say)!;
    expect(entries.map(({ query }) => query)).toEqual([{ caller: caller.id }]);

    const other = {
      ...same,
      seats: [
        ...same.seats,
        {
          ...same.seats[0],
          who: 'role:99',
          role: { ...seat.role, id: 99, name: 'Second' },
          callers: [{ ...caller, id: 'agent:9', name: 'Portal' }],
        },
      ],
    } as unknown as typeof book;
    expect(
      readFilterText('portal', other, say)!.entries.map(({ type }) => type)
    ).toEqual(['Portal', 'Second']);
  });
});
