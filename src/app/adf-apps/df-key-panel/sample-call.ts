import { type AccessRow, canCall } from 'src/app/shared/access/access-rule';

/** The access rows of a role, as far as a sample call needs them. */
export interface SampleGrant {
  serviceId: number | null;
  component: string | null;
  verbMask: number;
  requestorMask: number;
}

export interface SampleService {
  id: number;
  name: string;
  type: string;
  isActive?: boolean;
}

/** Services that answer a plain GET with nothing useful, or not at all. */
const POOR_EXAMPLE = /^(system|user|swagger|mcp|agents|ai_.*|.*_email)$/;

/** A path to call for a grant, and how good an example it makes (lower is
 *  better): rows of a table, then a list of tables, then anything else. */
function sampleFor(component: string): { path: string; rank: number } | null {
  // `_table/claims/*` also covers `_table/claims`, `*` the service itself.
  const path = component.replace(/(^|\/)\*$/, '').replace(/\/$/, '');
  if (/[*{]/.test(path)) return null;
  if (/^_table\/[^/]+$/.test(path)) return { path: `${path}?limit=5`, rank: 0 };
  if (path === '_table') return { path, rank: 1 };
  return { path, rank: path.startsWith('_') ? 3 : 2 };
}

const POST = 2;

/** A table a key with these grants may add to, as a path below /api/v2. */
export function writeCall(
  grants: SampleGrant[],
  services: SampleService[]
): string | null {
  for (const { serviceId, component, verbMask, requestorMask } of grants) {
    const [, table] = /^_table\/([^/*{]+)/.exec(component ?? '') ?? [];
    if (!table || !(verbMask & POST) || !(requestorMask & 1)) continue;
    const service = services.find(
      ({ id, isActive }) => id === serviceId && isActive !== false
    );
    if (service) return encodeURI(`${service.name}/_table/${table}`);
  }
  return null;
}

/** The first table that these rows let somebody read and change in no way. */
export function onlyRead(
  rows: AccessRow[],
  api: string,
  tables: readonly string[]
): string | null {
  const may = (
    table: string,
    verb: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  ) => canCall(rows, api, verb, `_table/${table}`);
  return (
    tables.find(
      table =>
        may(table, 'GET') &&
        !(['POST', 'PUT', 'PATCH', 'DELETE'] as const).some(verb =>
          may(table, verb)
        )
    ) ?? null
  );
}

/** Whether these grants read in an API that is not among the services. */
export function readsUnseen(
  grants: SampleGrant[],
  services: SampleService[]
): boolean {
  return grants.some(
    ({ serviceId, verbMask, requestorMask }) =>
      (verbMask & 1) !== 0 &&
      (requestorMask & 1) !== 0 &&
      // No service on a grant means every service.
      (serviceId
        ? !services.some(({ id }) => id === serviceId)
        : !services.length)
  );
}

/** A GET a key with these grants can make, below /api/v2. Null when the role
 *  reads nothing. */
export function sampleCall(
  grants: SampleGrant[],
  services: SampleService[]
): string | null {
  let best: { call: string; rank: number } | null = null;
  for (const grant of grants) {
    // The key calls over the API, not from a script.
    if (!(grant.verbMask & 1) || !(grant.requestorMask & 1)) continue;
    const sample = sampleFor(grant.component ?? '');
    if (!sample) continue;
    for (const service of services) {
      if (service.isActive === false) continue;
      // No service on a grant means every service.
      if (grant.serviceId && grant.serviceId !== service.id) continue;
      const rank = sample.rank + (POOR_EXAMPLE.test(service.type) ? 10 : 0);
      if (best && best.rank <= rank) continue;
      best = {
        call: encodeURI([service.name, sample.path].filter(Boolean).join('/')),
        rank,
      };
    }
  }
  return best?.call ?? null;
}
