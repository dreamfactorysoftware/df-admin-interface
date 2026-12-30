import {
  codedColumns,
  buildArguments,
  codeNote,
  fieldsOf,
  firstTable,
  firstValues,
  knownTool,
  readRpc,
  sizeOf,
  toAnswer,
  factOf,
} from './mcp-try';
import { rowsOf } from './mcp-try';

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
      fact: '',
      // It did not say, which is not the same as none.
      masked: null,
    });
  });

  it('goes by what the tool says of masked fields', () => {
    const masked = [{ service: 'claims', table: 'members', fields: ['ssn'] }];
    const raw = rpc({
      content: [{ type: 'text', text: '{}' }],
      _meta: { 'dreamfactory/masked_fields': masked },
    });
    expect(toAnswer(200, raw, 1).masked).toEqual(masked);
  });

  it('tells a refusal from a failure', () => {
    const answer = (text: string) =>
      toAnswer(200, rpc({ isError: true, content: [{ text }] }), 1).state;
    expect(answer('HTTP 403: Access Forbidden.')).toBe('refused');
    expect(answer('Table nope not found')).toBe('failed');
    expect(toAnswer(401, '{"error":"unauthorized"}', 1).state).toBe('refused');
  });

  it('says first what was refused, or what was wrong', () => {
    const fact = (message: string) =>
      toAnswer(
        200,
        rpc({
          isError: true,
          content: [
            { text: `Error: ${JSON.stringify({ error: { message } })}` },
          ],
        }),
        1
      ).fact;
    expect(
      fact("This API key's role does not allow GET on claims/_table/providers.")
    ).toBe('The role may not read claims/providers.');
    expect(
      fact('Access forbidden. It does not allow POST on crm/_table/dbo.t. Ask.')
    ).toBe('The role may not add to crm/dbo.t.');
    expect(fact("Invalid field: 'nocol'")).toBe("Invalid field: 'nocol'");
    expect(factOf('No such tool')).toBe('');
    const said = (what: string) => factOf(`Not allowed${what}. Do not retry.`);
    expect(said(': claims.members')).toBe(
      'The role may not use claims.members.'
    );
    expect(said(': DELETE on loan')).toBe('The role may not delete from loan.');
    expect(said('')).toBe('The role may not do this.');
    expect(factOf('Error: {"error":{"mess')).toBe('');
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

describe('rowsOf', () => {
  it('reads records as a table', () => {
    const text = JSON.stringify({
      resource: [
        { id: 1, name: 'A\u2022\u2022\u2022', ssn: 'SSN_1a2b3c4d', note: null },
        { id: 2, name: '\u2022\u2022', ssn: 'SSN_99aa88bb', extra: { a: 1 } },
      ],
    });
    expect(rowsOf(text)).toEqual({
      columns: ['id', 'name', 'ssn', 'note', 'extra'],
      rows: [
        ['1', 'A\u2022\u2022\u2022', 'SSN_1a2b3c4d', 'null', 'null'],
        ['2', '\u2022\u2022', 'SSN_99aa88bb', 'null', '{"a":1}'],
      ],
    });
  });

  it.each(['plain words', '{"resource":[]}', '[1,2]', '{"count":3}'])(
    'leaves %s as it is',
    text => expect(rowsOf(text)).toBeNull()
  );

  it('says what the code of a refusal means here', () => {
    const note = (status: number, text: string) =>
      codeNote({ state: 'refused', status, text });
    expect(note(401, 'Unauthorized: Invalid API key')).toBe(
      '401: this server took neither a key nor a sign-in.'
    );
    expect(
      note(
        200,
        'Permission Error. DreamFactory said: {"error":{"message":"This API key\'s role does not allow GET on db/_table/vault.","status_code":401}}'
      )
    ).toMatch(/^DreamFactory sends 401 here, other APIs 403/);
    expect(note(200, 'It took too long.')).toBe('');
  });
});

describe('codedColumns', () => {
  const rows = (columns: string[], ...lists: string[][]) => ({
    columns,
    rows: lists,
  });

  it('finds short values that stand for something', () => {
    expect(
      codedColumns(
        rows(
          ['id', 'state', 'risk_class', 'account_status'],
          ['17', 'PD', '3', 'open'],
          ['18', 'null', '4', 'closed']
        )
      )
    ).toEqual(['state', 'risk_class']);
  });

  it('says nothing about a column that is empty', () => {
    expect(codedColumns(rows(['state'], ['null']))).toEqual([]);
  });
});
