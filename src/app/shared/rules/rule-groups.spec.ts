import { columnsOf, groupsOf, OTHERS, seatsOf } from './rule-groups';
import { bookOf, RULE_FIXTURES } from './rules.fixture';
import type { Api } from './rules.types';

const { small, large, roles } = RULE_FIXTURES;

describe('groups of callers', () => {
  it('puts roles with equal rights and equal values together', () => {
    const same = (mask: string) => {
      const sheet = {
        ...small.sheet,
        roles: small.sheet.roles.map(role => ({ ...role, rights: 'same' })),
      };
      const data = {
        ...small.data!,
        roles: {
          'role:4': { mask: 'a', yes: 0, noReason: 0 },
          'role:7': { mask, yes: 0, noReason: 0 },
          'role:9': { mask: 'c', yes: 0, noReason: 0 },
        },
      };
      return bookOf({ ...small, sheet, data }).groups.map(
        ({ id, name, more, callers }) => [id, name, more, callers.length]
      );
    };
    expect(same('a')).toEqual([
      ['role:4', 'Order analyst', 1, 3],
      ['role:9', 'Underwriting', 0, 0],
    ]);
    expect(same('b')).toHaveLength(3);
  });

  it('parts AI from the keys of a role only where it gets other values', () => {
    const seats = (ai: boolean) => {
      const data = {
        ...small.data!,
        roles: {
          ...small.data!.roles,
          ...(ai && { 'role:4:ai': { mask: 'z', yes: 0, noReason: 0 } }),
        },
      };
      return bookOf({ ...small, data }).seats.map(({ who }) => who);
    };
    expect(seats(false)).toEqual(['role:4', 'role:7', 'role:9']);
    expect(seats(true)).toEqual(['role:4', 'role:4:ai', 'role:7', 'role:9']);
  });

  it('a role that is off is never taken for one that works', () => {
    const [first, ...others] = small.sheet.roles;
    const sheet = {
      ...small.sheet,
      roles: [
        { ...first, isActive: false, rights: 'x' },
        ...others.map(role => ({ ...role, rights: 'x' })),
      ],
    };
    const book = bookOf({ ...small, sheet, data: null });
    expect(book.groups).toHaveLength(2);
    expect(
      book.rule('role:4', book.api('orders') as Api, 'item')?.verbs
    ).toEqual([]);
  });

  it('few callers stand side by side, those without a caller last', () => {
    const columns = columnsOf(bookOf(small).groups);
    expect(columns.map(({ id }) => id)).toEqual(['role:4', 'role:7', 'role:9']);
  });

  it('many callers: pinned, groups by size, and the rest in one', () => {
    const { groups } = bookOf(large);
    const columns = columnsOf(groups, { pinned: ['role:7', 'nobody'] });
    expect(
      columns.map(c => [c.kind, c.pinned, c.groups[0].callers.length])
    ).toEqual([
      ['group', true, 1],
      ['group', false, 9],
      ['group', false, 7],
      ['group', false, 6],
      ['group', false, 5],
      ['group', false, 4],
      ['group', false, 2],
      ['others', false, 1],
    ]);
    expect(columns[7].groups).toHaveLength(7);
    expect(columnsOf(groups, { opened: [OTHERS] })).toHaveLength(14);
  });

  it('shows as many of a few callers as fit', () => {
    const { groups } = bookOf(small);
    const columns = columnsOf(groups, { room: groups.length - 1 });
    expect(columns).toHaveLength(groups.length - 1);
    expect(columns.map(({ kind }) => kind)).toEqual([
      ...Array(groups.length - 2).fill('group'),
      'others',
    ]);
  });

  it('loses nobody when there is no room', () => {
    const { groups, seats } = bookOf(roles);
    for (const room of [1, 2, 5, 9]) {
      const columns = columnsOf(groups, { room, pinned: ['role:200'] });
      expect(columns.length).toBeLessThanOrEqual(room);
      expect(columns.flatMap(c => c.groups)).toHaveLength(groups.length);
    }
    expect(seats).toHaveLength(300);
  });

  it('is quick with 300 roles', () => {
    const book = bookOf(roles);
    const start = performance.now();
    groupsOf(seatsOf(book.facts.sheet, book.facts.values), book.facts.values);
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('puts whom the page is about before the others, however small', () => {
    const { groups } = bookOf(roles);
    const last = groups[groups.length - 1];
    const columns = columnsOf(groups, {
      room: 2,
      about: group => group === last,
    });
    expect(columns.map(({ id }) => id)).toEqual([last.id, OTHERS]);
    expect(columns[1].groups).not.toContain(last);
  });
});
