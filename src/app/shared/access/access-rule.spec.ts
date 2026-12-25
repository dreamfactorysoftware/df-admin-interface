import {
  AccessRow,
  Verb,
  canCall,
  reachableTables,
  reaches,
} from './access-rule';

const row = (
  component: string | null,
  verbMask = 1,
  service: string | null = 'claims',
  requestorMask = 1
): AccessRow => ({ service, component, verbMask, requestorMask });

describe('canCall', () => {
  const cases: Array<[string, AccessRow[], Verb, string, boolean]> = [
    ['no rows', [], 'GET', '_table/claims', false],
    [
      'a table with a star: its list',
      [row('_table/claims/*')],
      'GET',
      '_table/claims',
      true,
    ],
    [
      'a table with a star: a record',
      [row('_table/claims/*')],
      'GET',
      '_table/claims/7',
      true,
    ],
    [
      'a table with a star: another verb',
      [row('_table/claims/*')],
      'POST',
      '_table/claims',
      false,
    ],
    [
      'a table with a star: a longer name',
      [row('_table/claims/*')],
      'GET',
      '_table/claims_archive',
      false,
    ],
    [
      'a table with a star: the list of tables',
      [row('_table/claims/*')],
      'GET',
      '_table',
      false,
    ],
    [
      'a table without a star: its list',
      [row('_table/claims')],
      'GET',
      '_table/claims',
      true,
    ],
    [
      'a table without a star: a record',
      [row('_table/claims')],
      'GET',
      '_table/claims/7',
      false,
    ],
    [
      'a slash at the end counts for nothing',
      [row('_table/claims/')],
      'GET',
      '_table/claims',
      true,
    ],
    ['the list of tables', [row('_table/')], 'GET', '_table', true],
    [
      'the list of tables is not their rows',
      [row('_table/')],
      'GET',
      '_table/claims',
      false,
    ],
    [
      'case does not matter',
      [row('_Table/Claims/*', 1, 'CLAIMS')],
      'GET',
      '/_table/claims',
      true,
    ],
    [
      'an id in brackets',
      [row('_table/claims')],
      'GET',
      '_table/claims(7)',
      true,
    ],
    [
      'a narrower star does not narrow',
      [row('*', 31), row('_table/claims/*')],
      'POST',
      '_table/claims',
      true,
    ],
    [
      'an exact row narrows its own path',
      [row('_table/*', 31), row('_table/claims', 0)],
      'GET',
      '_table/claims',
      false,
    ],
    [
      'an exact row is about the list only',
      [row('_table/*', 31), row('_table/claims', 0)],
      'GET',
      '_table/claims/7',
      true,
    ],
    [
      'rows of one level add up',
      [row('*', 1), row('_table/*', 2)],
      'POST',
      '_table/claims',
      true,
    ],
    ['every service', [row('*', 1, null)], 'GET', '_table/claims', true],
    [
      'a row for the service wins over every service',
      [row('*', 31, null), row('*', 0)],
      'GET',
      '_table/claims',
      false,
    ],
    [
      'a row for another path does not',
      [row('*', 31, null), row('_proc/*', 0)],
      'GET',
      '_table/claims',
      true,
    ],
    [
      'another service',
      [row('*', 31, 'lending')],
      'GET',
      '_table/claims',
      false,
    ],
    ['a star opens the root', [row('*')], 'GET', '', true],
    ['an empty path is only the root', [row('')], 'GET', '', true],
    [
      'an empty path is not the tables',
      [row('')],
      'GET',
      '_table/claims',
      false,
    ],
    ['tables do not open the root', [row('_table/*')], 'GET', '', false],
    [
      'reading anything opens the list of schemas',
      [row('_table/claims/*')],
      'GET',
      '_schema',
      true,
    ],
    [
      'but not one schema',
      [row('_table/claims/*')],
      'GET',
      '_schema/claims',
      false,
    ],
    [
      'writing does not open the list of schemas',
      [row('_table/claims/*', 2)],
      'GET',
      '_schema',
      false,
    ],
    [
      'reading every service does not either',
      [row('', 1, null)],
      'GET',
      '_schema',
      false,
    ],
    [
      'a row for scripts only',
      [row('*', 31, 'claims', 2)],
      'GET',
      '_table/claims',
      false,
    ],
  ];
  it.each(cases)('%s', (_, rows, verb, path, allowed) => {
    expect(canCall(rows, 'claims', verb, path)).toBe(allowed);
  });

  it('answers for scripts and agents too', () => {
    const rows = [row('*', 1, 'claims', 2)];
    expect(canCall(rows, 'claims', 'GET', '', 2)).toBe(true);
    expect(canCall(rows, 'claims', 'GET', '', 4)).toBe(false);
  });
});

describe('reachableTables', () => {
  const tables = ['claims', 'members', 'ssn_vault'];

  it('lists the tables a role reads', () => {
    expect(
      reachableTables(
        [row('_table/claims/*'), row('_table/members')],
        'claims',
        tables
      )
    ).toEqual(['claims', 'members']);
  });

  it('counts a table that is reached by its records only', () => {
    expect(
      reachableTables(
        [row('_table/*'), row('_table/ssn_vault', 0)],
        'claims',
        tables
      )
    ).toEqual(tables);
  });

  it('answers for another verb', () => {
    expect(
      reachableTables([row('_table/claims/*', 15)], 'claims', tables, 'DELETE')
    ).toEqual([]);
  });
});

describe('reaches', () => {
  it.each<[string, AccessRow[], boolean]>([
    ['nothing', [], false],
    ['a part of it', [row('_proc/*', 2)], true],
    ['a row without verbs', [row('*', 0)], false],
    ['another service', [row('*', 31, 'lending')], false],
    ['every service', [row('*', 1, null)], true],
    ['every service but this one', [row('*', 31, null), row('*', 0)], false],
    ['only from scripts', [row('*', 31, 'claims', 2)], false],
  ])('%s', (_, rows, expected) => {
    expect(reaches(rows, 'claims')).toBe(expected);
  });
});
