/**
 * A small instance to check what every screen says about real and masked
 * values: one database with two linked tables, two keys, and an MCP server
 * that takes one of them. Everything carries the prefix, and only that is
 * removed again.
 */
export const PREFIX = 'truth_';
export const API = `${PREFIX}people`;
export const KEYS = [`${PREFIX}Front desk`, `${PREFIX}Billing`] as const;
export const SERVER = `${PREFIX}agent`;
export const LIMIT = `${PREFIX}limit`;

export interface Seeded {
  api: number;
  keys: Array<{ id: number; roleId: number; name: string; key: string }>;
  server: number;
}

export type Send = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown
) => Promise<{ status: number; body: any }>;

export const MEMBERS = Array.from({ length: 24 }, (_, i) => ({
  member_id: 4100 + i,
  full_name: ['Ana Ruiz', 'Ben Cole', 'Cara Lund', 'Dev Reed'][i % 4],
  email: `person${i}@example.com`,
  date_of_birth: `19${60 + i}-0${1 + (i % 9)}-1${i % 9}`,
  plan: ['basic', 'plus'][i % 2],
}));
export const VISITS = Array.from({ length: 24 }, (_, i) => ({
  visit_id: i + 1,
  member_id: 4100 + i,
  visit_date: `2025-0${1 + (i % 9)}-2${i % 9}`,
  room: `R${i % 4}`,
}));

export async function must(
  send: Send,
  ...[method, path, body]: Parameters<Send>
): Promise<any> {
  const answer = await send(method, path, body);
  if (answer.status >= 300) {
    throw new Error(
      `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 300)}`
    );
  }
  return answer.body;
}

export async function hasCallers(send: Send): Promise<boolean> {
  const { status, body } = await send('GET', 'system/data_masking');
  return status === 200 && !!body.features?.includes('callers');
}

/** Waits until the scan that runs has read the database. */
async function scanned(send: Send): Promise<void> {
  await must(send, 'POST', 'system/data_masking/scan', { service: API });
  for (let i = 0; i < 60; i++) {
    await new Promise(done => setTimeout(done, 1000));
    const { scan } = await must(send, 'GET', 'system/data_masking');
    if (scan.status !== 'running') return;
  }
  throw new Error('the scan did not end');
}

export async function seed(send: Send): Promise<Seeded> {
  await clean(send);
  const made = async (path: string, record: object) =>
    (await must(send, 'POST', path, { resource: [record] })).resource[0]
      .id as number;
  const api = await made('system/service', {
    name: API,
    label: API,
    type: 'sqlite',
    is_active: true,
    config: { database: `${API}.sqlite` },
  });
  const field = (name: string, type: string, more = {}) => ({
    name,
    type,
    allow_null: true,
    ...more,
  });
  const tables = [
    {
      name: 'members',
      field: [
        field('member_id', 'integer', {
          is_primary_key: true,
          allow_null: false,
        }),
        field('full_name', 'string'),
        field('email', 'string'),
        field('date_of_birth', 'date'),
        field('plan', 'string'),
      ],
    },
    {
      name: 'visits',
      field: [
        field('visit_id', 'integer', {
          is_primary_key: true,
          allow_null: false,
        }),
        field('member_id', 'integer', {
          is_foreign_key: true,
          ref_table: 'members',
          ref_field: 'member_id',
        }),
        field('visit_date', 'date'),
        field('room', 'string'),
      ],
    },
  ];
  // One by one: the second refers to the first.
  for (const table of tables) {
    await must(send, 'POST', `${API}/_schema`, { resource: [table] });
  }
  await must(send, 'POST', `${API}/_table/members`, { resource: MEMBERS });
  await must(send, 'POST', `${API}/_table/visits`, { resource: VISITS });

  const server = await made('system/service', {
    name: SERVER,
    label: SERVER,
    type: 'mcp',
    is_active: true,
    config: {
      exposed_services: [API],
      allow_api_key_auth: true,
      require_role_access: true,
      allow_writes: false,
    },
  });
  const keys: Seeded['keys'] = [];
  for (const [i, name] of KEYS.entries()) {
    const read = (service_id: number, component: string, verb_mask = 1) => ({
      service_id,
      component,
      verb_mask,
      requestor_mask: 1 + 4,
      filters: [],
      filter_op: 'AND',
    });
    const roleId = await made('system/role', {
      name,
      is_active: true,
      role_service_access_by_role_id: [
        read(api, '*'),
        // The first key also comes in through the MCP server.
        ...(i ? [] : [read(server, '*', 31)]),
      ],
    });
    const id = await made('system/app', {
      name,
      type: 0,
      is_active: true,
      role_id: roleId,
    });
    const { api_key } = await must(send, 'GET', `system/app/${id}`);
    keys.push({ id, roleId, name, key: api_key });
  }
  await scanned(send);
  return { api, keys, server };
}

/** Removes what carries the prefix, and nothing else. */
export async function clean(send: Send): Promise<void> {
  for (const path of [
    'system/limit',
    'system/app',
    'system/role',
    'system/service',
  ]) {
    const { resource } = await must(send, 'GET', `${path}?fields=id,name`);
    const services = resource
      .filter(({ name }: { name: string }) => name.startsWith(PREFIX))
      // The server that offers the database goes before it.
      .sort((a: { id: number }, b: { id: number }) => b.id - a.id);
    for (const { id, name } of services) {
      if (name === API) {
        for (const table of ['visits', 'members']) {
          await send('DELETE', `${API}/_schema/${table}`);
        }
      }
      await must(send, 'DELETE', `${path}/${id}`);
    }
  }
}
