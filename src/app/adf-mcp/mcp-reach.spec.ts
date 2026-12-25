import { AccessRow } from '../shared/access/access-rule';
import { McpBackendService, parseMcpConfig } from './mcp-effective';
import {
  ADMIN_ROWS,
  reachOf,
  reachSentence,
  rowsThroughServer,
  toAccessRows,
} from './mcp-reach';

const api = (name: string, kind: 'db' | 'file' = 'db'): McpBackendService => ({
  id: name.length,
  name,
  label: name,
  kind,
  active: true,
});
const row = (
  service: string | null,
  component: string,
  verbMask: number
): AccessRow => ({ service, component, verbMask, requestorMask: 3 });
const config = (extra: Record<string, unknown> = {}) =>
  parseMcpConfig({
    tool_style: 'merged',
    allow_writes: true,
    exposed_services: ['claims'],
    ...extra,
  });
const TABLES = new Map([['claims', ['claims', 'members', 'plans']]]);

const analyst = [
  row('claims', '_table/claims', 1),
  row('claims', '_table/claims/*', 1),
  row('claims', '_table/members', 1),
  row('claims', '_schema/*', 1),
];

describe('reachOf', () => {
  it('counts the tables the role reads and only tools that can answer', () => {
    const reach = reachOf(config(), [api('claims')], analyst, TABLES);
    expect(reach.reads).toBe(2);
    expect(reach.canChange).toBe(false);
    expect(reach.apis[0].tools).toContain('get_table_data');
    expect(reach.apis[0].tools).not.toContain('create_records');
    expect(reach.apis[0].tools).not.toContain('get_stored_procedures');
    expect(reachSentence('Claude', reach)).toBe(
      `Claude can read 2 tables with ${reach.tools} tools. It cannot change anything.`
    );
  });

  it('counts the tools every server has', () => {
    const none = reachOf(config(), [], analyst, TABLES);
    // discover_services, request_access, list_apis, search, fetch
    expect(none.tools).toBe(5);
  });

  it('says what a role with more rights can change', () => {
    const reach = reachOf(config(), [api('claims')], ADMIN_ROWS, TABLES);
    expect(reach.canChange).toBe(true);
    expect(reachSentence('Cursor', reach)).toContain(
      'It can also change 3 tables and run procedures.'
    );
  });

  it('cannot change anything through a server without write tools', () => {
    const reach = reachOf(
      config({ allow_writes: false }),
      [api('claims')],
      ADMIN_ROWS,
      TABLES
    );
    expect(reach.canChange).toBe(false);
  });

  it('gives no number when the tables could not be listed', () => {
    const reach = reachOf(
      config(),
      [api('claims')],
      analyst,
      new Map([['claims', null]])
    );
    expect(reachSentence('Claude', reach)).toContain(
      'The tables of claims could not be listed.'
    );
  });

  it('says so when the role reaches none of the APIs', () => {
    const reach = reachOf(
      config(),
      [api('claims')],
      [row('lending', '*', 31)],
      TABLES
    );
    expect(reachSentence('Claude', reach)).toBe(
      'Claude can connect, but the role reaches none of these APIs.'
    );
  });

  it('reads files without counting them as tables', () => {
    const reach = reachOf(
      config(),
      [api('docs', 'file')],
      [row('docs', '*', 1)],
      new Map()
    );
    expect(reachSentence('Claude', reach)).toMatch(
      /^Claude can read the files in docs with \d+ tools\. It cannot change/
    );
  });
});

describe('rowsThroughServer', () => {
  it('keeps only reading when the write tools are off', () => {
    const rows = rowsThroughServer(
      [row('claims', '*', 31)],
      config({ allow_writes: false }),
      api('claims')
    );
    expect(rows[0].verbMask).toBe(1);
  });

  it('leaves everything to a role on a server that serves every tool', () => {
    const rows = rowsThroughServer(
      [row('claims', '*', 31)],
      config(),
      api('claims')
    );
    expect(rows[0].verbMask).toBe(31);
  });
});

it('toAccessRows names the services; a row without one means all', () => {
  const rows = toAccessRows(
    [
      { serviceId: 10, component: '*', verbMask: 1 },
      { serviceId: 99, component: '*', verbMask: 1 },
      { serviceId: 0, component: '*', verbMask: 31 },
    ],
    new Map([[10, 'claims']])
  );
  expect(rows.map(r => r.service)).toEqual(['claims', '#99', null]);
});
