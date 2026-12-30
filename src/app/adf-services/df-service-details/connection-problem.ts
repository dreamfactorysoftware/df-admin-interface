import { AppError, decodeEntities } from 'src/app/shared/utilities/app-error';

export type ProblemId =
  | 'host'
  | 'local'
  | 'refused'
  | 'silent'
  | 'login'
  | 'address'
  | 'database'
  | 'permission'
  | 'encryption'
  /** Encryption is asked for, and the database has none. */
  | 'plain'
  /** The server lacks the extension. */
  | 'driver'
  /** The database encrypts, with a certificate nobody here vouches for. */
  | 'certificate';

export interface ConnectionProblem {
  id: ProblemId;
  /** Config fields to change, the likeliest first. */
  fields: string[];
}

const CERTIFICATE = ['sslmode', 'options', 'trustServerCertificate'];

const LOCAL = /^(localhost|127\.|::1|0\.0\.0\.0)/i;

/** What drivers write, and the fields it is about; first match wins. */
const CAUSES: ReadonlyArray<[RegExp, ProblemId, string[]]> = [
  [
    /could not find driver|required extension or module '[^']*' is not installed/i,
    'driver',
    [],
  ],
  // Before the encryption: these messages name it too.
  [
    /certificate verify failed|certificate chain|root certificate file|self[- ]signed certificate|cannot connect to mysql using ssl/i,
    'certificate',
    CERTIFICATE,
  ],
  [/server does not support SSL/i, 'plain', ['sslmode', 'options']],
  [
    /translate host|getaddrinfo|name or service not known|unknown (mysql server )?host|no such host|nodename nor servname|could not resolve/i,
    'host',
    ['host', 'hostname'],
  ],
  // Before the login: these messages name the user too.
  [/no pg_hba\.conf entry|is not allowed to connect/i, 'address', ['username']],
  [
    /ssl (connection )?is required|requires (ssl|encryption)|require_secure_transport|ssl off/i,
    'encryption',
    ['sslmode', 'encrypt', 'trustServerCertificate'],
  ],
  [
    /access denied for user .* to database|\[1044\]|42501|permission denied/i,
    'permission',
    ['username', 'database'],
  ],
  [
    /unknown database|\[1049\]|database "[^"]*" does not exist|3D000|cannot open database|ORA-125(05|14)/i,
    'database',
    ['database', 'serviceName'],
  ],
  [
    /access denied|\[1045\]|password authentication failed|28P01|login failed|authentication failed|ORA-01017|no password supplied/i,
    'login',
    ['username', 'password'],
  ],
  [/refused|ORA-12541/i, 'refused', ['port', 'host']],
  [
    /timed? ?out|no route to host|unreachable|ORA-12(170|535)/i,
    'silent',
    ['host', 'port'],
  ],
];

/** Reads a failed connection: what is wrong and where to change it. */
export function connectionProblem(
  error: AppError,
  config: Record<string, unknown>
): ConnectionProblem | null {
  const said = JSON.stringify([error.message, error.raw ?? '']).replace(
    /&quot;|\\"/g,
    '"'
  );
  const cause = CAUSES.find(([pattern]) => pattern.test(said));
  if (!cause) return null;
  const [, id, about] = cause;
  const fields = about.filter(name => name in config);
  const host = String(config['host'] ?? '');
  // The server's own address, which inside a container is the container.
  if ((id === 'refused' || id === 'silent') && LOCAL.test(host)) {
    return { id: 'local', fields: ['host'] };
  }
  return { id, fields };
}

/**
 * The change to one connection after which it takes the certificate as it is.
 * The connection stays encrypted. Null where the type has no such setting.
 */
export function trusting(
  type: string,
  config: Record<string, unknown>
): Record<string, unknown> | null {
  switch (type) {
    case 'pgsql':
    case 'alloydb':
      return { sslmode: 'require' };
    case 'mysql':
    case 'mariadb':
      return {
        // The number of PDO's setting for it.
        options: { ...((config['options'] as object) ?? {}), 1013: false },
      };
    case 'sqlsrv':
      return { trustServerCertificate: true };
    default:
      return null;
  }
}

/** The first line of what the server said, without the password that was sent
 *  to it. */
export function saidBy({ raw, message }: AppError, password?: unknown): string {
  const body = (raw as { error?: { message?: unknown } } | null)?.error;
  const said = typeof body?.message === 'string' ? body.message : message;
  const line = decodeEntities(said).trim().split(/\r?\n/)[0];
  if (typeof password !== 'string' || !password) return line;
  return [password, encodeURIComponent(password)].reduce(
    (left, secret) => left.split(secret).join('••••••••'),
    line
  );
}
