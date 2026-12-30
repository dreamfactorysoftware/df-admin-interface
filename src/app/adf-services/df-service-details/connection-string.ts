import { secretsIn } from 'src/app/shared/shell/line-text';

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

const size = ({ values }: ConnectionParts) => Object.keys(values).length;
/** One known word is not a connection string. */
const reaches = (parts: ConnectionParts) =>
  (size(parts) > 1 && !!parts.values['host']) || !!parts.values['dsn'];

/**
 * Reads a URL (also JDBC), `Server=...;Database=...` and `host=... dbname=...`
 * strings, lines such as `DB_HOST=...` or `Host: ...`, and settings as people
 * write them in a mail: `host claimsdb, port 5432`. Null when the text is none
 * of these or names no server.
 */
export function parseConnection(text: string): ConnectionParts | null {
  const input = text.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  const written = asWritten(input);
  const spoken = settingsIn(input);
  return spoken && reaches(spoken.parts) && certain(spoken)
    ? larger(written, spoken.parts)
    : written;
}

/** In one of the forms that programs use. */
function asWritten(input: string): ConnectionParts | null {
  const parts = parseOracle(input) ?? parseUrl(input) ?? parsePairs(input);
  if (!parts) return null;
  splitHost(parts.values);
  return reaches(parts) ? parts : null;
}

/** An address says everything itself; of two lists the longer one is right. */
const larger = (written: ConnectionParts | null, spoken: ConnectionParts) =>
  written && (written.engine || size(written) >= size(spoken))
    ? written
    : spoken;

/** A connection in a longer text. */
export interface Found {
  parts: ConnectionParts;
  /** The text without it. */
  rest: string;
}

/**
 * What a text says about a connection, also where it is not all of it: a mail
 * with an address in it, settings between other words, a user and a password
 * without a host. Null when it says nothing one could connect with.
 */
export function readConnection(
  text: string,
  /** Among other words, where it can also be about something else. */
  sure = false
): Found | null {
  const url = text.match(
    /(?:jdbc:)?\b(?!https?:)[a-z][\w+.-]*:(?:\/\/|oracle:)\S+/i
  )?.[0];
  const address = url && /\s/.test(text.trim()) ? addressIn(url) : null;
  if (address) {
    const rest = text.replace(address.at, () => ' ');
    const more = settingsIn(rest);
    return {
      parts: {
        ...address.parts,
        values: { ...more?.parts.values, ...address.parts.values },
      },
      rest: more?.rest ?? rest,
    };
  }
  const whole = parseConnection(text);
  const spoken = settingsIn(text);
  if (whole && !(spoken && size(spoken.parts) === size(whole))) {
    return { parts: whole, rest: '' };
  }
  if (!spoken || !(whole || size(spoken.parts) > 1)) return null;
  return sure && !certain(spoken)
    ? null
    : { parts: whole ?? spoken.parts, rest: spoken.rest };
}

