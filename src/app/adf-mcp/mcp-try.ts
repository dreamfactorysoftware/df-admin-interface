/**
 * A first call to a tool: which arguments to show, what to fill in, and how to
 * read the answer. No Angular, no HTTP: unit-tested in mcp-try.spec.ts.
 */
import { openingOrder } from '../shared/live/live-data';
import { McpServedTool, McpToolSchema } from './mcp-effective';

export interface TryField {
  name: string;
  hint: string;
  required: boolean;
  kind: 'choice' | 'text' | 'number' | 'switch' | 'json';
  choices: string[];
}

/** Optional arguments worth showing from the start. */
const USEFUL = ['limit', 'filter', 'fields', 'group_by'];
export const FIRST_ROWS = 5;

function kindOf(schema: McpToolSchema): TryField['kind'] {
  if (schema.enum?.length) return 'choice';
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === 'integer' || type === 'number') return 'number';
  if (type === 'boolean') return 'switch';
  if (type === 'array' || type === 'object') return 'json';
  return 'text';
}

/** Required arguments first, then the useful ones, then the rest. */
export function fieldsOf(tool: McpServedTool): TryField[] {
  const properties = tool.inputSchema?.properties;
  if (!properties || Array.isArray(properties)) return [];
  const required = new Set(tool.inputSchema?.required ?? []);
  // The API and the table come first: the rest is about them.
  const rank = (name: string) =>
    name === 'service'
      ? 0
      : name === 'table_name'
        ? 1
        : required.has(name)
          ? 2
          : USEFUL.includes(name)
            ? 3 + USEFUL.indexOf(name)
            : 99;
  return Object.entries(properties)
    .map(([name, schema]) => ({
      name,
      hint: schema.description ?? '',
      required: required.has(name),
      kind: kindOf(schema),
      choices: (schema.enum ?? []).map(String),
    }))
    .sort((a, b) => rank(a.name) - rank(b.name));
}

export function isMainField(field: TryField): boolean {
  return field.required || field.name === 'limit';
}

export interface TryApi {
  name: string;
  /** Tables whoever runs it may call this tool for. */
  tables: string[];
  /** The others, to see that it is refused. */
  closed?: string[];
  /** Those with personal data in them. */
  personal: ReadonlySet<string>;
}

/** The API to begin with: the first that has a table to show. */
export function firstApi(apis: TryApi[]): TryApi | undefined {
  return apis.find(api => api.tables.length) ?? apis[0];
}

/** The table to begin with; one without personal data when there is any. */
export function firstTable(api: TryApi | undefined): string {
  const order = openingOrder(api?.tables ?? []);
  return order.find(t => !api?.personal.has(t)) ?? order[0] ?? '';
}

/** Values as the form shows them, all as text. */
export function firstValues(
  fields: TryField[],
  apis: TryApi[]
): Record<string, string> {
  const api = firstApi(apis);
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.name === 'service') out[f.name] = api?.name ?? f.choices[0] ?? '';
    else if (f.name === 'table_name') out[f.name] = firstTable(api);
    else if (f.name === 'limit') out[f.name] = String(FIRST_ROWS);
    else if (f.name === 'aggregates') {
      out[f.name] = '[{"function":"COUNT","field":"*"}]';
    } else if (f.name === 'path') out[f.name] = '/';
    else out[f.name] = '';
  }
  return out;
}

export interface BuiltArguments {
  args: Record<string, unknown>;
  /** Field name -> what is wrong with it. */
  problems: Record<string, string>;
}

