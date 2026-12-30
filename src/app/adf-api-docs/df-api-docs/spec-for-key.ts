import {
  AccessRow,
  Verb,
  mayCallSome,
} from 'src/app/shared/access/access-rule';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { ApiDocJson } from 'src/app/shared/types/files';

const VERBS = ['get', 'post', 'put', 'patch', 'delete'];
const SCHEMAS = '#/components/schemas/';
const JSON_BODY = 'application/json';

/** A column as the key gets it. */
export interface FileColumn {
  name: string;
  /** What the server calls its type. */
  type: string;
  allowNull: boolean;
  /** How it is masked for this key. */
  masked?: string;
  /** A masked value as the key gets it. */
  example?: unknown;
  /** Columns with the same stand-in for the same record. */
  same?: string[];
}

export interface FileTable {
  name: string;
  columns: FileColumn[];
}

type Json = Record<string, any>;

/** What a call says about sending the same as a POST. */
const BY_POST = / *Alternatively, [^.]*getRecordsByPost\(\)[^.]*\./g;

/** The table that a documented path is about. */
export const tableOf = (path: string): string | null =>
  /^\/_(?:table|schema)\/([^/{]+)/.exec(path)?.[1] ?? null;

/** The document without the calls these rows do not allow, and without
 *  anything that only those needed. With `tables`, what they send and take is
 *  written out column by column. */
export function specForKey(
  spec: ApiDocJson,
  rows: AccessRow[],
  service: string,
  tables: FileTable[] = []
): ApiDocJson {
  const may = (verb: string, path: string) =>
    mayCallSome(rows, service, verb.toUpperCase() as Verb, path);
  const paths: Record<string, Json> = {};
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    const table = tableOf(path);
    // Whoever reads a table may ask for the list of tables, which is no use
    // to a program that has its columns here.
    if (path === '/_schema' && !may('get', '/_schema/{table}')) continue;
    if (
      path.startsWith('/_schema/') &&
      table &&
      !VERBS.some(verb => may(verb, `/_table/${table}`))
    ) {
      continue;
    }
    const entries = Object.entries(item as Json).filter(
      ([name]) => !VERBS.includes(name) || may(name, path)
    );
    if (entries.some(([name]) => VERBS.includes(name))) {
      paths[path] = Object.fromEntries(entries);
      const { get, post } = paths[path];
      if (get?.description && !post) {
        paths[path]['get'] = {
          ...get,
          description: get.description.replace(BY_POST, ''),
        };
      }
    }
  }
  const list = paths['/_table']?.['get'];
  if (list?.responses?.['200']) {
    paths['/_table'] = {
      ...paths['/_table'],
      get: { ...list, responses: { ...list.responses, '200': NAMES } },
    };
  }
  const { components, security, ...rest } = spec as ApiDocJson & {
    components?: Record<string, Json>;
  };
  // What people wrote about the whole API can name what this key does not
  // reach. What the server says of its answers holds for it.
  const { description, ...info } = (spec.info ?? {}) as Json;
  const about = `${description ?? ''}`
    .split('\n\n')
    .filter(part => part.startsWith('**'))
    .join('\n\n');
  rest.info = { ...info, ...(about && { description: about }) } as never;
  if (!components) return { ...rest, security, paths } as ApiDocJson;
  const records = new Map<string, string>();
  const own: Json = {};
  for (const { name, columns } of tables) {
    if (!columns.length) continue;
    const as = freeName(name, { ...components['schemas'], ...own });
    records.set(name, as);
    own[as] = {
      type: 'object',
      properties: Object.fromEntries(columns.map(c => [c.name, typeOf(c)])),
    };
  }
  for (const [path, item] of Object.entries(paths)) {
    const record = path.startsWith('/_table/') && records.get(tableOf(path)!);
    if (record) paths[path] = withRecord(item, record, components);
  }
  const { schemas = {}, securitySchemes = {}, ...others } = components;
  // The file is for this key, so it is what a client signs in with.
  const signIn = Object.entries(securitySchemes).filter(
    ([, scheme]) =>
      scheme?.in === 'header' &&
      `${scheme.name}`.toLowerCase() === API_KEY_HEADER.toLowerCase()
  );
  const parts = usedParts(others, paths);
  return {
    ...rest,
    ...(security && {
      security: signIn.length
        ? signIn.map(([name]) => ({ [name]: [] }))
        : security,
    }),
    paths,
    components: {
      ...parts,
      securitySchemes: signIn.length
        ? Object.fromEntries(signIn)
        : securitySchemes,
      schemas: used({ ...schemas, ...own }, [paths, parts]),
    },
  } as ApiDocJson;
}

