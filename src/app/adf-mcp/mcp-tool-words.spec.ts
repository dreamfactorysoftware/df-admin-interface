import { callText, rowLines } from './mcp-first-call';
import { aboutTokens, toolLines } from './mcp-tool-words';

describe('the tools in words', () => {
  it('puts the useful ones first and says what each is for', () => {
    const lines = toolLines(
      [
        { name: 'my_report', description: 'Sums a month. Ask with care.' },
        { name: 'crm_delete_records' },
        { name: 'crm_get_table_data' },
        { name: 'all_get_tables' },
        { name: 'get_data_model' },
      ],
      name => name === 'my_report'
    );
    expect(lines.map(({ name, words, does }) => [name, words, does])).toEqual([
      ['get_data_model', 'Which tables there are, how they join', false],
      ['crm_get_table_data', 'Rows of one table', false],
      ['crm_delete_records', 'Deletes rows', true],
      ['all_get_tables', 'Names of the tables in every database', false],
      ['my_report', 'Sums a month', true],
    ]);
  });

  it('gives round numbers for an estimate', () => {
    expect([4, 62, 337, 2210].map(aboutTokens)).toEqual([
      'about 10',
      'about 60',
      'about 350',
      'about 2,200',
    ]);
  });
});

describe('an answer, line by line', () => {
  it('names the call the way one would say it', () => {
    expect(
      callText('get_table_data', { table_name: 'borrower', limit: 1 })
    ).toBe('get_table_data(borrower, limit 1)');
  });

  it('shows one row, what matters most on top', () => {
    const text = '{"resource":[{"id":1,"name":"***"},{"id":2,"name":"***"}]}';
    const lines = rowLines(text, new Set(['name']));
    expect(lines?.map(({ column, value }) => [column, value])).toEqual([
      [undefined, undefined],
      ['name', '"***"'],
      ['id', '1'],
      [undefined, undefined],
    ]);
    expect(rowLines('{"resource":[]}', new Set())).toBeNull();
    expect(rowLines('no JSON', new Set())).toBeNull();
  });
});