/** Empty optional fields are left out. */
export function buildArguments(
  fields: TryField[],
  values: Record<string, string>
): BuiltArguments {
  const args: Record<string, unknown> = {};
  const problems: Record<string, string> = {};
  for (const field of fields) {
    const text = (values[field.name] ?? '').trim();
    if (!text) {
      if (field.required) problems[field.name] = 'Enter a value';
      continue;
    }
    if (field.kind === 'number') {
      const n = Number(text);
      if (Number.isFinite(n)) args[field.name] = n;
      else problems[field.name] = 'Enter a number';
    } else if (field.kind === 'switch') {
      args[field.name] = text === 'true';
    } else if (field.kind === 'json') {
      try {
        args[field.name] = JSON.parse(text);
      } catch {
        // "id, name" is how anybody writes a list of columns.
        if (/^[[{]/.test(text)) {
          problems[field.name] = 'This is not valid JSON';
        } else {
          args[field.name] = text.split(',').map(part => part.trim());
        }
      }
    } else {
      args[field.name] = text;
    }
  }
  return { args, problems };
}

/** Records out of an answer, as a table shows them. */
export interface TryRows {
  columns: string[];
  rows: string[][];
}

const MOST_COLUMNS = 40;
const cell = (value: unknown): string =>
  value === null || value === undefined
    ? 'null'
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Null when the answer is no list of records. */
export function rowsOf(text: string): TryRows | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(body)
    ? body
    : isRecord(body)
      ? ['resource', 'records', 'rows', 'data']
          .map(name => (body as Record<string, unknown>)[name])
          .find(Array.isArray)
      : null;
  if (!list?.length || !list.every(isRecord)) return null;
  const columns = [...new Set(list.flatMap(row => Object.keys(row)))].slice(
    0,
    MOST_COLUMNS
  );
  return {
    columns,
    rows: list.map(row => columns.map(name => cell(row[name]))),
  };
}

/** Few short values that stand for something: "A", "PD", 3. */
const CODE = /^(?:[A-Z][A-Z0-9_-]{0,3}|\d{1,2})$/;
/** Its name says that it is one. */
const CODED =
  /(^|_)(status|state|type|kind|code|cd|flag|class|category|stage|reason)$/i;

/** Columns whose values only somebody who knows them can read. */
export function codedColumns({ columns, rows }: TryRows): string[] {
  return columns.filter((name, at) => {
    const values = rows
      .map(row => row[at])
      .filter(value => value && value !== 'null');
    return (
      CODED.test(name) &&
      values.length > 0 &&
      values.every(value => CODE.test(value))
    );
  });
}

export interface TryAnswer {
  state: 'ok' | 'refused' | 'failed';
  /** 0 when nothing came back. */
  status: number;
  ms: number;
  bytes: number;
  /** What the client reads, laid out when it is JSON. */
  text: string;
  /** What went wrong, out of a longer text; empty when that says it all. */
  fact: string;
  /** Null while it is not known: the server did not say. */
  masked: MaskedIn[] | null;
}

const NOT_ALLOWED = /does not allow ([A-Z]+) on ([\w-]+)(?:\/([^\s]+))?/;
/** How newer servers put it: "Not allowed: DELETE on loan. Do not retry." */
const TURNED_DOWN =
  /\bNot allowed(?:: (?:([A-Z]+) on )?(.+?))?\. Do not retry\./;
const DOES: Record<string, string> = {
  GET: 'read',
  POST: 'add to',
  PUT: 'change',
  PATCH: 'change',
  DELETE: 'delete from',
};

/** The message of DreamFactory inside the text around it, in plain words. */
export function factOf(text: string): string {
  // Between the name of the tool and what came back other fields can stand.
  const at = text.search(/\{\s*"(?:error|message|status_code|code)"/);
  let said = text;
  if (at >= 0) {
    try {
      const { error, message } = JSON.parse(text.slice(at)) ?? {};
      said =
        [error?.message, message, error].find(
          one => typeof one === 'string' && one
        ) ?? text;
    } catch {
      /* cut off: the whole text has to do */
    }
  }
  const [, verb, service, path] = NOT_ALLOWED.exec(said) ?? [];
  if (service) {
    const table = /^_table\/([^/]+)/.exec(path ?? '')?.[1];
    // The full stop of the sentence, not of a name with a schema.
    const name = (table ?? path ?? '').replace(/\.$/, '');
    const what = [service.replace(/\.$/, ''), name].filter(Boolean).join('/');
    return `The role may not ${DOES[verb] ?? verb} ${what}.`;
  }
  const [refused, does, what] = TURNED_DOWN.exec(said) ?? [];
  if (refused) {
    return `The role may not ${does ? (DOES[does] ?? does) : what ? 'use' : 'do this'}${what ? ` ${what}` : ''}.`;
  }
  return said === text ? '' : said;
}

/** What the code of a refusal means here, where others send another one. */
export function codeNote({
  state,
  status,
  text,
}: Pick<TryAnswer, 'state' | 'status' | 'text'>): string {
  if (state === 'ok') return '';
  // The server itself answered; otherwise the API behind it, in the text.
  if (status === 401) {
    return '401: this server took neither a key nor a sign-in.';
  }
  const code = Number(/"status_code":\s*(\d{3})/.exec(text)?.[1] ?? status);
  if (code === 401) {
    return NOT_ALLOWED.test(text)
      ? 'DreamFactory sends 401 here, other APIs 403: the key is right, its role does not allow this.'
      : '';
  }
  return code === 400
    ? '400: something in the call is wrong, not the access.'
    : '';
}

/** The body of an answer: JSON, or the one event of an event stream. */
export function readRpc(raw: string): any {
  const data = raw
    .split('\n')
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).trim());
  for (const text of [raw, ...data.reverse()]) {
    try {
      return JSON.parse(text);
    } catch {
      /* try the next one */
    }
  }
  return null;
}

