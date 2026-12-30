import { normalizeError } from 'src/app/shared/utilities/app-error';
import { HttpErrorResponse } from '@angular/common/http';
import { connectionProblem, saidBy, trusting } from './connection-problem';

const failed = (message: string) =>
  normalizeError(
    new HttpErrorResponse({ status: 500, error: { error: { message } } })
  );
const CONFIG = {
  host: 'db.example.com',
  port: 5432,
  database: 'claims',
  username: 'sample',
  password: 's3cret',
  sslmode: 'verify-full',
};

describe('connectionProblem', () => {
  it.each([
    [
      'SQLSTATE[08006] [7] could not translate host name &quot;nohost&quot; to address: Name or service not known',
      'host',
      ['host'],
    ],
    [
      'SQLSTATE[HY000] [2002] php_network_getaddresses: getaddrinfo for nohost failed: Name or service not known',
      'host',
      ['host'],
    ],
    [
      'SQLSTATE[08006] [7] connection to server at &quot;db&quot; (192.0.2.4), port 5999 failed: Connection refused',
      'refused',
      ['port', 'host'],
    ],
    [
      'SQLSTATE[08006] [7] FATAL:  password authentication failed for user &quot;sample&quot;',
      'login',
      ['username', 'password'],
    ],
    [
      "SQLSTATE[HY000] [1045] Access denied for user 'sample'@'192.0.2.2' (using password: YES)",
      'login',
      ['username', 'password'],
    ],
    [
      'SQLSTATE[08006] [7] FATAL:  database &quot;nope&quot; does not exist',
      'database',
      ['database'],
    ],
    [
      "SQLSTATE[HY000] [1049] Unknown database 'nope'",
      'database',
      ['database'],
    ],
    ['SQLSTATE[HY000] [2002] Connection timed out', 'silent', ['host', 'port']],
    [
      'SQLSTATE[08006] [7] timeout expired: connection timed out',
      'silent',
      ['host', 'port'],
    ],
    [
      'FATAL: no pg_hba.conf entry for host &quot;192.0.2.2&quot;, user &quot;sample&quot;',
      'address',
      ['username'],
    ],
    ['could not find driver', 'driver', []],
    [
      "Required extension or module 'oci8' is not installed or loaded.",
      'driver',
      [],
    ],
    [
      'SQLSTATE[08006] [7] connection to server at &quot;db&quot;, port 5432 failed: root certificate file &quot;/root/.postgresql/root.crt&quot; does not exist',
      'certificate',
      ['sslmode'],
    ],
    [
      'SQLSTATE[HY000] [2002] Cannot connect to MySQL using SSL',
      'certificate',
      ['sslmode'],
    ],
    [
      'connection to server failed: server does not support SSL, but SSL was required',
      'plain',
      ['sslmode'],
    ],
  ])('reads "%s"', (message, id, fields) => {
    expect(connectionProblem(failed(message), CONFIG)).toEqual({ id, fields });
  });

  it('knows that localhost is the server itself', () => {
    expect(
      connectionProblem(failed('[2002] Connection refused'), {
        ...CONFIG,
        host: 'localhost',
      })
    ).toEqual({ id: 'local', fields: ['host'] });
  });

  it('says nothing about a message it does not know', () => {
    expect(connectionProblem(failed('Something else'), CONFIG)).toBeNull();
  });

  it('changes only what the type needs to take a certificate as it is', () => {
    expect(trusting('pgsql', CONFIG)).toEqual({ sslmode: 'require' });
    expect(trusting('mysql', { options: { 2: 10 } })).toEqual({
      options: { 2: 10, 1013: false },
    });
    expect(trusting('oracle', CONFIG)).toBeNull();
  });

  it('quotes the first line of the server, without the password', () => {
    expect(
      saidBy(failed('Odd &quot;s3cret&quot; answer\n#0 trace'), 's3cret')
    ).toBe('Odd "••••••••" answer');
  });
});
