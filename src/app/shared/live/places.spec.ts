import type { RuleBook } from '../rules/rule-book';
import { isSensitive, placesOf, writesOf } from './places';

const api = (name: string, extra = {}) => ({
  name,
  kind: 'tables',
  on: true,
  ...extra,
});
const RULES: Record<string, string[]> = {
  'shop/prices': ['read'],
  'shop/orders': ['read', 'change'],
};
const book = {
  apis: [api('shop'), api('people'), api('off', { on: false })],
  tables: ({ name }: { name: string }) => ({
    names:
      name === 'shop'
        ? ['areas', 'orders', 'prices', 'salaries']
        : ['desks', 'staff'],
  }),
  closed: (_: unknown, table: string) => table === 'salaries',
  kinds: (_: unknown, table: string) => (table === 'staff' ? ['name'] : []),
  rule: (_: string, { name }: { name: string }, table?: string) => ({
    verbs: RULES[`${name}/${table}`] ?? [],
    span: { counts: { read: name === 'shop' ? 2 : 0 } },
  }),
} as unknown as RuleBook;
const names = (places: { table: string }[]) => places.map(one => one.table);

describe('what one caller reads and what not', () => {
  const places = placesOf(book, 'key:7');

  it('lists every table of the databases that are on, sensitive ones first', () => {
    expect(names(places.reads)).toEqual(['orders', 'prices']);
    expect(names(places.not)).toEqual(['salaries', 'areas']);
    expect(names(places.elsewhere)).toEqual(['staff', 'desks']);
    expect(places.not.map(one => isSensitive(book, one))).toEqual([
      true,
      false,
    ]);
  });

  it('tries a change only where the rule does not allow any', () => {
    const { may, refused } = writesOf(book, 'key:7', places.reads);
    expect(names(may)).toEqual(['orders']);
    expect(refused?.table).toBe('prices');
    const [orders] = places.reads;
    expect(writesOf(book, 'key:7', [orders]).refused).toBeNull();
  });

  it('never tries it where a call can cost money', () => {
    const paid = { ...places.reads[1], api: api('shop', { charged: true }) };
    expect(writesOf(book, 'key:7', [paid as never]).refused).toBeNull();
  });
});
