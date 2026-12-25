import {
  buildArguments,
  fieldsOf,
  firstTable,
  firstValues,
  knownTool,
  readRpc,
  sizeOf,
  toAnswer,
} from './mcp-try';

const tool = {
  name: 'get_table_data',
  inputSchema: {
    type: 'object',
    properties: {
      table_name: { type: 'string', description: 'Exact table name' },
      fields: { type: 'array', items: { type: 'string' } },
      filter: { type: 'string' },
      limit: { type: 'integer' },
      service: { type: 'string', enum: ['claims', 'lending'] },
      refresh: { type: 'boolean' },
    },
    required: ['table_name', 'service'],
  },
};
const apis = [
  { name: 'empty', tables: [], personal: new Set<string>() },
  {
    name: 'claims',
    tables: ['audit_log', 'members', 'plans'],
    personal: new Set(['members']),
  },
];

describe('fieldsOf', () => {
  it('puts the API and the table first, then what is useful', () => {
    expect(fieldsOf(tool).map(f => f.name)).toEqual([
      'service',
      'table_name',
      'limit',
      'filter',
      'fields',
      'refresh',
    ]);
  });

  it('takes a tool without arguments, which the server sends as a list', () => {
    expect(
      fieldsOf({ name: 'list_apis', inputSchema: { properties: [] } })
    ).toEqual([]);
  });
});

it('begins with a table that has data to look at and no personal data', () => {
  expect(firstTable(apis[1])).toBe('plans');
  expect(firstValues(fieldsOf(tool), apis)).toMatchObject({
    service: 'claims',
    table_name: 'plans',
    limit: '5',
    filter: '',
  });
});

describe('buildArguments', () => {
  const fields = fieldsOf(tool);

  it('sends the types the tool wants and leaves out what is empty', () => {
    const { args, problems } = buildArguments(fields, {
      service: 'claims',
      table_name: 'plans',
      limit: '5',
      fields: 'code, name',
      refresh: 'true',
    });
    expect(problems).toEqual({});
    expect(args).toEqual({
      service: 'claims',
      table_name: 'plans',
      limit: 5,
      fields: ['code', 'name'],
      refresh: true,
    });
  });

  it('names the fields that need another value', () => {
    expect(
      buildArguments(fields, { service: 'claims', limit: 'x', fields: '[1' })
        .problems
    ).toEqual({
      table_name: 'Enter a value',
      limit: 'Enter a number',
      fields: 'This is not valid JSON',
    });
  });
});

describe('toAnswer', () => {
  const rpc = (result: unknown) =>
    JSON.stringify({ jsonrpc: '2.0', id: 1, result });

  it('lays out the text the client reads', () => {
    const raw = rpc({ content: [{ type: 'text', text: '{"a":1}' }] });
    expect(toAnswer(200, raw, 83.6)).toEqual({
      state: 'ok',
      status: 200,
      ms: 84,
      bytes: raw.length,
      text: '{\n  "a": 1\n}',
    });
  });

  it('tells a refusal from a failure', () => {
    const answer = (text: string) =>
      toAnswer(200, rpc({ isError: true, content: [{ text }] }), 1).state;
    expect(answer('HTTP 403: Access Forbidden.')).toBe('refused');
    expect(answer('Table nope not found')).toBe('failed');
    expect(toAnswer(401, '{"error":"unauthorized"}', 1).state).toBe('refused');
  });

  it('is a failure when nothing came back', () => {
    expect(toAnswer(0, '', 1)).toMatchObject({
      state: 'failed',
      text: 'No answer.',
    });
  });

  it('reads the event of a stream', () => {
    expect(readRpc('event: message\ndata: {"id":1}\n\n')).toEqual({ id: 1 });
  });
});

it('sizeOf', () => {
  expect([512, 1500, 20_000, 3_000_000].map(sizeOf)).toEqual([
    '512 B',
    '1.5 KB',
    '20 KB',
    '2.9 MB',
  ]);
});

describe('knownTool', () => {
  const names = (tool: ReturnType<typeof knownTool>) =>
    fieldsOf(tool).map(f => f.name);

  it('asks for the API only where there is more than one', () => {
    const db = (name: string) => ({ name, kind: 'db' });
    expect(names(knownTool('get_table_data', [db('claims')]))).not.toContain(
      'service'
    );
    expect(
      names(knownTool('get_table_data', [db('claims'), db('lending')]))
    ).toContain('service');
  });
});
