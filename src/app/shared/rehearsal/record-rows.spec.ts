import type { RecordColumn } from '../access/one-record';
import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import { jsonTypeOf } from './json-type';
import {
  alsoMaskedIn,
  columnsNow,
  fullestOf,
  plannedBy,
  rowOf,
  sameColumns,
} from './record-rows';
import { aColumn } from './rehearsal.fixture';

const known: RecordColumn = {
  name: 'seen_on',
  id: 'crm.visits.seen_on',
  format: 'redact',
  example: '••••••••',
  jsonType: 'date',
  formats: [
    { format: 'year', label: '', example: '2024-••-••', json: '2024-••-••' },
    { format: 'year_month', label: '', example: '2024-03', json: '2024-03' },
    { format: 'year_iso', label: '', example: '2024', json: '2024' },
    { format: 'redact', label: '', example: '••••••••', json: '••••••••' },
    { format: 'null', label: '', example: null, json: null },
  ],
};
const sample = { row: { seen_on: '2025-01-04', id: 1 }, masked: [] };

describe('rowOf', () => {
  it('says that the form was chosen for the column, by whom and when', () => {
    const says = (chosen: RecordColumn['chosen'], format = known.format) =>
      rowOf(aColumn('seen_on'), { ...known, chosen, format }, sample).notes;
    expect(says({ by: 'Dora', at: '2026-12-27T10:00:00Z' })).toEqual([
      { key: 'chosenOnBy', params: { when: 'Dec 27', by: 'Dora' } },
    ]);
    expect(says({ by: null, at: null })[0].key).toBe('chosen');
    // The one that is shown is another one.
    expect(says({ by: 'Dora', at: null }, 'year')).toEqual([]);
    expect(says(undefined)).toEqual([]);
  });

  it('shows the exact JSON, now and then, and offers a form with the month', () => {
    const row = rowOf(aColumn('seen_on'), known, sample);
    expect(row.now).toEqual({ json: '"2025-01-04"', covered: false });
    expect(row.then).toEqual({ json: '"••••••••"' });
    expect(row.says).toEqual({ key: 'gets.textFor.date' });
    expect(row.use).toEqual({ format: 'year_month', json: '"2025-01"' });
    expect(row.choices.map(({ json }) => json)).toEqual([
      '"2025-••-••"',
      '"2025-01"',
      '"2025"',
      '"••••••••"',
      'null',
    ]);
  });

  it('offers nothing where the form can be read, or the server has none', () => {
    const month = aColumn('seen_on', {
      then: {
        values: 'masked',
        format: 'year_month',
        jsonType: 'year_month',
        json: '2024-03',
      },
    });
    expect(rowOf(month, known, sample)).toMatchObject({
      use: null,
      then: { json: '"2025-01"' },
      says: { key: 'gets.year_month' },
    });
    expect(
      rowOf(aColumn('seen_on'), { ...known, formats: undefined }, sample).use
    ).toBeNull();
  });

  it('covers names, and does not call dots for them a problem', () => {
    const text = { ...aColumn('x').now, jsonType: 'text' as const };
    const row = rowOf(
      aColumn('ssn', { class: 'national_id', now: text }),
      undefined,
      { row: { ssn: '911-00-1234' }, masked: [] }
    );
    expect(row.now.covered).toBe(true);
    expect(row).toMatchObject({ use: null, says: { key: 'gets.redact' } });
  });

  it('shows the people of the sample, and one date in all its forms', () => {
    const born = aColumn('seen_on', { class: 'dob' });
    const row = rowOf(born, known, sample);
    const made = rowOf(born, known, { ...sample, madeUp: true });
    expect(row.now.covered).toBe(true);
    expect(made.now.covered).toBe(false);
    expect(row.choices).toEqual(made.choices);
    expect(made.now.json).toContain(
      made.choices
        .find(({ format }) => format === 'year_month')
        ?.json.slice(1, -1)
    );
  });

  it('does not put a value beside the stand-in of another one', () => {
    const number = aColumn('member_id', {
      now: { ...aColumn('x').now, jsonType: 'number' },
      then: {
        values: 'masked',
        format: 'number',
        jsonType: 'number',
        json: -5,
      },
    });
    expect(
      rowOf(number, undefined, { row: { member_id: 4 }, masked: [] }).now
    ).toEqual({ word: 'type.number' });
  });

  it('says what kind of value it is where nobody could read one', () => {
    expect(rowOf(aColumn('seen_on'), known, null).now).toEqual({
      word: 'type.date',
    });
    expect(
      rowOf(aColumn('seen_on'), known, { ...sample, masked: ['seen_on'] }).now
    ).toEqual({ word: 'type.date' });
  });

  it('never draws a masked value that does not look masked', () => {
    const column = aColumn('name', {
      then: {
        values: 'masked',
        format: 'token',
        jsonType: 'text',
        json: 'Ada Lovelace',
      },
    });
    expect(rowOf(column, undefined, null).then.json).toBe('"••••••••"');
  });

  it('keeps a number a number', () => {
    const number = aColumn('member_id', {
      now: { ...aColumn('x').now, jsonType: 'number' },
      then: {
        values: 'masked',
        format: 'number',
        jsonType: 'number',
        json: -593008244,
      },
      sameIn: ['crm.members.id'],
    });
    const row = rowOf(number, undefined, null);
    expect(row.then.json).toBe('-593008244');
    expect(row.says).toEqual({ key: 'gets.number' });
    expect(row.same).toBe('members.id');
  });
});

