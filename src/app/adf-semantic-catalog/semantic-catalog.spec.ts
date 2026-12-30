import {
  SEMANTIC_KINDS,
  SEMANTIC_STATUSES,
  TermMapping,
  cleanDefinition,
  exposesService,
  filterPlaceholders,
  glossaryTarget,
  mappedValue,
  numberText,
  overviewTotals,
  parseExportDoc,
  requestUrl,
  serverMessage,
  stableStringify,
  validateDefinition,
  explainedColumns,
} from './semantic-catalog';
import { enT } from './semantic-i18n.testing';

/** Names the message instead of quoting it, so copy can change freely. */
const keys = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

describe('semantic catalog helpers', () => {
  it('lists the long kind last, so it buries nothing', () => {
    expect(SEMANTIC_KINDS).toEqual(['metric', 'query', 'note', 'term']);
    for (const kind of SEMANTIC_KINDS) {
      expect(enT(`kinds.${kind}.one`)).not.toBe('');
      expect(enT(`kinds.${kind}.many`)).not.toBe('');
    }
  });

  it('sums the counts of a database over the kinds', () => {
    expect(
      overviewTotals({
        counts: {
          metric: { approved: 3, draft: 1 },
          term: { approved: 11, stale: 2 },
          note: {},
        },
      })
    ).toEqual({ draft: 1, approved: 14, stale: 2 });
    const none = Object.fromEntries(SEMANTIC_STATUSES.map(s => [s, 0]));
    expect(overviewTotals({ counts: {} })).toEqual(none);
    // PHP writes an empty map as a list unless told otherwise.
    expect(overviewTotals({ counts: [] as any })).toEqual(none);
    expect(overviewTotals({ counts: undefined as any })).toEqual(none);
  });

  it('knows which servers expose a database', () => {
    expect(exposesService({ exposes: ['claims'] }, 'Claims')).toBe(true);
    expect(exposesService({ exposes: ['claims'] }, 'claim')).toBe(false);
    expect(exposesService({ exposes: [] }, 'claims')).toBe(false);
    // null = every database
    expect(exposesService({ exposes: null }, 'claims')).toBe(true);
  });

  it('writes numbers in the notation of the reader, every digit kept', () => {
    const en = (v: unknown) => numberText(v, 'en');
    expect(en(6000)).toBe('6,000');
    expect(en('139199400')).toBe('139,199,400');
    expect(en(0)).toBe('0');
    expect(en('-1234.5')).toBe('-1,234.5');
    expect(en(0.1 + 0.2)).toBe('0.30000000000000004');
    expect(en('12345678901234567890.123456789')).toBe(
      '12,345,678,901,234,567,890.123456789'
    );
    // An amount keeps its cents; the padding of a driver goes.
    expect(en('4059.50')).toBe('4,059.50');
    expect(en('92799.600000000000')).toBe('92,799.6');
    expect(en('5.0000')).toBe('5');
    expect(en('-0.00')).toBe('0.00');
    expect(numberText('1234567.5', 'de')).toBe('1.234.567,5');
    // Codes, dates and everything else stay what they are.
    for (const v of ['007', '1e21', 1e21, '', ' ', '2025-01-01', 'G', NaN]) {
      expect(en(v)).toBeNull();
    }
    for (const v of [null, undefined, true, {}, []]) expect(en(v)).toBeNull();
  });

  it('writes a request as a URL that survives a shell and a chat', () => {
    expect(
      requestUrl(
        {
          method: 'GET',
          path: 'claims/_table/Appeal%20Letters',
          query: {
            filter: "(a = 'b+c') and (d < 1)",
            limit: 10,
            include_count: true,
          },
        },
        'https://df.example'
      )
    ).toBe(
      'https://df.example/api/v2/claims/_table/Appeal%20Letters' +
        '?filter=%28a%20%3D%20%27b%2Bc%27%29%20and%20%28d%20%3C%201%29' +
        '&limit=10&include_count=true'
    );
    expect(
      requestUrl({ method: 'GET', path: 'claims/_table/x', query: {} }, '')
    ).toBe('/api/v2/claims/_table/x');
  });

  it('finds distinct filter placeholders in first-use order', () => {
    expect(
      filterPlaceholders('a = {x} and b = {y_1} or c = {x} and d = {9bad}')
    ).toEqual(['x', 'y_1']);
    expect(filterPlaceholders(undefined)).toEqual([]);
  });

  it('mirrors the cheap server checks per kind', () => {
    expect(validateDefinition('term', { meaning: '' }, 'x', keys)).toContain(
      'validation.meaning'
    );
    expect(
      validateDefinition(
        'term',
        { meaning: 'm', maps_to: { table: 't', value: 'v' } },
        'x',
        keys
      )
    ).toContain('validation.mapValueField');
    expect(
      validateDefinition(
        'metric',
        { table: 'orders', aggregates: [{ function: 'SUM', field: '*' }] },
        'x',
        keys
      )
    ).toContain('validation.aggStar:{"n":1}');
    expect(
      validateDefinition(
        'metric',
        { table: 'orders', aggregates: [{ function: 'COUNT', field: '*' }] },
        'x',
        keys
      )
    ).toEqual([]);
    expect(
      validateDefinition(
        'query',
        { question: 'q', table: 'orders', limit: 5000 },
        '',
        keys
      )
    ).toEqual(['validation.name', 'validation.limit']);
  });

  it('drops empty optionals and keeps required explicit on params', () => {
    expect(
      cleanDefinition('query', {
        question: ' Orders? ',
        table: 'orders',
        fields: [],
        filter: 'customer_id = {cid}',
        order: '',
        limit: null,
        related: '',
        params: [
          { name: 'cid', type: 'integer', required: true, description: '' },
          { name: '', type: 'string' },
        ],
      })
    ).toEqual({
      question: 'Orders?',
      table: 'orders',
      filter: 'customer_id = {cid}',
      params: [{ name: 'cid', type: 'integer', required: true }],
    });
    expect(
      cleanDefinition('term', {
        meaning: 'm',
        synonyms: [],
        maps_to: { table: 'orders', field: '', value: 'x', filter: '' },
      })
    ).toEqual({ meaning: 'm', maps_to: { table: 'orders' } });
  });

  it('keeps every scalar a term maps to, and a filter beside it', () => {
    for (const value of [2, 0, true, false, null, '', ' x ']) {
      const def = {
        meaning: 'm',
        maps_to: { table: 't', field: 'f', value, filter: 'a = 1' },
      };
      expect(cleanDefinition('term', def)).toEqual(def);
      expect(validateDefinition('term', def, 'n', keys)).toEqual([]);
    }
    for (const value of [0, false, null]) {
      expect(
        validateDefinition(
          'term',
          { meaning: 'm', maps_to: { table: 't', value } },
          'n',
          keys
        )
      ).toEqual(['validation.mapValueField']);
    }
  });

  it('an edited value keeps the type of the stored one when it still fits', () => {
    expect(mappedValue(2, '2')).toBe(2);
    expect(mappedValue(2, ' 3 ')).toBe(3);
    expect(mappedValue(2, 'two')).toBe('two');
    expect(mappedValue(0, '')).toBe('');
    expect(mappedValue(2, 'NaN')).toBe('NaN');
    expect(mappedValue(2, 'Infinity')).toBe('Infinity');
    expect(mappedValue('2', '3')).toBe('3');
    expect(mappedValue(true, 'false')).toBe(false);
    expect(mappedValue(null, 'null')).toBeNull();
    expect(mappedValue(null, 'x')).toBe('x');
    expect(mappedValue(undefined, ' x ')).toBe('x');
  });

  it('shows null, zero and value-plus-filter mappings in full', () => {
    const target = (maps_to: TermMapping) => glossaryTarget({ maps_to }, enT);
    expect(target({ table: 't', field: 'f', value: null })).toBe('t.f = null');
    expect(target({ table: 't', field: 'f', value: 0 })).toBe('t.f = 0');
    expect(target({ table: 't', field: 'f', value: 3, filter: 'a = 1' })).toBe(
      't.f = 3 where a = 1'
    );
  });

  it('compares definitions independent of key order', () => {
    expect(stableStringify({ b: 1, a: [{ y: 2, x: 1 }] })).toBe(
      stableStringify({ a: [{ x: 1, y: 2 }], b: 1 })
    );
  });

  it('cleans and validates notes; keeps examples on metrics and queries', () => {
    expect(
      cleanDefinition('note', {
        text: ' departments has test rows ',
        severity: 'bogus',
        applies_to: [
          { table: 'departments', field: '' },
          { table: '', field: 'x' },
          { table: 'buildings', field: 'dept_no' },
        ],
      })
    ).toEqual({
      text: 'departments has test rows',
      severity: 'warning',
      applies_to: [
        { table: 'departments' },
        { table: 'buildings', field: 'dept_no' },
      ],
    });
    expect(
      cleanDefinition('note', {
        text: 'Amounts are USD',
        severity: 'info',
        applies_to: [],
      })
    ).toEqual({
      text: 'Amounts are USD',
      severity: 'info',
    });
    expect(
      validateDefinition(
        'note',
        { text: '', applies_to: [{ table: '' }] },
        'n',
        keys
      )
    ).toEqual(['validation.text', 'validation.targetTable:{"n":1}']);
    expect(validateDefinition('note', { text: 't' }, 'n', enT)).toEqual([]);
    expect(
      cleanDefinition('metric', {
        table: 'orders',
        aggregates: [{ function: 'COUNT', field: '*', alias: '' }],
        examples: [' How many orders? ', '', 'Order count'],
      })
    ).toEqual({
      table: 'orders',
      aggregates: [{ function: 'COUNT', field: '*' }],
      examples: ['How many orders?', 'Order count'],
    });
    expect(
      cleanDefinition('query', { question: 'q', table: 't', examples: [] })
    ).toEqual({ question: 'q', table: 't' });
  });

  it('reads export documents', () => {
    expect(parseExportDoc('not json')).toBeNull();
    expect(parseExportDoc('{"foo": 1}')).toBeNull();
    expect(
      parseExportDoc(
        '{"service":"db","entries":[{"kind":"term","name":"a","definition":{"meaning":"m"}}]}'
      )
    ).toEqual({
      service: 'db',
      entries: [{ kind: 'term', name: 'a', definition: { meaning: 'm' } }],
    });
    expect(
      parseExportDoc('[{"kind":"term","name":"a","definition":{}}]')?.entries
    ).toHaveLength(1);
  });

  it('prefers the raw server message over the normalized one', () => {
    expect(
      serverMessage(
        {
          message: 'errors.databaseConstraint',
          raw: { error: { message: 'column orders.amount does not exist' } },
        },
        enT
      )
    ).toBe('column orders.amount does not exist');
    expect(serverMessage({}, keys)).toBe('errors.requestFailed');
  });

  it('decodes the entities of a server message once, as text', () => {
    const msg = (message: string) =>
      serverMessage({ raw: { error: { message } } }, enT);
    expect(msg('filter &quot;a &lt; 1&quot; in &Uuml;bersicht')).toBe(
      'filter "a < 1" in Übersicht'
    );
    expect(msg('&amp;quot;')).toBe('&quot;');
    expect(msg('&lt;/textarea&gt;&lt;b&gt;x&lt;/b&gt;')).toBe(
      '</textarea><b>x</b>'
    );
    expect(msg('a < b')).toBe('a < b');
  });

  it('builds every message from i18n keys, with no English of its own', () => {
    expect(
      validateDefinition(
        'metric',
        {
          table: '',
          aggregates: [{ function: 'AVG', field: '*' }],
          params: [{ name: '9x', type: '' }],
        },
        '',
        keys
      )
    ).toEqual([
      'validation.name',
      'validation.table',
      'validation.aggStar:{"n":1}',
      'validation.paramName:{"name":"9x"}',
      'validation.paramType:{"name":"9x"}',
    ]);
  });
});

describe('explainedColumns', () => {
  const of = (kind: string, definition: object, status = 'approved') =>
    ({ kind, definition, status }) as never;

  it('takes terms and notes about a column, and nothing out of date', () => {
    expect([
      ...explainedColumns([
        of('term', { maps_to: { table: 'Loan', field: 'status', value: 'L' } }),
        of('term', { maps_to: { table: 'loan' } }),
        of('note', { applies_to: [{ table: 'loan', field: 'rate' }] }, 'draft'),
        of('term', { maps_to: { table: 'loan', field: 'fee' } }, 'stale'),
        of('metric', { table: 'loan', aggregates: [{ field: 'amount' }] }),
      ]),
    ]).toEqual(['loan.status', 'loan.rate']);
  });
});
