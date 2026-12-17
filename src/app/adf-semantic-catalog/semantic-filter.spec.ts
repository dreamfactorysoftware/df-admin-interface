import {
  FilterCondition,
  ValueKind,
  blankCondition,
  canSortBy,
  conditionProblem,
  fitsKind,
  operatorsFor,
  paramColumns,
  paramNameFor,
  paramTypeFor,
  parseFilter,
  parseOrder,
  toParamName,
  valueKind,
  writeCondition,
  writeFilter,
  writeOrder,
} from './semantic-filter';

const cond = (c: Partial<FilterCondition>): FilterCondition => ({
  ...blankCondition(),
  ...c,
});

/** What a filter says, without the text it was read from. */
const rows = (filter: string) => {
  const parsed = parseFilter(filter);
  return (
    parsed && [
      parsed.join,
      ...parsed.conditions.map(c =>
        c.param
          ? [c.column, c.op, { param: c.param }]
          : [c.column, c.op, ...(c.values.length ? c.values : [c.value])]
      ),
    ]
  );
};

describe('parseFilter', () => {
  it.each<[string, unknown[]]>([
    ['', ['and']],
    ['status = 2', ['and', ['status', '=', '2']]],
    ["state='CA'", ['and', ['state', '=', 'CA']]],
    ['name = "O\'Brien"', ['and', ['name', '=', "O'Brien"]]],
    ['total >= 10.5', ['and', ['total', '>=', '10.5']]],
    ['a <> 1', ['and', ['a', '!=', '1']]],
    ['(a = 1) and (b = 2)', ['and', ['a', '=', '1'], ['b', '=', '2']]],
    ['a = 1 AND b = 2', ['and', ['a', '=', '1'], ['b', '=', '2']]],
    [
      '(a = 1) or (b = 2) or (c = 3)',
      ['or', ['a', '=', '1'], ['b', '=', '2'], ['c', '=', '3']],
    ],
    ["state in ('CA','NY')", ['and', ['state', 'in', 'CA', 'NY']]],
    ['id not in (1,2)', ['and', ['id', 'not in', '1', '2']]],
    ['ended_on is null', ['and', ['ended_on', 'is null', '']]],
    ['ended_on is not null', ['and', ['ended_on', 'is not null', '']]],
    ["name like '%ann%'", ['and', ['name', 'contains', 'ann']]],
    ["name like 'ann%'", ['and', ['name', 'starts with', 'ann']]],
    ["name like '%ann'", ['and', ['name', 'ends with', 'ann']]],
    ["name like 'a%n'", ['and', ['name', 'like', 'a%n']]],
    [
      'customer_id = {customer_id}',
      ['and', ['customer_id', '=', { param: 'customer_id' }]],
    ],
    ["name like '%{part}%'", ['and', ['name', 'contains', { param: 'part' }]]],
    ['Sent On > 2025-01-01', ['and', ['Sent On', '>', '2025-01-01']]],
  ])('reads %p', (filter, expected) => {
    expect(rows(filter)).toEqual(expected);
  });

  it.each([
    ['mixed and / or', '(a = 1) and ((b = 2) or (c = 3))'],
    ['a negated group', 'not (a = 1)'],
    ['a negated operator', "name not like 'x%'"],
    ['between', 'total between 1 and 5'],
    ['a function', 'created_at > NOW()'],
    ['a lookup', "region = '{user.region}'"],
    ['a compared null, which is the word', 'ended_on = null'],
    ['contains with quotes, which are searched for', "name contains 'ann'"],
    ['a param inside a list', 'id in ({ids})'],
    ['text only', 'whatever'],
    ['unbalanced parentheses', '(a = 1) and (b = 2'],
  ])('leaves %s as text', (_, filter) => {
    expect(parseFilter(filter)).toBeNull();
  });
});

