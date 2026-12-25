import { parseConnection } from './connection-string';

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
