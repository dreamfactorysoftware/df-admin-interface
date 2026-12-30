import type { OpenedKey, OpenedTable } from './opened-key';
import { fileName, headline, samplesOf, wasTried } from './receiver';

const table = (name: string, over: Partial<OpenedTable> = {}): OpenedTable => ({
  service: 'shop',
  table: name,
  can: 'r',
  address: '',
  rows: null,
  rows_why: null,
  ...over,
});
const key = (
  tables: OpenedTable[],
  over: Partial<OpenedKey> = {}
): OpenedKey => ({
  name: 'App',
  api_key: '',
  active: true,
  can: [
    {
      service: 'shop',
      label: 'Shop',
      type: 'sqlite',
      components: [],
      verbs: ['GET'],
    },
  ],
  made_by: null,
  expires_at: '',
  tables,
  ...over,
});

describe('What the receiver of a key reads first', () => {
  it('names the tables, and says that nothing changes only where that is so', () => {
    expect(headline(key([table('orders'), table('items')]))).toEqual({
      key: 'headline.readsOnly',
      params: { tables: 'orders and items' },
    });
    // More tables that are not named here may be open for more.
    expect(headline(key([table('orders')], { more_tables: 4 }))).toEqual({
      key: 'headline.reads',
      params: { tables: 'orders and 4 more' },
    });
    expect(headline(key([table('a', { can: 'ru' })]))?.key).toBe(
      'headline.sameChange'
    );
    expect(headline(key([table('a'), table('b', { can: 'c' })]))).toEqual({
      key: 'headline.bothAdd',
      params: { tables: 'a', changed: 'b' },
    });
    expect(headline(key([table('a', { can: 'c' })]))?.key).toBe(
      'headline.adds'
    );
  });

  it('works for an API without tables, and without any', () => {
    const tools = table('', { service: 'agent', table: null, can: 'rcud' });
    const both = key([table('orders'), tools], {
      can: [...key([]).can, { ...key([]).can[0], service: 'agent' }],
    });
    expect(headline(both)).toEqual({
      key: 'headline.reads',
      params: { tables: 'orders' },
    });
    expect(samplesOf(both).map(one => one.table)).toEqual(['orders']);
    expect(headline(key([tools]))).toBeNull();
    expect(headline(key([], { tables: undefined }))).toBeNull();
  });

  it('turns rows: a bar for what is covered, a part as it came', () => {
    const [one] = samplesOf(
      key([
        table('people', {
          rows: [
            { id: 1, ssn: '••••', born: '1960-••-••', note: null },
            { id: 2, ssn: '••••', born: '1961-••-••', note: 'x' },
          ],
          covered: ['ssn', 'born'],
          waiting: ['note'],
        }),
      ])
    );
    expect(one.fields.map(({ name }) => name)).toEqual([
      'id',
      'ssn',
      'born',
      'note',
    ]);
    expect(one.fields[1].cells.every(({ as }) => as === 'covered')).toBe(true);
    expect(one.fields[2].cells[0]).toMatchObject({
      as: 'part',
      text: '1960-••-••',
    });
    expect(one.fields[3].cells[0]).toMatchObject({ as: 'empty' });
    expect(one.notes).toEqual([
      { key: 'black', params: { as: 'ssn "••••"' } },
      // Covered while nobody has decided: never as if it were stored.
      { key: 'inPart', params: { names: 'born and note' } },
    ]);
    expect(one.waiting).toBe('note');
  });

  it('shows another number as covered, and what was left out as nothing', () => {
    const [one] = samplesOf(
      key([
        table('people', {
          rows: [{ member_id: -48213, note: '***', born: null, city: null }],
          covered: ['member_id', 'note', 'born'],
          nothing: ['note', 'born'],
        }),
      ])
    );
    expect(one.fields.map(({ cells: [cell] }) => cell.as)).toEqual([
      'covered',
      'nothing',
      'nothing',
      'empty',
    ]);
  });

  it('says why there are no rows', () => {
    const why = (over: Partial<OpenedTable>) =>
      samplesOf(key([table('t', over)]))[0].notes[0]?.key;
    expect(why({ rows_why: 'charged', columns: ['ID'] })).toBe('why.charged');
    expect(why({ rows_why: 'something new' })).toBe('why.failed');
    expect(why({ rows: [] })).toBe('why.none');
    expect(why({})).toBeUndefined();
  });

  it('calls it tried only where rows were read', () => {
    expect(wasTried(key([table('t', { rows: [] })]))).toBe(true);
    expect(wasTried(key([table('t')]))).toBe(false);
    expect(fileName('Claims / North')).toBe('claims-north.json');
    expect(fileName('數')).toBe('api.json');
  });
});