describe('writeFilter', () => {
  const kinds: Record<string, ValueKind> = {
    id: 'integer',
    total: 'number',
    ok: 'boolean',
    day: 'date',
    name: 'text',
  };
  const kindOf = (c: string) => kinds[c] ?? 'unknown';

  it.each<[Partial<FilterCondition>, string]>([
    [{ column: 'id', op: '=', value: '7' }, 'id = 7'],
    [{ column: 'total', op: '>=', value: '10.5' }, 'total >= 10.5'],
    [{ column: 'ok', op: '=', value: 'true' }, 'ok = true'],
    [{ column: 'day', op: '<', value: '2025-01-01' }, "day < '2025-01-01'"],
    // A zip code in a text column stays text.
    [{ column: 'name', op: '=', value: '02134' }, "name = '02134'"],
    [{ column: 'zip', op: '=', value: '02134' }, "zip = '02134'"],
    [{ column: 'zip', op: '=', value: '42' }, 'zip = 42'],
    [{ column: 'name', op: '=', value: "O'Brien" }, 'name = "O\'Brien"'],
    [{ column: 'id', op: 'in', values: ['1', '2'] }, 'id in (1,2)'],
    [{ column: 'name', op: 'not in', values: ['a'] }, "name not in ('a')"],
    [{ column: 'day', op: 'is null' }, 'day is null'],
    [{ column: 'name', op: 'contains', value: 'an' }, "name like '%an%'"],
    [{ column: 'name', op: 'starts with', value: 'an' }, "name like 'an%'"],
    [{ column: 'name', op: 'ends with', value: 'an' }, "name like '%an'"],
    [{ column: 'id', op: '=', param: 'id' }, 'id = {id}'],
    [{ column: 'name', op: 'contains', param: 'q' }, "name like '%{q}%'"],
  ])('writes %p', (c, expected) => {
    const written = writeCondition(cond(c), kindOf(c.column as string));
    expect(written).toBe(expected);
    expect(conditionProblem(cond(c), kindOf(c.column as string))).toBeNull();
  });

  it('joins several with parentheses around each', () => {
    const conditions = [
      cond({ column: 'id', value: '1' }),
      cond({ column: 'name', value: 'x' }),
    ];
    expect(writeFilter({ join: 'or', conditions }, kindOf)).toBe(
      "(id = 1) or (name = 'x')"
    );
    expect(writeFilter({ join: 'and', conditions: [] }, kindOf)).toBe('');
  });

  it('writes a condition nobody edited back as it was', () => {
    const parsed = parseFilter("status<2 and state='CA'");
    expect(parsed).not.toBeNull();
    const { join, conditions } = parsed!;
    expect(conditions.map(c => c.source)).toEqual(['status<2', "state='CA'"]);
    delete conditions[1].source;
    conditions[1].value = 'NY';
    expect(writeFilter({ join, conditions }, kindOf)).toBe(
      "(status<2) and (state = 'NY')"
    );
  });
});

describe('conditionProblem', () => {
  // Each of these was refused, or read differently, by a DreamFactory server.
  it.each<[Partial<FilterCondition>, string]>([
    [{ column: 'name', op: 'contains', value: 'made in china' }, ' in '],
    [{ column: 'name', op: 'contains', value: 'a >= b' }, '>='],
    [{ column: 'name', op: '=', value: 'x) and (y' }, ') and ('],
    [{ column: 'name', op: 'contains', value: 'a=b' }, '='],
    [{ column: 'name', op: '=', value: '{state}' }, '{state}'],
  ])('names what %p cannot hold', (c, text) => {
    expect(conditionProblem(cond(c), 'text')).toBe(text);
  });

  it('allows the same words where they do no harm', () => {
    const c = cond({ column: 'name', op: '=', value: 'made in china' });
    expect(conditionProblem(c, 'text')).toBeNull();
  });
});

