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
}

const clock = (at: Date) =>
  at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

function when(at: Date, now: Date): string {
  return at.toDateString() === now.toDateString()
    ? `at ${clock(at)}`
    : `on ${at.toLocaleDateString([], { day: 'numeric', month: 'short' })}`;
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
  if (!i.calls) return { state: 'none', text: 'No call yet.' };
  return {
    state: 'works',
    text: i.last
      ? `Last call ${when(i.last.at, now)}, as ${i.last.name}.`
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
