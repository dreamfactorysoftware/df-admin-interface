import type { ToolCall } from 'src/app/shared/calls/calls.types';
import { accessWithoutTests } from './mcp-access-api.service';
import {
  McpUsage,
  clientCalls,
  clientRows,
  isConsoleRow,
  liveLine,
  newestFirst,
  toolActivity,
  withoutTests,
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
    const at = new Date();
    at.setHours(2, 37, 0, 0);
    expect(liveLine({ ...base, tested: at }).text).toMatch(
      /^No client yet\. A call from this admin interface worked at .*2:37.*\.$/
    );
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
    ).toBe('Last call today 09:30, as Claims analyst.');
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

describe('tests from these pages', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 10, minute));
  const call = (minute: number, own: boolean, client = 'Web'): ToolCall =>
    ({
      at: at(minute),
      console: own,
      traceId: null,
      tool: 'get_tables',
      client,
      appId: 4,
      roleId: 3,
      outcome: 'ok',
    }) as unknown as ToolCall;
  const report: McpUsage = {
    total_requests: 3,
    by_client: [
      { client_id: null, client_name: 'Web', requests: 2 },
      { client_id: null, client_name: 'admin', requests: 1 },
    ],
    by_tool: [{ tool_name: 'get_tables', requests: 3 }],
  };

  it('are left out of the counts, and of the last call', () => {
    const calls = [call(9, true), call(5, false), call(1, true, 'admin')];
    const now = withoutTests(report, calls);
    expect(clientCalls(now)).toBe(1);
    expect(now.last).toEqual({ name: 'Web', at: at(5) });
    expect(
      withoutTests(report, [call(9, true), call(8, true)]).last
    ).toBeNull();
    // An older server does not list them.
    expect(withoutTests(report, null)).toBe(report);
  });

  it('are left out of what a role did', () => {
    const access = {
      roles: [
        {
          role_id: 3,
          role_name: 'Web',
          requests: 2,
          denied: 0,
          last_seen: at(9).toISOString(),
        },
      ],
    } as unknown as Parameters<typeof accessWithoutTests>[0];
    const role = (...calls: ToolCall[]) =>
      accessWithoutTests(access, calls).roles[0];
    expect(role(call(9, true), call(5, false))).toMatchObject({
      requests: 1,
      last_seen: at(5).toISOString(),
    });
    expect(role(call(9, true), call(8, true))).toMatchObject({
      requests: 0,
      last_seen: null,
    });
  });
});
