import { AccessRow, VERB, canCall, verbsFor } from './access-rule';

/** An access row as the server sends it with a role. */
export interface RoleRow {
  id: number;
  /** Null for a row about every API. */
  serviceId: number | null;
  /** Null for the root of the API. */
  component: string | null;
  verbMask: number;
  requestorMask?: number;
  filters?: unknown[] | null;
}

const API = 1;
const SCRIPT = 2;

const plain = (component: string | null) =>
  (component ?? '').toLowerCase().replace(/^\/+|\/+$/g, '');

/** For whom a new row is when both get the same by it. Where the role says of
 *  this API what apps may and nothing about scripts, they stay out. */
export function forWhom(rows: readonly RoleRow[], serviceId: number): number {
  const about = rows.filter(
    r => (r.serviceId === serviceId || r.serviceId === null) && r.verbMask
  );
  const scripts = about.some(r => (r.requestorMask ?? API | SCRIPT) & SCRIPT);
  return about.length && !scripts ? API : API | SCRIPT;
}

/**
 * What to send so that the keys of a role can also read a table, and lose
 * nothing by it. The closest row decides alone, so a new row takes over what
 * the wider ones allowed there. Null when that takes a person: a filter would
 * no longer apply, or the rows still would not let the call through.
 */
export function rowsToRead(
  rows: RoleRow[],
  serviceId: number,
  service: string,
  table: string
): Array<Record<string, unknown>> | null {
  const own = rows.filter(r => r.serviceId === serviceId);
  if (
    rows.some(
      r =>
        r.filters?.length && (r.serviceId === serviceId || r.serviceId === null)
    )
  ) {
    return null;
  }
  const known: AccessRow[] = rows.map(r => ({
    service:
      r.serviceId === null
        ? null
        : r.serviceId === serviceId
          ? service
          : `#${r.serviceId}`,
    component: r.component,
    verbMask: r.verbMask,
    requestorMask: r.requestorMask ?? API | SCRIPT,
  }));
  const after = [...known];
  const changes: Array<Record<string, unknown>> = [];

  const open = (component: string, probe: string) => {
    if (canCall(after, service, 'GET', probe)) return;
    const row = own.find(
      r =>
        plain(r.component) === plain(component) &&
        (r.requestorMask ?? API | SCRIPT) & API
    );
    if (row) {
      const verbMask = row.verbMask | VERB.GET;
      changes.push({ id: row.id, verb_mask: verbMask });
      const at = rows.indexOf(row);
      after[at] = { ...after[at], verbMask };
      return;
    }
    const verbMask = verbsFor(after, service, probe, API) | VERB.GET;
    // Scripts keep what they had, unless it is the same for both.
    const scripts = verbsFor(after, service, probe, SCRIPT) | VERB.GET;
    const requestorMask = scripts === verbMask ? forWhom(rows, serviceId) : API;
    changes.push({
      service_id: serviceId,
      component,
      verb_mask: verbMask,
      requestor_mask: requestorMask,
      filters: [],
      filter_op: 'AND',
    });
    after.push({ service, component, verbMask, requestorMask });
  };

  open(`_table/${table}/*`, `_table/${table}/1`);
  // A row for the list alone comes before the one above.
  if (own.some(r => plain(r.component) === plain(`_table/${table}`))) {
    open(`_table/${table}`, `_table/${table}`);
  }
  // An agent looks at the columns before it asks for rows.
  if (own.some(r => plain(r.component) === '_spec')) {
    open(`_schema/${table}/*`, `_schema/${table}/1`);
  }
  return canCall(after, service, 'GET', `_table/${table}`) ? changes : null;
}