describe('column types', () => {
  it.each<[string | undefined, ValueKind, string]>([
    ['integer', 'integer', 'integer'],
    ['id', 'integer', 'integer'],
    ['user_id_on_create', 'integer', 'integer'],
    ['decimal', 'number', 'number'],
    ['money', 'number', 'number'],
    ['boolean', 'boolean', 'boolean'],
    ['date', 'date', 'date'],
    ['timestamp_on_update', 'date', 'date'],
    ['string', 'text', 'string'],
    ['point', 'text', 'string'],
    [undefined, 'unknown', 'string'],
  ])('%p is %p', (type, kind, param) => {
    expect(valueKind(type)).toBe(kind);
    expect(paramTypeFor(kind)).toBe(param);
  });

  it('offers pattern operators for text only, and always the current one', () => {
    expect(operatorsFor('text', '=')).toContain('contains');
    expect(operatorsFor('integer', '=')).not.toContain('contains');
    expect(operatorsFor('integer', 'contains')).toContain('contains');
    expect(operatorsFor('boolean', '=')).toEqual([
      '=',
      '!=',
      'is null',
      'is not null',
    ]);
  });

  it.each<[string, ValueKind, boolean]>([
    ['7', 'integer', true],
    ['7.5', 'integer', false],
    ['7.5', 'number', true],
    ['', 'number', false],
    ['2025-01-31', 'date', true],
    ['31/01/2025', 'date', false],
    ['anything', 'text', true],
  ])('%p fits %p: %p', (value, kind, fits) => {
    expect(fitsKind(value, kind)).toBe(fits);
  });
});

describe('param names', () => {
  it.each([
    ['customer_id', 'customer_id'],
    ['Sent On', 'Sent_On'],
    ['2nd name', '_2nd_name'],
    ['limit', 'limit_value'],
    ['Offset', 'Offset_value'],
    ['%', ''],
  ])('%p becomes %p', (text, name) => {
    expect(toParamName(text)).toBe(name);
  });

  it('are unlike those in use', () => {
    expect(paramNameFor('day', '=', 'text', [])).toBe('day');
    expect(paramNameFor('day', '=', 'text', ['day', 'day_2'])).toBe('day_3');
    expect(paramNameFor('', '=', 'unknown', [])).toBe('value');
    expect(paramNameFor('day', '>', 'date', ['start_date'])).toBe(
      'start_date_2'
    );
  });

  it.each([
    ['>=', 'date', 'start_date'],
    ['>', 'date', 'start_date'],
    ['<=', 'date', 'end_date'],
    ['<', 'date', 'end_date'],
    ['=', 'date', 'date'],
    ['>=', 'integer', 'min_total'],
    ['>', 'unknown', 'min_total'],
    ['<=', 'number', 'max_total'],
    ['<', 'number', 'max_total'],
    ['!=', 'integer', 'total'],
    ['contains', 'text', 'total'],
  ] as const)('say what %s on a %s is: %s', (op, kind, name) => {
    expect(paramNameFor('total', op, kind, [])).toBe(name);
  });

  it('are traced to the column they are compared with', () => {
    expect(
      paramColumns("(day >= {from}) and ((id = {id}) or (name like '{n}%'))")
    ).toEqual({ from: 'day', id: 'id', n: 'name' });
    expect(paramColumns('not a filter {x}')).toEqual({});
  });
});

describe('order', () => {
  it('reads columns with their direction', () => {
    expect(parseOrder('')).toEqual([]);
    expect(parseOrder('day DESC, id')).toEqual([
      { column: 'day', desc: true },
      { column: 'id', desc: false },
    ]);
  });

  it.each(['day desc nulls last', 'Sent On desc', 'day  desc', 'lower(name)'])(
    'leaves %p as text',
    order => {
      expect(parseOrder(order)).toBeNull();
    }
  );

  it('writes the picked columns and skips an empty row', () => {
    expect(
      writeOrder([
        { column: 'day', desc: true },
        { column: '', desc: false },
        { column: 'id', desc: false },
      ])
    ).toBe('day desc, id asc');
  });

  it('cannot use a column with a space in its name', () => {
    expect(canSortBy('day')).toBe(true);
    expect(canSortBy('Sent On')).toBe(false);
  });
});
