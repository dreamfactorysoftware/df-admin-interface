import { FilterRule, buildFilter, parseFilter } from './endpoint-filter';

const TYPES: Record<string, string> = {
  id: 'id int',
  member_id: 'reference integer',
  code: 'string varchar',
  day: 'date date',
};
const typeOf = (field: string) => TYPES[field] ?? '';
const again = (filter: string) => buildFilter(parseFilter(filter), typeOf);

describe('the filter of an endpoint', () => {
  it.each([
    ['id=5', 'id', '=', '5'],
    ["(code != 'a''b')", 'code', '!=', "a'b"],
    ["code like '%x%'", 'code', 'like', 'x'],
    ["code like 'x%'", 'code', 'starts', 'x'],
    ["code like '%x'", 'code', 'ends', 'x'],
    ['(day IS NULL)', 'day', 'null', ''],
    ['day is not null', 'day', 'notNull', ''],
    ['id >= {query.from}', 'id', '>=', '{query.from}'],
  ])('reads %s', (filter, field, operator, value) => {
    expect(parseFilter(filter)).toEqual([{ field, operator, value }]);
  });

  it('writes numbers plain and a number in a column of text in quotes', () => {
    const rules: FilterRule[] = [
      { field: 'member_id', operator: '=', value: '4103' },
      { field: 'code', operator: '=', value: '007' },
    ];
    expect(buildFilter(rules, typeOf)).toBe(
      "(member_id = 4103) AND (code = '007')"
    );
  });

  it('is not misled by words in a value', () => {
    const filter = "(code = 'a AND (b OR c') AND (id > 3)";
    expect(parseFilter(filter)).toHaveLength(2);
    expect(again(filter)).toBe(filter);
  });

  it('keeps what it has no fields for', () => {
    const either = "(id = 1) OR (code like 'x')";
    expect(parseFilter(either)).toEqual([
      { field: '', operator: '=', value: '', raw: either },
    ]);
    expect(again(either)).toBe(either);
    expect(again('(id in (1,2)) AND (id > 0)')).toBe(
      '(id in (1,2)) AND (id > 0)'
    );
  });

  it('leaves out a condition nobody has finished', () => {
    expect(
      buildFilter([{ field: 'code', operator: '=', value: '' }], typeOf)
    ).toBe('');
    expect(parseFilter('')).toEqual([]);
  });
});