/** The list of tables is their names, not their definitions. */
const NAMES = {
  description: 'The names of the tables',
  content: {
    [JSON_BODY]: {
      schema: {
        type: 'object',
        properties: {
          resource: {
            type: 'array',
            items: { type: 'object', properties: { name: { type: 'string' } } },
          },
        },
      },
    },
  },
};

/** "Appeal_Letters": what clients make a class name of. */
function freeName(table: string, taken: Json): string {
  const plain = table.replace(/[^\w.-]+/g, '_');
  let name = plain;
  for (let n = 2; name in taken; n++) name = `${plain}_${n}`;
  return name;
}

const TYPES: Record<string, Json> = {
  id: { type: 'integer' },
  reference: { type: 'integer' },
  integer: { type: 'integer' },
  bigint: { type: 'integer' },
  decimal: { type: 'number' },
  float: { type: 'number' },
  double: { type: 'number' },
  money: { type: 'number' },
  boolean: { type: 'boolean' },
  // With a time it comes as "2026-01-31 14:05:00", which is not what clients
  // expect of the format date-time.
  date: { type: 'string', format: 'date' },
};

function typeOf(column: FileColumn): Json {
  const { type, allowNull, masked, example, same } = column;
  if (masked) {
    const joins = same?.length
      ? `, the same value in ${same.join(', ')}, so their records can be matched`
      : '';
    return {
      type: masked === 'number' ? 'integer' : 'string',
      nullable: true,
      description: `Covered for this key${joins}`,
      ...(example !== undefined && { example }),
    };
  }
  return {
    ...(TYPES[type] ?? { type: 'string' }),
    ...(allowNull && { nullable: true }),
  };
}

/** The calls of a table with its own record in place of the general one. */
function withRecord(item: Json, record: string, components: Json): Json {
  const many = (schema: Json) => ({
    ...schema,
    properties: {
      ...schema['properties'],
      resource: { type: 'array', items: { $ref: SCHEMAS + record } },
    },
  });
  const body = (part: Json | undefined): Json | undefined => {
    const [, , kind, name] = `${part?.['$ref']}`.split('/');
    const schema = components['schemas']?.[name];
    if (!/^Records?(Response|Request)$/.test(name) || !schema) return part;
    const { description } = components[kind]?.[name] ?? {};
    return {
      ...(description && { description }),
      content: {
        [JSON_BODY]: {
          schema: name.startsWith('Records')
            ? many(schema)
            : { $ref: SCHEMAS + record },
        },
      },
    };
  };
  return Object.fromEntries(
    Object.entries(item).map(([name, call]) => [
      name,
      VERBS.includes(name)
        ? {
            ...call,
            ...(call.requestBody && { requestBody: body(call.requestBody) }),
            responses: Object.fromEntries(
              Object.entries(call.responses ?? {}).map(([status, answer]) => [
                status,
                body(answer as Json),
              ])
            ),
          }
        : call,
    ])
  );
}

