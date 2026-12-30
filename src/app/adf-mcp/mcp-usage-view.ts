import type { ToolCall } from 'src/app/shared/calls/calls.types';
import { inText } from 'src/app/shared/calls/when';
import { isKeyTest } from './mcp-tests.service';

/**
 * What the usage report says about a server, with this console's own look-ups
 * taken out: the editor asks the server for its tool list, and that is counted
 * like a call.
 */
export interface McpUsageRow {
  requests: number;
  errors?: number | string | null;
  avg_duration?: number | string | null;
  client_id?: string | null;
  client_name?: string | null;
  tool_name?: string | null;
  role_id?: number | null;
  app_id?: number | null;
}

export interface McpUsage {
  total_requests: number;
  errors?: number | string | null;
  by_client?: McpUsageRow[];
  by_tool?: McpUsageRow[];
  by_role?: McpUsageRow[];
  by_app?: McpUsageRow[];
  /** The last call of a client; missing where tool calls are not listed. */
  last?: { name: string; at: Date } | null;
}

/** The app the console itself signs in with. */
const CONSOLE_APP = 'admin';

/** A client signs in and gets an id, or comes with a key that has a name of
 *  its own. The console has neither. */
export function isConsoleRow(
  row: Pick<McpUsageRow, 'client_id' | 'client_name'> & { requests?: unknown }
): boolean {
  return (
    !row.client_id && (!row.client_name || row.client_name === CONSOLE_APP)
  );
}

/** The report without the tests that these pages sent with a key. */
export function withoutTests(
  usage: McpUsage,
  calls: ToolCall[] | null
): McpUsage {
  if (!calls) return usage;
  const tests = calls.filter(isKeyTest);
  const less = (
    rows: McpUsageRow[] | undefined,
    same: (row: McpUsageRow, test: ToolCall) => boolean
  ) =>
    rows
      ?.map(row => ({
        ...row,
        requests:
          Number(row.requests) - tests.filter(test => same(row, test)).length,
      }))
      .filter(row => row.requests > 0);
  const last = calls.find(c => !isKeyTest(c) && c.client !== CONSOLE_APP);
  return {
    ...usage,
    by_client: less(
      usage.by_client,
      (row, test) => !row.client_id && row.client_name === test.client
    ),
    by_tool: less(usage.by_tool, (row, test) => row.tool_name === test.tool),
    by_role: less(usage.by_role, (row, test) => row.role_id === test.roleId),
    by_app: less(usage.by_app, (row, test) => row.app_id === test.appId),
    last: last ? { name: last.client ?? last.caller ?? '', at: last.at } : null,
  };
}

export function clientRows(usage: McpUsage | null): McpUsageRow[] {
  return (usage?.by_client ?? [])
    .filter(row => !isConsoleRow(row))
    .sort((a, b) => b.requests - a.requests);
}

/** Calls of clients, without the console. */
export function clientCalls(usage: McpUsage | null): number {
  return clientRows(usage).reduce((n, row) => n + Number(row.requests), 0);
}

/** 'none' nobody called yet, 'waiting' a call is expected, 'works' answered,
 *  'failed' called and got only errors, 'unknown' the report is not there. */
export type LiveState = 'none' | 'waiting' | 'works' | 'failed' | 'unknown';

export interface LiveLine {
  state: LiveState;
  text: string;
}

export interface LiveInput {
  /** Null when the report could not be read. */
  calls: number | null;
  /** Calls when the page opened, own tests included since. */
  before: number;
  /** Something was copied, so a call is expected. */
  expecting: boolean;
  client: string;
  /** Who called last and when, if known. */
  last?: { name: string; at: Date } | null;
  arrivedAt?: Date | null;
  /** When a call from this admin interface last worked. */
  tested?: Date | null;
}

const clock = (at: Date) =>
  at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

/** Nobody but this console has called: the test is worth a word. */
export function noClient(tested?: Date | null, now = new Date()): string {
  if (!tested) return 'No call yet.';
  const today = tested.toDateString() === now.toDateString();
  return `No client yet. A call from this admin interface worked ${
    today ? `at ${clock(tested)}` : inText(tested, now)
  }.`;
}

export function liveLine(i: LiveInput, now = new Date()): LiveLine {
  if (i.calls === null) {
    return {
      state: 'unknown',
      text: 'Calls to this server could not be read, so nothing is shown here when one arrives.',
    };
  }
  const fresh = i.calls - i.before;
  if (fresh > 0) {
    const at = i.arrivedAt ?? now;
    return {
      state: 'works',
      text: `${i.before ? 'New call' : 'First call'} arrived at ${clock(at)}${i.last ? `, as ${i.last.name}` : ''}.`,
    };
  }
  if (i.expecting) {
    return {
      state: 'waiting',
      text: `Waiting for ${i.before ? 'a new' : 'the first'} call from ${i.client}.`,
    };
  }
  if (!i.calls) return { state: 'none', text: noClient(i.tested, now) };
  return {
    state: 'works',
    text: i.last
      ? `Last call ${inText(i.last.at, now)}, as ${i.last.name}.`
      : `${i.calls} ${i.calls === 1 ? 'call' : 'calls'} in the last 30 days.`,
  };
}

export interface ToolActivity {
  name: string;
  calls: number;
  failed: number;
}

/** Calls per tool, most used first, without those of the console. */
export function toolActivity(
  usage: McpUsage | null,
  errors: McpUsage | null,
  console: McpUsage | null
): ToolActivity[] {
  const count = (report: McpUsage | null) =>
    new Map(
      (report?.by_tool ?? []).map(r => [r.tool_name ?? '', Number(r.requests)])
    );
  const [all, failed, own] = [usage, errors, console].map(count);
  return [...all]
    .filter(([name]) => !!name)
    .map(([name, calls]) => {
      const left = calls - (own.get(name) ?? 0);
      return {
        name,
        calls: left,
        failed: Math.min(failed.get(name) ?? 0, left),
      };
    })
    .filter(t => t.calls > 0)
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

export interface CallerActivity {
  roleId: number | null;
  name: string;
  /** Names of its keys, or of the program that signed in. */
  through: string;
  calls: number;
  refused: number;
  last: Date | null;
}

/** Newest first; whoever has no date comes last. */
export function newestFirst(rows: CallerActivity[]): CallerActivity[] {
  return [...rows].sort(
    (a, b) =>
      (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0) || b.calls - a.calls
  );
}
