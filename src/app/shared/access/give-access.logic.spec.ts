import {
  AccessChoice,
  curlFor,
  exampleCall,
  freeName,
  grantRows,
} from './give-access.logic';
import { looksPersonal, personalByScan } from './personal-data';

const choice = (change: Partial<AccessChoice> = {}): AccessChoice => ({
  serviceId: 7,
  hasTables: true,
  level: 'read',
  tables: ['claims', 'Appeal Letters'],
  everyTable: false,
  parts: { schema: 'none', proc: 'none', func: 'none' },
  agent: false,
  ...change,
});
const rows = (change?: Partial<AccessChoice>) =>
  grantRows(choice(change)).map(r => [r.service_id, r.component, r.verb_mask]);

describe('grantRows', () => {
  it('opens each table and the list that names them', () => {
    expect(rows()).toEqual([
      [7, '_table/', 1],
      [7, '_table/claims/*', 1],
      [7, '_table/Appeal Letters/*', 1],
    ]);
  });

  it('leaves the list readable only when the tables may change', () => {
    expect(rows({ level: 'change', tables: ['claims'] })).toEqual([
      [7, '_table/', 1],
      [7, '_table/claims/*', 15],
    ]);
    expect(rows({ level: 'delete', tables: ['claims'] })[1][2]).toBe(31);
  });

  it('lets some tables change and others only be read', () => {
    const mixed = { level: 'change' as const, readOnly: ['Appeal Letters'] };
    expect(rows(mixed)).toEqual([
      [7, '_table/', 1],
      [7, '_table/claims/*', 15],
      [7, '_table/Appeal Letters/*', 1],
    ]);
    // A table that comes later is only read.
    expect(rows({ ...mixed, everyTable: true })).toEqual([
      [7, '_table/*', 1],
      [7, '_table/claims/*', 15],
    ]);
  });

  it('covers later tables with one row', () => {
    expect(rows({ everyTable: true })).toEqual([[7, '_table/*', 1]]);
  });

  it('adds the other parts at their own level', () => {
    const parts = { schema: 'read', proc: 'delete', func: 'none' } as const;
    expect(rows({ tables: [], parts })).toEqual([
      [7, '_schema/*', 1],
      [7, '_proc/*', 31],
    ]);
  });

  it('is one row when everything has the same level', () => {
    const parts = { schema: 'read', proc: 'read', func: 'read' } as const;
    expect(rows({ everyTable: true, parts })).toEqual([[7, '*', 1]]);
  });

  it('gives an API without tables as a whole', () => {
    expect(rows({ hasTables: false, level: 'change' })).toEqual([[7, '*', 15]]);
  });

  it('lets an agent see the columns, and in through its server', () => {
    expect(rows({ agent: true, tables: ['claims'], mcpServerId: 15 })).toEqual([
      [7, '_table/', 1],
      [7, '_table/claims/*', 1],
      [7, '_schema/claims/*', 1],
      [7, '_spec', 1],
      [15, '*', 1],
    ]);
  });

  it('is empty when nothing is chosen', () => {
    expect(rows({ tables: [] })).toEqual([]);
  });
});

describe('freeName', () => {
  const taken = new Set(['portal', 'portal 2', 'q3 2026']);
  it.each([
    ['Dashboard', 'Dashboard'],
    [' Portal ', 'Portal 3'],
    ['PORTAL 2', 'PORTAL 3'],
    ['Q3 2026', 'Q3 2027'],
  ])('%s becomes %s', (name, free) => {
    expect(freeName(name, taken)).toBe(free);
  });
});

describe('exampleCall', () => {
  it.each<[string | null, Partial<AccessChoice>, string | undefined]>([
    ['c/_table/Appeal%20Letters?limit=5', {}, 'Appeal Letters'],
    ['c/_table', { tables: [], everyTable: true }, undefined],
    ['c', { hasTables: false }, undefined],
    [
      'c/_proc',
      { tables: [], parts: { schema: 'none', proc: 'read', func: 'none' } },
      undefined,
    ],
    [null, { tables: [] }, undefined],
  ])('%s', (call, change, table) => {
    expect(exampleCall(choice(change), 'c', table)).toBe(call);
  });

  it('keeps a shell from reading a name as a variable', () => {
    expect(curlFor('http://h/a$b', 'K', 'key')).toBe(
      'curl "http://h/a%24b" \\\n  -H "K: key"'
    );
  });
});

describe('personal data', () => {
  it.each([
    'ssn',
    'member_ssn',
    'fullName',
    'Full Name',
    'email',
    'E-Mail',
    'date_of_birth',
    'home_address',
    'phone',
    'phoneNumber',
    'passport_no',
    'salary',
  ])('%s looks personal', name => {
    expect(looksPersonal(name)).toBe(true);
  });

  it.each([
    'claim_id',
    'name',
    'status',
    'table_name',
    'session',
    'ip_address',
    'mission',
    'emailed_count',
  ])('%s does not', name => {
    expect(looksPersonal(name)).toBe(false);
  });

  it('tells a clear table from one that was not scanned', () => {
    const scan = personalByScan([
      { table: 'a', column: 'x', verdict: 'clear' },
      { table: 'b', column: 'y', verdict: 'masked' },
      { table: 'b', column: 'z', verdict: 'review' },
    ]);
    expect(scan.get('a')).toEqual([]);
    expect(scan.get('b')).toEqual(['y', 'z']);
    expect(scan.has('c')).toBe(false);
  });
});
