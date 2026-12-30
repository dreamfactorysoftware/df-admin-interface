/** The first call to a tool as somebody: what is filled in, and where it goes.
 *  No Angular, no HTTP. */
import { Identity, McpContext, savedApis } from './mcp-context.service';
import { McpServedTool } from './mcp-effective';
import { reachOf, tablesFor } from './mcp-reach';
import { McpEditorStore } from './mcp-store';
import {
  BuiltArguments,
  TryApi,
  buildArguments,
  fieldsOf,
  firstValues,
} from './mcp-try';

/** The APIs somebody reaches, with the tables this tool answers for. */
export function apisFor(
  tool: string,
  store: McpEditorStore,
  context: McpContext,
  who: Identity
): TryApi[] {
  return reachOf(
    store.savedCfg,
    savedApis(store),
    who.rows,
    context.tables,
    context.unasked
  )
    .apis.filter(api => api.reached)
    .map(api => ({
      name: api.name,
      ...tablesFor(tool, who.rows, api.name, api.tables ?? []),
      personal: new Set(
        context.personal.filter(p => p.api === api.name).map(p => p.table)
      ),
    }));
}

/** With one row at most. Problems: a person has to fill something in. */
export function firstCall(
  tool: McpServedTool,
  store: McpEditorStore,
  context: McpContext,
  who: Identity,
  /** Goes behind the others. */
  last: (api: string) => boolean = () => false
): BuiltArguments {
  const kinds = new Map(savedApis(store).map(({ name, kind }) => [name, kind]));
  const all = apisFor(tool.name, store, context, who);
  const dbs = all.filter(({ name }) => kinds.get(name) === 'db');
  const own = all
    .filter(({ name }) => tool.name.startsWith(`${name}_`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  // A key that reaches one database is not asked which.
  const fields = fieldsOf(tool).filter(
    ({ name }) => name !== 'service' || dbs.length !== 1 || !who.keyId
  );
  const apis = own
    ? [own]
    : [...dbs].sort((a, b) => Number(last(a.name)) - Number(last(b.name)));
  const values = firstValues(fields, apis);
  if ('limit' in values) values['limit'] = '1';
  return buildArguments(fields, values);
}

/** "get_table_data(borrower, limit 1)" */
export function callText(tool: string, args: Record<string, unknown>): string {
  const said = Object.entries(args).map(([name, value]) => {
    const text = typeof value === 'object' ? JSON.stringify(value) : `${value}`;
    return ['table_name', 'service'].includes(name) ? text : `${name} ${text}`;
  });
  return `${tool}(${said.join(', ')})`;
}

/** One line of an answer, as the client reads it. */
export interface AnswerLine {
  text: string;
  /** The value alone, where it is one of a column. */
  value?: string;
  column?: string;
  end?: string;
}

/** The first row of an answer with a list of rows, one line for each column,
 *  the ones that `first` names on top. Null: it is no such list. */
export function rowLines(
  text: string,
  first: ReadonlySet<string>
): AnswerLine[] | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const rows = (body as { resource?: unknown } | null)?.resource;
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const fields = Object.entries(row as Record<string, unknown>).sort(
    ([a], [b]) => Number(first.has(b)) - Number(first.has(a))
  );
  return [
    { text: '{ "resource": [ {' },
    ...fields.map(([column, value], at) => ({
      text: `    ${JSON.stringify(column)}: `,
      value: JSON.stringify(value),
      column,
      end: at < fields.length - 1 ? ',' : '',
    })),
    { text: '} ] }' },
  ];
}
