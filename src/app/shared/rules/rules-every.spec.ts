import { RuleSheetAnswer, rightsFrom, sheetFrom } from './rules-from-server';

const answer = (tablesKnown: boolean): RuleSheetAnswer =>
  ({
    apis: [
      {
        serviceId: 1,
        service: 'shop',
        label: 'Shop',
        type: 'mysql',
        kind: 'tables',
        isActive: true,
        tables: tablesKnown ? 4 : null,
        tablesKnown,
        roles: {
          7: { r: 1, c: 0, u: 0, d: 0, filtered: 0, other: 0, all: 'rc' },
        },
      },
    ],
    roles: [],
    callers: [],
  }) as unknown as RuleSheetAnswer;

const countsOf = (known: boolean) => {
  const from = answer(known);
  const [api] = sheetFrom(from).apis;
  return rightsFrom([from]).span(7, api)?.counts;
};

describe('procedures in the sheet of the server', () => {
  const runs = (other?: Array<[component: string, role: number]>) => {
    const from = answer(true);
    (from.apis[0].roles[7] as { other: number }).other = 1;
    const [api] = sheetFrom(from).apis;
    if (other) {
      from.other = other.map(([component, role]) => ({
        service: 'shop',
        component,
        can: { [role]: 'r' },
      }));
    }
    return rightsFrom([from]).span(7, api)?.other;
  };

  it('counts those that are named', () => {
    expect(
      runs([
        ['_proc/close', 7],
        ['_proc/*', 8],
      ])
    ).toBe(1);
  });

  it('gives no number for a line about all of them', () => {
    expect(runs([['_proc/*', 7]])).toBe('procedures');
    expect(runs([['_func/*', 7]])).toBe('functions');
  });

  it('gives no number where only the lines are counted', () => {
    expect(runs()).toBe('some');
  });
});

describe('a role with a line for all tables', () => {
  it('reaches all of them while the tables are not known', () => {
    expect(countsOf(false)).toEqual({
      read: 'all',
      create: 'all',
      change: 0,
      delete: 0,
    });
  });

  it('has its number where they are known', () => {
    expect(countsOf(true)).toEqual({
      read: 1,
      create: 0,
      change: 0,
      delete: 0,
    });
  });
});
