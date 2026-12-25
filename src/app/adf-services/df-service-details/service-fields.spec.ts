import { ConfigSchema } from 'src/app/shared/types/service';
import { isRequired, splitFields } from './service-fields';

const field = (name: string, required = false) =>
  ({ name, required }) as ConfigSchema;
const names = (fields: ConfigSchema[]) => fields.map(f => f.name);

describe('splitFields', () => {
  it('shows where a database is and who asks; the rest is Advanced', () => {
    const { basic, advanced } = splitFields(
      ['host', 'port', 'database', 'username', 'password', 'charset'].map(f =>
        field(f)
      ),
      'mysql',
      'Database'
    );
    expect(names(basic)).toEqual([
      'host',
      'port',
      'database',
      'username',
      'password',
    ]);
    expect(names(advanced)).toEqual(['charset']);
  });

  it('always shows a required field', () => {
    const { basic } = splitFields(
      [field('host'), field('charset', true)],
      'mysql',
      'Database'
    );
    expect(names(basic)).toEqual(['host', 'charset']);
  });

  it('shows every field of a type it does not know', () => {
    const { basic, advanced } = splitFields(
      [field('odd'), field('other')],
      'new_database',
      'Database'
    );
    expect(names(basic)).toEqual(['odd', 'other']);
    expect(advanced).toEqual([]);
  });
});

describe('isRequired', () => {
  it.each([
    ['pgsql', 'host', true],
    ['mysql', 'database', true],
    ['sqlite', 'database', true],
    ['pgsql', 'username', false],
    // A TNS name or a connection string does without them.
    ['oracle', 'host', false],
    ['mongodb', 'database', false],
    ['snowflake', 'database', false],
  ])('%s %s: %s', (type, name, expected) => {
    expect(isRequired(type, field(name))).toBe(expected);
  });

  it('keeps what the schema requires', () => {
    expect(isRequired('mongodb', field('username', true))).toBe(true);
  });
});
