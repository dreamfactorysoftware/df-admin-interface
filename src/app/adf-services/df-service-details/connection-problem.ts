import { AppError } from 'src/app/shared/utilities/app-error';

export type ProblemId =
  | 'host'
  | 'local'
  | 'refused'
  | 'silent'
  | 'login'
  | 'address'
  | 'database'
  | 'permission'
  | 'encryption';

export interface ConnectionProblem {
  id: ProblemId;
  /** Config fields to change, the likeliest first. */
  fields: string[];
}

const LOCAL = /^(localhost|127\.|::1|0\.0\.0\.0)/i;

/** What drivers write, and the fields it is about; first match wins. */
const CAUSES: ReadonlyArray<[RegExp, ProblemId, string[]]> = [
  [
    /translate host|getaddrinfo|name or service not known|unknown (mysql server )?host|no such host|nodename nor servname|could not resolve/i,
    'host',
    ['host', 'hostname'],
  ],
  // Before the login: these messages name the user too.
  [/no pg_hba\.conf entry|is not allowed to connect/i, 'address', ['username']],
  [
    /ssl (connection )?is required|requires (ssl|encryption)|require_secure_transport|ssl off|certificate verify failed|certificate chain/i,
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
