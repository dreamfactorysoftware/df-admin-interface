import * as fs from 'fs';
import * as path from 'path';
import { AccessRow } from './access-rule';
import { describeAccess } from './access-words';

const EN = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../../../assets/i18n/en.json'),
    'utf8'
  )
);
const row = (
  component: string,
  verbMask = 1,
  service: string | null = 's'
): AccessRow => ({ service, component, verbMask, requestorMask: 3 });

function words(rows: AccessRow[], tables?: string[]): string {
  const { key, params } = describeAccess(rows, 's', tables);
  const text: string = EN.access.words[key.replace('access.words.', '')];
  return text.replace(/{{(\w+)}}/g, (_, name) => `${params?.[name]}`);
}

describe('describeAccess', () => {
  const tables = ['a', 'b', 'c', 'd'];

  it.each<[string, AccessRow[]]>([
    ['No access', []],
    ['Everything', [row('*', 31)]],
    ['Everything', [row('*', 31, null)]],
    ['Reads every table', [row('*')]],
    ['Reads every table', [row('_table/*')]],
    ['Reads a', [row('_table/a/*')]],
    ['Reads a and b', [row('_table/a/*'), row('_table/b')]],
    [
      'Reads 3 of 4 tables',
      [row('_table/a/*'), row('_table/b/*'), row('_table/c/*')],
    ],
    ['Reads and changes a', [row('_table/a/*', 15)]],
    ['Reads and changes every table', [row('*', 15)]],
    ['Reads 4, changes 1 of 4 tables', [row('_table/*'), row('_table/a/*', 2)]],
    ['Changes a, cannot read it', [row('_table/a/*', 2)]],
    ['Reaches no tables, only other parts', [row('_proc/*', 2)]],
    ['Reaches no tables, only other parts', [row('_table/')]],
  ])('%s', (expected, rows) => {
    expect(words(rows, tables)).toBe(expected);
  });

  it.each<[string, AccessRow[]]>([
    ['Everything', [row('*', 31)]],
    ['Reads everything', [row('*')]],
    ['Reads and changes everything', [row('*', 15)]],
    ['Reaches some parts', [row('reports/*')]],
  ])('%s, without tables', (expected, rows) => {
    expect(words(rows)).toBe(expected);
  });

  it('names the only table', () => {
    expect(words([row('_table/a/*')], ['a'])).toBe('Reads a');
  });
});