describe('sameColumns', () => {
  it('names another API with its column', () => {
    expect(sameColumns(aColumn('a', { sameIn: ['erp.people.id'] }))).toBe(
      'erp.people.id'
    );
  });
});

describe('plannedBy', () => {
  const web = valuesCaller('key', 4, {
    name: 'Web',
    reads: [reads('crm', 'visits', { seen_on: 'real', note: 'masked' })],
  });
  const values = realValues([web]);
  const scan = new Map([['crm.visits.seen_on', known]]);

  it('says of the calls nothing, and of the values what the scan knows', () => {
    const { callers } = plannedBy(
      values,
      { changes: [{ kind: 'key', id: '4', values: 'masked' }] },
      [],
      scan
    );
    expect(callers).toHaveLength(1);
    expect(callers[0].verdict).toBe('not_known');
    expect(callers[0].columns).toMatchObject([
      { column: 'seen_on', then: { values: 'masked', format: 'redact' } },
    ]);
  });

  it('shows what is held back as it arrives, and as unchanged when masked', () => {
    const table = reads('crm', 'users', { note: 'held', name: 'real' });
    table.columns[0].format = 'held';
    table.columns[0].example = '***';
    const values = realValues([valuesCaller('key', 1, { reads: [table] })]);
    const [note] = columnsNow(values, 'key|1', new Map());
    expect(rowOf(note, undefined, null)).toMatchObject({
      now: { json: '"***"' },
      changes: false,
    });
    expect(rowOf(note, undefined, null)).toMatchObject({
      says: { key: 'gets.empty' },
      notes: [{ key: 'word.undecided' }],
    });
    const changes = [
      { kind: 'key' as const, id: '1', values: 'masked' as const },
    ];
    const [caller] = plannedBy(values, { changes }, [], new Map()).callers;
    expect(caller.columns.map(({ column }) => column)).toEqual(['name']);
  });

  it('says covered of an id with another number, and nothing of the rest', () => {
    const table = reads('crm', 'users', {
      id: 'held',
      member_id: 'masked',
      seen_on: 'held',
      city: 'masked',
    });
    const forms = [
      ['held', '-2014'],
      ['nothing', '-2014'],
      ['held', null],
      ['nothing', '***'],
    ] as const;
    table.columns.forEach((column, i) =>
      Object.assign(column, { format: forms[i][0], example: forms[i][1] })
    );
    const values = realValues([valuesCaller('key', 1, { reads: [table] })]);
    const rows = columnsNow(values, 'key|1', new Map()).map(column =>
      rowOf(column, undefined, null)
    );
    expect(rows.map(({ now, says }) => [now.json, says?.key])).toEqual([
      ['-2014', 'gets.number'],
      ['-2014', 'gets.number'],
      ['null', 'gets.empty'],
      ['"***"', 'gets.empty'],
    ]);
    expect(rows.map(({ notes }) => notes.length)).toEqual([1, 0, 1, 0]);
  });

  it('leaves out who gets the same as now', () => {
    expect(
      plannedBy(
        values,
        { changes: [{ kind: 'key', id: '4', values: 'real', columns: [] }] },
        [],
        new Map()
      ).callers[0].columns.map(({ column }) => column)
    ).toEqual(['note']);
    expect(plannedBy(values, {}, [], scan).callers).toEqual([]);
  });

  it('gives another form to everybody who has it masked', () => {
    const masked = valuesCaller('key', 5, {
      reads: [reads('crm', 'visits', { seen_on: 'masked' })],
    });
    const change = {
      service: 'crm',
      table: 'visits',
      column: 'seen_on',
      id: 'crm.visits.seen_on',
      format: 'year_month' as const,
      was: null,
    };
    const { callers } = plannedBy(
      realValues([web, masked]),
      {},
      [change],
      scan
    );
    expect(callers.map(({ id }) => id)).toEqual(['5']);
    expect(callers[0].columns[0].then.json).toBe('2024-03');
  });
});

describe('alsoMaskedIn', () => {
  it('names the others, not the one it is about', () => {
    const read = { reads: [reads('crm', 'visits', { seen_on: 'masked' })] };
    const own = valuesCaller('key', 4, { name: 'Web', ...read });
    const values = realValues([
      own,
      valuesCaller('key', 5, { name: 'Shop', ...read }),
      valuesCaller('key', 6, { name: 'Off', active: false, ...read }),
    ]);
    expect(alsoMaskedIn(values, own).get('crm.visits.seen_on')).toBe('Shop');
  });
});

it('takes the record that shows the most', () => {
  expect(
    fullestOf([{ a: null, b: 1 }, { a: 2, b: 1 }, { a: 3 }], ['a', 'b'])
  ).toEqual({ a: 2, b: 1 });
  expect(fullestOf([], ['a'])).toBeNull();
});

it('tells the kind of a value by the type of its column', () => {
  expect(
    ['bigint', 'date', 'timestamp', 'boolean', 'varchar(20)', null].map(
      jsonTypeOf
    )
  ).toEqual(['number', 'date', 'datetime', 'boolean', 'text', null]);
});
