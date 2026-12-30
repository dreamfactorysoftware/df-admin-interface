import { column } from '../dm-testing';
import { columnsCsv } from './columns-csv';

describe('columnsCsv', () => {
  const lines = (...columns: Parameters<typeof columnsCsv>[0]) =>
    columnsCsv(columns, key => key).split('\r\n');

  it('has a line per column, and no example', () => {
    const [head, line] = lines(column());
    expect(head.split(',')).toHaveLength(10);
    expect(line).toContain('"crm","users","ssn","varchar(11)"');
    expect(line).toContain('"formats.last4"');
    expect(line).not.toContain('4821');
  });

  it('says who decided and why, and always writes names as text', () => {
    const [, line] = lines(
      column({
        verdict: 'clear',
        class: null,
        source: 'admin',
        decidedBy: '=Dora',
        reason: 'A "test" table',
      })
    );
    expect(line).toContain(`"'=Dora"`);
    expect(line).toContain('"A ""test"" table"');
    expect(line).not.toContain('formats.');
  });
});
