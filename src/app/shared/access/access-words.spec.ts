import * as fs from 'fs';
import * as path from 'path';
import { AccessRow } from './access-rule';
import {
  describeAccess,
  describeService,
  namesTables,
  unseenText,
} from './access-words';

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
    ['Reads, writes and deletes everything', [row('*', 31)]],
    ['Reads, writes and deletes everything', [row('*', 31, null)]],
    ['Reads every table', [row('*')]],
    ['Reads every table', [row('_table/*')]],
    ['Reads a', [row('_table/a/*')]],
    ['Reads a and b', [row('_table/a/*'), row('_table/b')]],
    [
      'Reads 3 of 4 tables',
      [row('_table/a/*'), row('_table/b/*'), row('_table/c/*')],
    ],
    ['Reads and writes a', [row('_table/a/*', 15)]],
    ['Reads and writes every table', [row('*', 15)]],
    ['Reads, writes and deletes in every table', [row('_table/*', 31)]],
    ['Reads, writes and deletes in a', [row('_table/a/*', 31)]],
    ['Writes and deletes in a, cannot read it', [row('_table/a/*', 30)]],
    [
      'Reads 4, writes to 2, deletes in 1 of 4 tables',
      [row('_table/*'), row('_table/a/*', 14), row('_table/b/*', 30)],
    ],
    ['Reads every table, writes to a', [row('_table/*'), row('_table/a/*', 2)]],
    ['Writes to a, cannot read it', [row('_table/a/*', 2)]],
    ['Reaches no tables, only other parts', [row('_proc/*', 2)]],
    ['Reaches no tables, only other parts', [row('_table/')]],
  ])('%s', (expected, rows) => {
    expect(words(rows, tables)).toBe(expected);
  });

  it.each<[string, AccessRow[]]>([
    ['Reads, writes and deletes everything', [row('*', 31)]],
    ['Reads everything', [row('*')]],
    ['Reads and writes everything', [row('*', 15)]],
    ['Reaches some parts', [row('reports/*')]],
  ])('%s, without tables', (expected, rows) => {
    expect(words(rows)).toBe(expected);
  });

  it('says that a role uses the tools of an MCP server', () => {
    const rows = [
      { service: 'crm_mcp', component: '*', verbMask: 31, requestorMask: 3 },
    ];
    expect(describeService('mcp', rows, 'crm_mcp').key).toBe(
      'access.words.tools'
    );
    expect(describeService('mcp', rows, 'other').key).toBe('access.words.none');
    expect(describeService('mysql', rows, 'crm_mcp').key).toBe(
      'access.words.everything'
    );
  });

  it('names the only table', () => {
    expect(words([row('_table/a/*')], ['a'])).toBe('Reads a');
  });
});

describe('unseenText', () => {
  const said = (...services: Array<string | null>) => {
    const line = unseenText(services.map(service => ({ service })));
    return line && [line.key, line.params?.['n']];
  };

  it('counts the APIs that are not in the list, each of them once', () => {
    expect(said()).toBeNull();
    expect(said('claims', null)).toBeNull();
    expect(said('claims', '#7', '#7')).toEqual(['scopeMap.unseenOne', 1]);
    expect(said('#7', '#8', null)).toEqual(['scopeMap.unseen', 2]);
  });

  it('has its own words for whoever builds with the key', () => {
    expect(unseenText([{ service: '#7' }], 'notNamed')?.key).toBe(
      'scopeMap.notNamedOne'
    );
    for (const key of ['unseen', 'unseenOne', 'notNamed', 'notNamedOne']) {
      expect(EN.scopeMap[key]).toBeTruthy();
    }
  });
});

describe('namesTables', () => {
  it('is what says nothing of how many tables there are', () => {
    const says = (...rows: AccessRow[]) =>
      namesTables(describeAccess(rows, 's', ['a', 'b', 'c', 'd']));
    expect(says(row('_table/a/*'))).toBe(true);
    expect(says(row('_table/a/*'), row('_table/b/*'))).toBe(true);
    expect(says(row('_table/a/*'), row('_table/b/*'), row('_table/c/*'))).toBe(
      false
    );
    expect(says(row('_table/*'))).toBe(false);
  });
});
