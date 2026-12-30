import { curlFor, openingOrder, readRows, requestPath } from './live-data';

const notice = (fields: string[]) => ({
  masked: true,
  fields,
  dropped: [],
  more: 0,
});

describe('live data', () => {
  it('opens on a table people come for', () => {
    expect(
      openingOrder([
        '_jobs',
        'claims_archive',
        'migrations',
        'members',
        'plans',
      ])
    ).toEqual(['members', 'plans', '_jobs', 'claims_archive', 'migrations']);
    expect(openingOrder(['ssn_vault'])).toEqual(['ssn_vault']);
    expect(
      openingOrder(
        ['active_members', '_jobs', 'members'],
        new Set(['active_members'])
      )
    ).toEqual(['members', 'active_members', '_jobs']);
  });

  it('opens on the table the API is named after', () => {
    expect(
      openingOrder(['Appeal Letters', 'claims'], new Set(), 'health_claims')[0]
    ).toBe('claims');
  });

  it('writes a path that survives spaces and quotes', () => {
    expect(requestPath('claims', "Adjuster's notes")).toBe(
      'claims/_table/Adjuster%27s%20notes?limit=10'
    );
  });

  it('copies a key, a placeholder for the session, and nothing for no key', () => {
    expect(curlFor('http://x/a', 5, 'abc')).toBe(
      "curl 'http://x/a' \\\n  -H 'X-DreamFactory-API-Key: abc'"
    );
    expect(curlFor('http://x/a', 'you')).toContain('YOUR_SESSION_TOKEN');
    expect(curlFor('http://x/a', 'wrong')).toContain('not-a-key');
    expect(curlFor('http://x/a', 'none')).toBe("curl 'http://x/a'");
  });

  describe('readRows', () => {
    const cells = (record: Record<string, unknown>, fields?: string[]) =>
      readRows([record], fields ? notice(fields) : null).rows[0].map(
        c => `${c.kind}:${c.text}`
      );

    it('takes from the server which columns are covered', () => {
      expect(cells({ ssn: '•••-••-3361', note: 'call' }, ['SSN'])).toEqual([
        'masked:•••-••-3361',
        'text:call',
      ]);
      expect(cells({ born: 1978, age: 47 }, ['born'])).toEqual([
        'masked:1978',
        'text:47',
      ]);
      expect(cells({ note: '• first' }, ['ssn'])).toEqual(['text:• first']);
      expect(cells({ email: 'EMAIL_12ab34cd' }, ['email'])).toEqual([
        'masked:EMAIL_12ab34cd',
      ]);
    });

    it('leaves bullets alone in an answer without masking', () => {
      expect(cells({ note: '• first' })).toEqual(['text:• first']);
    });

    it('says so when a masked number came back as null', () => {
      expect(cells({ age: null, city: null }, ['age'])).toEqual([
        'masked:null',
        'null:null',
      ]);
    });

    it('tells null from empty and shows nested values', () => {
      expect(cells({ a: null, b: '', c: false, d: { x: 1 } })).toEqual([
        'null:null',
        'text:',
        'text:false',
        'text:{"x":1}',
      ]);
    });

    it('keeps a column that only a later row has', () => {
      const { columns, rows } = readRows([{ a: 1 }, { a: 2, b: 3 }], null);
      expect(columns).toEqual(['a', 'b']);
      expect(rows[0][1].kind).toBe('null');
    });
  });
});
