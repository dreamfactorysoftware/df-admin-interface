import { mostSensitiveFirst } from './most-sensitive';
import { curlWrite } from './sample-code';
import { sampleRecord } from './sample-record';

describe('The example that adds a record', () => {
  it('has every column that needs a value, and not the one the database fills', () => {
    const more = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(name => ({
      name,
      type: 'string',
      allowNull: true,
    }));
    const record = sampleRecord([
      { name: 'id', type: 'id', allowNull: false, autoIncrement: true },
      ...more,
      { name: 'paid', type: 'boolean', allowNull: false },
      { name: 'due', type: 'date', allowNull: false },
    ]);
    expect(Object.keys(record)).toEqual(['a', 'b', 'c', 'd', 'paid', 'due']);
    expect(record['due']).toBe('2025-01-01');
  });

  it('can be pasted into a terminal', () => {
    const command = curlWrite('https://api.test/x', 'k', `{"o'clock":1}`);
    expect(command).toContain('curl -X POST "https://api.test/x"');
    expect(command).toContain(`-d '{"o'\\''clock":1}'`);
  });
});

describe('mostSensitiveFirst', () => {
  const table = (name: string, personal: string[], classes: string[] = []) => ({
    name,
    personal,
    scan: classes.map(as => ({ class: as, verdict: 'masked' })),
  });
  const order = (...tables: Array<ReturnType<typeof table>>) =>
    mostSensitiveFirst(tables).map(({ name }) => name);

  it('takes the kind of data before the number of columns', () => {
    expect(
      order(
        table('plans', []),
        table('archive', ['a', 'b', 'c'], ['person_name', 'email', 'phone']),
        table('vault', ['ssn'], ['national_id'])
      )
    ).toEqual(['vault', 'archive', 'plans']);
  });

  it('goes by the name where nothing was scanned', () => {
    expect(
      order(table('people', ['name', 'email']), table('ssn_vault', ['number']))
    ).toEqual(['ssn_vault', 'people']);
  });
});