const REFUSED =
  /\b(401|403)\b|forbidden|not (allowed|authori[sz]ed|permitted)|access denied|no access|permission/i;

/** What a tool said of the fields it gave masked. */
export interface MaskedIn {
  service: string;
  table: string;
  fields: string[];
}

export function toAnswer(status: number, raw: string, ms: number): TryAnswer {
  const body = readRpc(raw);
  const result = body?.result;
  const bytes = new Blob([raw]).size;
  const parts: string[] = (result?.content ?? []).map((part: any) =>
    typeof part?.text === 'string' ? part.text : JSON.stringify(part)
  );
  const error =
    body?.error?.message ??
    body?.error_description ??
    (typeof body?.error === 'string' ? body.error : '');
  const text = parts.length
    ? parts.map(pretty).join('\n\n')
    : error || pretty(raw) || 'No answer.';
  const failed = status >= 400 || !status || !!body?.error || result?.isError;
  const refused =
    status === 401 || status === 403 || (failed && REFUSED.test(text));
  return {
    state: refused ? 'refused' : failed || !result ? 'failed' : 'ok',
    status,
    ms: Math.round(ms),
    bytes,
    text,
    fact: failed ? factOf(text) : '',
    masked: result?._meta?.['dreamfactory/masked_fields'] ?? null,
  };
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** "8 rows · 84 ms · 1.2 KB" needs the size in words. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024
    ? `${kb.toFixed(kb < 10 ? 1 : 0)} KB`
    : `${(kb / 1024).toFixed(1)} MB`;
}

const TABLE_TOOLS =
  /(get_table_data|aggregate_data|(create|update|delete)_records|get_table_(schema|fields|relationships))$/;

/**
 * What a tool takes, for a server that hands out its list only on demand: the
 * arguments a first call needs.
 */
export function knownTool(
  name: string,
  apis: Array<{ name: string; kind: string }>
): McpServedTool {
  const dbs = apis.filter(a => a.kind === 'db').map(a => a.name);
  const prefixed = apis.some(a => name.startsWith(`${a.name}_`));
  const properties: Record<string, McpToolSchema> = {};
  const required: string[] = [];
  if (
    !prefixed &&
    dbs.length > 1 &&
    !/^(all_|discover_|list_apis)/.test(name)
  ) {
    properties['service'] = { type: 'string', enum: dbs };
    required.push('service');
  }
  if (TABLE_TOOLS.test(name)) {
    properties['table_name'] = { type: 'string' };
    required.push('table_name');
  }
  if (name.endsWith('get_table_data'))
    properties['limit'] = { type: 'integer' };
  if (name.endsWith('aggregate_data')) {
    properties['aggregates'] = { type: 'array' };
    required.push('aggregates');
  }
  return { name, inputSchema: { type: 'object', properties, required } };
}
