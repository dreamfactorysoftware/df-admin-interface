/** What a connection string says, in the names of the config fields. */
export interface ConnectionParts {
  /** The database it is for, when it says so: 'pgsql', 'mysql', ... */
  engine?: string;
  values: Record<string, string | number | boolean>;
}

/** Scheme of a URL -> service type. */
const ENGINES: Record<string, string> = {
  postgres: 'pgsql',
  postgresql: 'pgsql',
  pgsql: 'pgsql',
  redshift: 'aws_redshift_db',
  mysql: 'mysql',
  mysqli: 'mysql',
  mariadb: 'mariadb',
  sqlserver: 'sqlsrv',
  mssql: 'sqlsrv',
  sqlsrv: 'sqlsrv',
  mongodb: 'mongodb',
  'mongodb+srv': 'mongodb',
  oracle: 'oracle',
  db2: 'ibmdb2',
  hive2: 'apache_hive',
};

/** The many names of a setting, written without case, spaces and marks. */
const FIELD_OF: Record<string, string> = {
  host: 'host',
  hostname: 'host',
  hostaddr: 'host',
  server: 'host',
  servername: 'host',
  address: 'host',
  addr: 'host',
  datasource: 'host',
  networkaddress: 'host',
  port: 'port',
  portnumber: 'port',
  database: 'database',
  databasename: 'database',
  dbname: 'database',
  db: 'database',
  name: 'database',
  initialcatalog: 'database',
  user: 'username',
  username: 'username',
  userid: 'username',
  uid: 'username',
  login: 'username',
  password: 'password',
  pass: 'password',
  passwd: 'password',
  pwd: 'password',
  schema: 'schema',
  currentschema: 'schema',
  searchpath: 'schema',
  servicename: 'serviceName',
  sslmode: 'sslmode',
  charset: 'charset',
  encrypt: 'encrypt',
  trustservercertificate: 'trustServerCertificate',
};
const FLAGS = new Set(['encrypt', 'trustServerCertificate']);

/**
 * Reads a URL (also JDBC), `Server=...;Database=...` and `host=... dbname=...`
 * strings, and lines such as `DB_HOST=...` or `Host: ...`. Null when the text
 * is none of these.
 */
export function parseConnection(text: string): ConnectionParts | null {
  const input = text.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  const parts = parseOracle(input) ?? parseUrl(input) ?? parsePairs(input);
  if (!parts) return null;
  splitHost(parts.values);
  // One known word is not a connection string.
  return Object.keys(parts.values).length > 1 && parts.values['host']
    ? parts
    : parts.values['dsn']
      ? parts
      : null;
}

function parseUrl(input: string): ConnectionParts | null {
  const url = input.match(/^(?:jdbc:)?([a-z][\w+.-]*):\/\/([\s\S]*)$/i);
  if (!url) return null;
  const [, scheme, body] = url;
  // The settings start at the first "?name=" or ";name=", since a password may
  // hold any mark; the login ends at the last "@" before them.
  const cut = body.search(/[?;]\s*[\w ]+=/);
  const address = cut < 0 ? body.replace(/[?;]$/, '') : body.slice(0, cut);
  const rest = cut < 0 ? '' : body.slice(cut + 1);
  const at = address.lastIndexOf('@');
  const login = address.slice(0, Math.max(at, 0));
  const [, hosts, database] =
    address.slice(at + 1).match(/^([^/]*)(?:\/(.*))?$/) ?? [];
  // More words are a sentence that quotes an address.
  if (hosts === undefined || /\s/.test(hosts + (database ?? ''))) return null;
  const wanted = scheme.toLowerCase();
  // "postgresql+psycopg2" names a driver after the plus.
  const engine = ENGINES[wanted] ?? ENGINES[wanted.split('+')[0]];
  if (!engine) return null;

  const values: ConnectionParts['values'] = {};
  Object.assign(values, pairs(rest, /[&;]/, decode));
  if (login) {
    const colon = login.indexOf(':');
    values['username'] = decode(colon < 0 ? login : login.slice(0, colon));
    if (colon >= 0) values['password'] = decode(login.slice(colon + 1));
  }
  if (database) values['database'] = decode(database);
  if (engine === 'mongodb' && (wanted.endsWith('+srv') || /,/.test(hosts))) {
    // Several hosts, or one that only DNS knows: the field for the whole
    // string takes it, without the login, which has its own fields.
    const query = rest ? `?${rest}` : '';
    values['dsn'] = `${wanted}://${hosts}/${database ?? ''}${query}`;
  } else if (hosts) {
    values['host'] = decode(hosts.split(',')[0]);
  }
  return { engine, values };
}

