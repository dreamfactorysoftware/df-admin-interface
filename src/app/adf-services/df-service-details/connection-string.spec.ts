import {
  engineOf,
  missingIn,
  parseConnection,
  readConnection,
} from './connection-string';

describe('parseConnection', () => {
  it.each([
    [
      'postgresql://sample:s3cret@db.example.com:5433/claims?sslmode=require',
      {
        engine: 'pgsql',
        values: {
          host: 'db.example.com',
          port: 5433,
          database: 'claims',
          username: 'sample',
          password: 's3cret',
          sslmode: 'require',
        },
      },
    ],
    [
      'mysql://sample:p%40ss%2F1@db.example.com/lending',
      {
        engine: 'mysql',
        values: {
          host: 'db.example.com',
          database: 'lending',
          username: 'sample',
          password: 'p@ss/1',
        },
      },
    ],
    [
      'postgresql+psycopg2://sample:a@b/c%@db.example.com/claims',
      {
        engine: 'pgsql',
        values: {
          host: 'db.example.com',
          database: 'claims',
          username: 'sample',
          password: 'a@b/c%',
        },
      },
    ],
    [
      'jdbc:postgresql://db.example.com:5432/claims?user=sample&password=a@b',
      {
        engine: 'pgsql',
        values: {
          host: 'db.example.com',
          port: 5432,
          database: 'claims',
          username: 'sample',
          password: 'a@b',
        },
      },
    ],
    [
      'jdbc:sqlserver://db.example.com:1433;databaseName=hr;user=sample;password=s3cret;encrypt=true',
      {
        engine: 'sqlsrv',
        values: {
          host: 'db.example.com',
          port: 1433,
          database: 'hr',
          username: 'sample',
          password: 's3cret',
          encrypt: true,
        },
      },
    ],
    [
      'Server=tcp:db.example.com,1433;Initial Catalog=hr;User ID=sample;Password=s3=cret;TrustServerCertificate=False',
      {
        engine: 'sqlsrv',
        values: {
          host: 'db.example.com',
          port: 1433,
          database: 'hr',
          username: 'sample',
          password: 's3=cret',
          trustServerCertificate: false,
        },
      },
    ],
    [
      "host=db.example.com port=5432 dbname=claims user=sample password='two words'",
      {
        values: {
          host: 'db.example.com',
          port: 5432,
          database: 'claims',
          username: 'sample',
          password: 'two words',
        },
      },
    ],
    [
      'DB_CONNECTION=pgsql\nDB_HOST=db.example.com\nDB_PORT=5432\nDB_DATABASE=claims\nDB_USERNAME=sample\nDB_PASSWORD="s3cret"',
      {
        values: {
          host: 'db.example.com',
          port: 5432,
          database: 'claims',
          username: 'sample',
          password: 's3cret',
        },
      },
    ],
    [
      'Host: db.example.com\nPort: 5432\nDatabase: claims\nUser: sample\nPassword: s3cret',
      {
        values: {
          host: 'db.example.com',
          port: 5432,
          database: 'claims',
          username: 'sample',
          password: 's3cret',
        },
      },
    ],
    [
      'jdbc:oracle:thin:@//db.example.com:1521/ORCLPDB1',
      {
        engine: 'oracle',
        values: {
          host: 'db.example.com',
          port: 1521,
          serviceName: 'ORCLPDB1',
        },
      },
    ],
    [
      'mongodb+srv://sample:s3cret@cluster0.example.net/shop?retryWrites=true',
      {
        engine: 'mongodb',
        values: {
          username: 'sample',
          password: 's3cret',
          database: 'shop',
          dsn: 'mongodb+srv://cluster0.example.net/shop?retryWrites=true',
        },
      },
    ],
  ])('reads %s', (text, expected) => {
    expect(parseConnection(text)).toEqual(expected);
  });

  it.each([
    '',
    'postgres',
    'db.example.com',
    'https://example.com/a',
    'port 5432',
    'see postgresql://db.example.com/claims for this',
  ])('leaves "%s" alone', text => {
    expect(parseConnection(text)).toBeNull();
  });
});

describe('settings as people write them', () => {
  const all = {
    host: 'claimsdb',
    port: 5432,
    database: 'claims',
    username: 'sample',
    password: 'x',
  };

  it.each([
    'host claimsdb, port 5432, database claims, user sample, password x',
    'password x, user sample, database claims, port 5432, host claimsdb',
    'host claimsdb\nport 5432\ndatabase claims\nuser sample\npassword x',
    'Hi Kim,\nhere is the access from the database team:\nhost claimsdb, port 5432, database claims, user sample, password x\nBest regards',
    'The server is claimsdb on port 5432, the database is claims. Your user is sample and the password is x.',
    'Hi,\nhost=claimsdb port=5432 dbname=claims\nuser=sample password=x\nThanks',
    'host claimsdb:5432; db claims; login sample; pwd x',
    'DB_HOST=claimsdb DB_PORT=5432 DB_NAME=claims DB_USER=sample DB_PASSWORD=x',
  ])('reads %s', text => {
    expect(readConnection(text)?.parts.values).toEqual(all);
    expect(parseConnection(text)?.values).toEqual(all);
  });

  it('finds an address in a mail, and what stands beside it', () => {
    expect(
      readConnection(
        'Hi Kim, use postgresql://sample@claimsdb:5432/claims, the password is x.'
      )?.parts
    ).toEqual({ engine: 'pgsql', values: all });
    expect(
      readConnection('Here it is:\njdbc:oracle:thin:@//db1:1521/SHOP\nBye')
        ?.parts
    ).toEqual({
      engine: 'oracle',
      values: { host: 'db1', port: 1521, serviceName: 'SHOP' },
    });
  });

  it('knows the kind of database by its name, else by its port', () => {
    const kind = (text: string) => engineOf(readConnection(text)!.parts);
    expect(kind('SQL Server db1, database hr, user a, password b')).toBe(
      'sqlsrv'
    );
    expect(kind('MySQL at host db1, user a, password b')).toBe('mysql');
    expect(kind('host db1, port 5432, user a')).toBe('pgsql');
    expect(kind('host db1, port 7777, user a')).toBeNull();
  });

  it('keeps what is there and names what is missing', () => {
    const { parts } = readConnection(
      'database claims, user sample, password x'
    )!;
    expect(parts.values).toEqual({
      database: 'claims',
      username: 'sample',
      password: 'x',
    });
    expect(missingIn(parts)).toEqual(['host']);
    expect(
      missingIn(readConnection('postgres://sample@claimsdb/claims')!.parts)
    ).toEqual(['password']);
    expect(
      missingIn(parseConnection('mongodb+srv://a:b@c.example.net/shop')!)
    ).toEqual([]);
  });

  it('gives back the words around it, without a value of it', () => {
    const { rest } = readConnection(
      'Kiosk reads orders; host claimsdb, user sample, password s3cret'
    )!;
    expect(rest).toContain('Kiosk reads orders');
    expect(rest).not.toMatch(/claimsdb|sample|s3cret/);
  });

  it.each([
    'dashboard user portal reads database claims',
    'the server answers on port 443 slowly',
    'reset the password of a user',
    'who can read the database claims',
    'Kiosk reads orders',
  ])('leaves a sentence alone: %s', text => {
    expect(readConnection(text, true)).toBeNull();
    expect(parseConnection(text)).toBeNull();
  });
});