/** Answers and bodies that the calls refer to. */
function usedParts(parts: Record<string, Json>, paths: unknown) {
  const text = JSON.stringify(paths);
  return Object.fromEntries(
    Object.entries(parts).map(([kind, all]) => [
      kind,
      Object.fromEntries(
        Object.entries(all).filter(([name]) =>
          text.includes(`"#/components/${kind}/${name}"`)
        )
      ),
    ])
  );
}

/** Those that `from` refers to, also through one another. */
function used(
  schemas: Record<string, unknown>,
  from: unknown
): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  const queue = [from];
  while (queue.length) {
    const text = JSON.stringify(queue.pop());
    for (const [, ref] of text.matchAll(/"\$ref":"([^"]+)"/g)) {
      if (!ref.startsWith(SCHEMAS)) continue;
      const name = decodeURIComponent(ref.slice(SCHEMAS.length));
      if (name in kept || !(name in schemas)) continue;
      kept[name] = schemas[name];
      queue.push(schemas[name]);
    }
  }
  return kept;
}

const SCHEMA_TYPES = [
  'array',
  'boolean',
  'integer',
  'number',
  'object',
  'string',
];
const INFO =
  /^(title|description|termsOfService|contact|license|version|x-.*)$/;
/** What stands below these is no part of the description itself. */
const VALUES = ['example', 'examples', 'default', 'enum', 'securitySchemes'];

/** The document as other programs accept it: they refuse a file with fields
 *  the standard does not have, or with a type that is the name of a schema. */
export function toStandard(spec: ApiDocJson): ApiDocJson {
  const { schemas = {} } = ((spec as Json)['components'] ?? {}) as Json;
  const byName = new Map(
    Object.entries(schemas as Json).map(([id, schema]) => [schema?.name, id])
  );
  const tidy = (node: unknown, names = false): unknown => {
    if (Array.isArray(node)) return node.map(item => tidy(item));
    if (!node || typeof node !== 'object') return node;
    const { type, name, ...rest } = node as Json;
    const isSchema = !names && typeof type === 'string' && !('in' in rest);
    if (isSchema && !SCHEMA_TYPES.includes(type)) {
      const id = byName.get(type);
      return id ? { $ref: SCHEMAS + id } : { type: 'object' };
    }
    return Object.fromEntries(
      Object.entries(node)
        .filter(([key]) => !(isSchema && key === 'name'))
        .map(([key, value]) => [
          key,
          !names && VALUES.includes(key)
            ? value
            : tidy(value, !names && key === 'properties'),
        ])
    );
  };
  const out = tidy(spec) as Json;
  if (out['info']) {
    out['info'] = Object.fromEntries(
      Object.entries(out['info']).filter(
        ([key, value]) => INFO.test(key) && value !== null
      )
    );
  }
  return out as ApiDocJson;
}

/** A client puts the path behind the address as it is, so a table called
 *  "Appeal Letters" has to be written the way an address has it. */
export function encodePaths(spec: ApiDocJson): ApiDocJson {
  const encoded = (path: string) =>
    path.replace(/\{[^}]*\}|[^{}/]+/g, part =>
      part.startsWith('{') ? part : encodeURIComponent(part)
    );
  return {
    ...spec,
    paths: Object.fromEntries(
      Object.entries(spec.paths ?? {}).map(([path, item]) => [
        encoded(path),
        item,
      ])
    ),
  } as ApiDocJson;
}

// The backend emits a relative servers[0].url ('/api/v2/<service>'), which is
// correct for the exported spec but leaves Swagger UI (fed inline, no document
// URL) printing a host-less curl / Request URL. Resolve against the page origin.
export function absolutizeServers(
  spec: ApiDocJson,
  origin = window.location.origin
): ApiDocJson {
  if (!Array.isArray(spec?.['servers'])) {
    return spec;
  }
  return {
    ...spec,
    servers: spec['servers'].map((s: { url?: string }) =>
      typeof s?.url === 'string' && s.url.startsWith('/')
        ? { ...s, url: `${origin}${s.url}` }
        : s
    ),
  };
}
