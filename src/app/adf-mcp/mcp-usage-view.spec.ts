import {
  McpUsage,
  clientCalls,
  clientRows,
  isConsoleRow,
  liveLine,
  newestFirst,
  toolActivity,
} from './mcp-usage-view';

const usage: McpUsage = {
  total_requests: 176,
  by_client: [
    { client_id: null, client_name: 'admin', requests: 157 },
    { client_id: null, client_name: null, requests: 2 },
    { client_id: null, client_name: 'Claims dashboard', requests: 3 },
    { client_id: 'abc', client_name: 'Claude Code', requests: 14 },
  ],
};

describe('clients without the console', () => {
  it('leaves out look-ups that come from this console', () => {
    expect(clientRows(usage).map(r => r.client_name)).toEqual([
      'Claude Code',
      'Claims dashboard',
    ]);
    expect(clientCalls(usage)).toBe(17);
  });

  it('keeps a client that signed in, whatever it calls itself', () => {
    expect(
      isConsoleRow({ client_id: 'x', client_name: 'admin', requests: 1 })
    ).toBe(false);
  });

  it('has no rows without a report', () => {
    expect(clientCalls(null)).toBe(0);
  });
});

describe('liveLine', () => {
  const base = { calls: 0, before: 0, expecting: false, client: 'Claude' };

  it('is quiet until something was copied', () => {
    expect(liveLine(base)).toEqual({ state: 'none', text: 'No call yet.' });
  });

  it('waits once something was copied', () => {
    expect(liveLine({ ...base, expecting: true })).toEqual({
      state: 'waiting',
      text: 'Waiting for the first call from Claude.',
    });
    expect(
      liveLine({ ...base, calls: 3, before: 3, expecting: true }).text
    ).toBe('Waiting for a new call from Claude.');
  });

  it('turns green on the call that came after the page opened', () => {
    const line = liveLine({ ...base, calls: 1, expecting: true });
    expect(line.state).toBe('works');
    expect(line.text).toMatch(/^First call arrived at /);
  });

  it('names who called last', () => {
    const at = new Date(2026, 1, 3, 9, 30);
    expect(
      liveLine(
        { ...base, calls: 3, before: 3, last: { name: 'Claims analyst', at } },
        at
      ).text
    ).toMatch(/^Last call at .*, as Claims analyst\.$/);
  });

  it('does not call a missing report "no call"', () => {
    expect(liveLine({ ...base, calls: null }).state).toBe('unknown');
  });
});

describe('toolActivity', () => {
  const report = (rows: Array<[string, number]>): McpUsage => ({
    total_requests: 0,
    by_client: [],
    by_tool: rows.map(([tool_name, requests]) => ({ tool_name, requests })),
  });

  it('takes the calls of the console out and ranks the rest', () => {
    expect(
      toolActivity(
        report([
          ['get_tables', 5],
          ['get_table_data', 9],
          ['get_api_spec', 1],
        ]),
        report([['get_table_data', 2]]),
        report([
          ['get_tables', 3],
          ['get_api_spec', 1],
        ])
      )
    ).toEqual([
      { name: 'get_table_data', calls: 9, failed: 2 },
      { name: 'get_tables', calls: 2, failed: 0 },
    ]);
  });

  it('has none without a report', () => {
    expect(toolActivity(null, null, null)).toEqual([]);
  });
});

describe('newestFirst', () => {
  it('sorts by the last call, then by the number of calls', () => {
    const row = (name: string, calls: number, last: string | null) => ({
      roleId: null,
      name,
      through: '',
      calls,
      refused: 0,
      last: last ? new Date(last) : null,
    });
    expect(
      newestFirst([
        row('never', 1, null),
        row('old', 9, '2026-12-01T10:00:00Z'),
        row('undated', 4, null),
        row('new', 1, '2026-12-02T10:00:00Z'),
      ]).map(r => r.name)
    ).toEqual(['new', 'old', 'undated', 'never']);
  });
});