/** jdbc:oracle:thin:@//host:1521/service and jdbc:oracle:thin:@host:1521:SID */
function parseOracle(input: string): ConnectionParts | null {
  const match = input.match(
    /^jdbc:oracle:thin:(?:([^/@]*)\/([^@]*))?@(?:\/\/)?([^:/\s]+)(?::(\d+))?([:/])([^?\s]+)/i
  );
  if (!match) return null;
  const [, username, password, host, port, mark, target] = match;
  return {
    engine: 'oracle',
    values: {
      host,
      ...(port && { port: Number(port) }),
      ...(username && { username }),
      ...(password && { password }),
      [mark === ':' ? 'database' : 'serviceName']: target,
    },
  };
}

function parsePairs(input: string): ConnectionParts | null {
  const values = /[;\n]/.test(input)
    ? pairs(input, /[;\n]/)
    : words(input.replace(/^dsn:?\s+/i, ''));
  if (!Object.keys(values).length) return null;
  // Only SQL Server writes its server and database this way.
  const isAdo = /(^|;)\s*(initial catalog|data source|trustservercert)/i;
  return { ...(isAdo.test(input) && { engine: 'sqlsrv' }), values };
}

/** host=... port=... with 'quoted values' */
function words(input: string): ConnectionParts['values'] {
  const values: ConnectionParts['values'] = {};
  const pair = /([\w.]+)\s*=\s*(?:'((?:\\.|[^'\\])*)'|(\S*))/g;
  for (const [, key, quoted, plain] of input.matchAll(pair)) {
    put(values, key, quoted?.replace(/\\(.)/g, '$1') ?? plain);
  }
  return values;
}

function pairs(
  input: string,
  separator: RegExp,
  read: (value: string) => string = value => value
): ConnectionParts['values'] {
  const values: ConnectionParts['values'] = {};
  for (const part of input.split(separator)) {
    const match = part.match(/^\s*([\w .-]+?)\s*[=:]\s*([\s\S]*?)\s*$/);
    if (match) {
      put(values, match[1], read(match[2].replace(/^(["'{])(.*)["'}]$/, '$2')));
    }
  }
  return values;
}

function put(
  values: ConnectionParts['values'],
  key: string,
  value: string
): void {
  const plain = key
    .replace(/^(?:export\s+)?(?:DB|DATABASE|MYSQL|POSTGRES|PG)_/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const field = FIELD_OF[plain] ?? FIELD_OF[plain.replace(/^pg/, '')];
  if (!field || !value || field in values) return;
  if (FLAGS.has(field)) {
    values[field] = /^(true|yes|1|mandatory|strict)$/i.test(value);
  } else if (field === 'port') {
    if (/^\d+$/.test(value)) values[field] = Number(value);
  } else {
    values[field] = value;
  }
}

/** db.example.com:5432 | tcp:db.example.com,1433 | [::1]:5432 */
function splitHost(values: ConnectionParts['values']): void {
  const host = String(values['host'] ?? '').replace(/^tcp:/i, '');
  if (!host) return;
  const match =
    host.match(/^\[(.+)\](?::(\d+))?$/) ??
    host.match(/^([^:,]+)(?:[:,]\s*(\d+))?$/);
  values['host'] = match?.[1] ?? host;
  if (match?.[2]) values['port'] = Number(match[2]);
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // A password with a bare % was never encoded.
    return value;
  }
}