/** In a sentence, a comma or a stop may stand behind the address. */
function addressIn(url: string): { parts: ConnectionParts; at: string } | null {
  for (const at of [url.replace(/[)\]>"'.,;:!]+$/, ''), url]) {
    const parts = parseConnection(at);
    if (parts) return { parts, at };
  }
  return null;
}

/** Without them nobody gets a connection. A password is asked for as well,
 *  but some databases do without. */
export function missingIn({ engine, values }: ConnectionParts): string[] {
  if (values['dsn']) return [];
  return [
    'host',
    ...(engine === 'oracle' && values['serviceName'] ? [] : ['database']),
    'username',
    'password',
  ].filter(name => values[name] === undefined || values[name] === '');
}

/** Of a text that names no kind of database: the one that usually listens on
 *  its port. */
const USUAL: Record<number, string> = {
  5432: 'pgsql',
  3306: 'mysql',
  1433: 'sqlsrv',
  1521: 'oracle',
  27017: 'mongodb',
};
export const engineOf = ({ engine, values }: ConnectionParts) =>
  engine ?? USUAL[Number(values['port'])] ?? null;

interface Spoken extends Found {
  /** Settings with a mark or an "is" between name and value. */
  marked: number;
}

/** Two words beside each other can be anything. A password among them, marks,
 *  or three of them make them settings. */
const certain = ({ parts, marked }: Spoken): boolean =>
  marked > 1 || 'password' in parts.values || size(parts) > 2;

const KEYS =
  /(?<![\w.@/-])(?:(?:db|database|mysql|postgres|pg)_)?(host[ _]?name|host|server[ _]?name|server|address|port[ _]?number|port|database[ _]?name|database|db[ _]?name|db|user[ _]?name|user[ _]?id|user|uid|login|schema|service[ _]?name)(?![\w.@/])/gi;
/** Words of a sentence, which are no value of a setting. */
const NO_VALUE =
  /^(?:is|are|was|were|will|has|have|had|can|must|should|a|an|the|to|of|on|in|at|for|from|by|via|with|without|and|or|not|no|you|your|we|our|my|i|it|its|this|that|here|there|below|teams?|names?|hosts?|servers?|ports?|databases?|dbs?|users?|username|login|password|passwd|pwd|pass|schema|reads?|writes?|gets?|needs?|sees?|wants?)$/i;

const KIND = /^(?:postgresql|mysql|mariadb|mssql|sqlserver|oracle|mongodb)$/i;

/** Pairs of a name and a value, in any order, with commas, new lines or other
 *  words between them. */
function settingsIn(text: string): Spoken | null {
  const values: ConnectionParts['values'] = {};
  const taken: Array<[from: number, to: number, value: number]> = [];
  let marked = 0;
  const free = (at: number) =>
    !taken.some(([from, to]) => at >= from && at < to);

  // The same places that are covered on the screen.
  for (const { from, to, named } of secretsIn(text)) {
    if (!named) continue;
    const key =
      /[\w-]*(?:password|passwd|passphrase|pass|pwd|pw)[ \t]*(?:[=:]|is|->)?[ \t]*$/i.exec(
        text.slice(0, from)
      )?.[0];
    if (!key) continue;
    taken.push([from - key.length, to, from]);
    if ('password' in values) continue;
    values['password'] = text
      .slice(from, to)
      .replace(/^(["'{])([\s\S]*)["'}]$/, '$2');
    if (/[=:]|\bis\b/.test(key)) marked++;
  }
  for (const match of text.matchAll(KEYS)) {
    const start = match.index!;
    if (!free(start)) continue;
    const behind = text.slice(start + match[0].length);
    const [gap, mark] =
      /^[ \t]*(=|:|->|\bis\b|\bat\b|\bon\b)?[ \t]*(?:(?:at|on)[ \t]+)?/i.exec(
        behind
      ) ?? [];
    if (!gap) continue;
    const raw =
      /^(?:"[^"\n]*"|'[^'\n]*'|\[[^\]\s]+\](?::\d+)?|[^\s;,]+(?:,\d+)?)/.exec(
        behind.slice(gap.length)
      )?.[0] ?? '';
    const value = raw
      .replace(/^(["'(<])(.*?)["')>]?$/, '$2')
      .replace(/[)>.:!?]+$/, '');
    if (
      !value ||
      NO_VALUE.test(value) ||
      // "Database: PostgreSQL" is its kind.
      (/^(?:database|db)$/i.test(match[1]) && KIND.test(value)) ||
      !/^[\w[\\][\w.:,$@\\[\]/-]*$/.test(value)
    ) {
      continue;
    }
    const before = Object.keys(values).length;
    put(values, match[1], value);
    if (Object.keys(values).length === before) continue;
    if (mark) marked++;
    const at = start + match[0].length + gap.length;
    taken.push([start, at + raw.length, at]);
  }
  if (!Object.keys(values).length) return null;
  splitHost(values);
  taken.sort(([a], [b]) => b - a);
  const without = (begin: 0 | 2) =>
    taken.reduce(
      (left, one) => `${left.slice(0, one[begin])} ${left.slice(one[1])}`,
      text
    );
  // "SQL Server db1": the name of the setting is part of it.
  const engine =
    engineNamed(without(2)) ?? engineNamed(String(values['host'] ?? ''));
  const rest = without(0);
  return { parts: { ...(engine && { engine }), values }, rest, marked };
}

const NAMED: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:postgres(?:ql)?|pgsql)\b/i, 'pgsql'],
  [/\bmaria ?db\b/i, 'mariadb'],
  [/\bmysql\b/i, 'mysql'],
  [/\b(?:ms ?sql|sql ?server)\b/i, 'sqlsrv'],
  [/\boracle\b/i, 'oracle'],
  [/\bmongo ?(?:db)?\b/i, 'mongodb'],
  [/\bdb2\b/i, 'ibmdb2'],
  [/\bredshift\b/i, 'aws_redshift_db'],
];
const engineNamed = (text: string): string | undefined =>
  NAMED.find(([name]) => name.test(text))?.[1];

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
