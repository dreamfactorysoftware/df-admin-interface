import { AccessRow, verbsFor } from './access-rule';
import { RoleRow, forWhom } from './allow-table.logic';
import { GrantRow } from './give-access.logic';

const API = 1;
const SCRIPT = 2;

const plain = (component: string | null) =>
  (component ?? '').toLowerCase().replace(/^\/+|\/+$/g, '');

/** Paths that a component opens: what has to be allowed afterwards. */
function probesOf(component: string): string[] {
  const path = plain(component);
  if (path === '*') return ['', '_other/1'];
  return path.endsWith('/*') ? [path.replace(/\*$/, '1')] : [path];
}

/**
 * What to send so that the keys of a role get more, and lose nothing by it.
 * The closest row decides alone, so a new row takes over what the wider ones
 * allowed there. Null when that takes a person: a filter would no longer
 * apply.
 */
export function rowsToAdd(
  rows: RoleRow[],
  wanted: GrantRow[]
): Array<Record<string, unknown>> | null {
  const ids = new Set(wanted.map(({ service_id }) => service_id));
  if (
    rows.some(
      r => r.filters?.length && (r.serviceId === null || ids.has(r.serviceId))
    )
  ) {
    return null;
  }
  const masks = new Map(rows.map(row => [row, row.verbMask]));
  const added: GrantRow[] = [];
  const known = (): AccessRow[] => [
    ...rows.map(r => ({
      service: r.serviceId === null ? null : `#${r.serviceId}`,
      component: r.component,
      verbMask: masks.get(r) ?? 0,
      requestorMask: r.requestorMask ?? API | SCRIPT,
    })),
    ...added.map(r => ({
      service: `#${r.service_id}`,
      component: r.component,
      verbMask: r.verb_mask,
      requestorMask: r.requestor_mask,
    })),
  ];

  for (const want of wanted) {
    const service = `#${want.service_id}`;
    const mask = want.verb_mask;
    const path = plain(want.component);
    const own = rows.filter(
      r =>
        r.serviceId === want.service_id &&
        (r.requestorMask ?? API | SCRIPT) & API
    );
    // A row for the list alone comes before the one with its records, and
    // every row of an API before the one for all of it.
    const closer = own.filter(r => {
      const component = plain(r.component);
      return path === '*'
        ? r.verbMask > 0
        : component === path.replace(/\/\*$/, '');
    });
    for (const row of closer) {
      masks.set(row, (masks.get(row) ?? 0) | mask);
    }
    const probes = probesOf(want.component);
    const has = (caller: number) =>
      probes.reduce(
        (all, probe) => all & verbsFor(known(), service, probe, caller),
        ~0
      );
    if ((has(API) & mask) === mask) continue;
    const row = own.find(r => plain(r.component) === path);
    if (row) {
      masks.set(row, (masks.get(row) ?? 0) | mask);
      continue;
    }
    const verbMask = has(API) | mask;
    // Scripts keep what they had, unless it is the same for both.
    const same = (has(SCRIPT) | mask) === verbMask;
    added.push({
      ...want,
      verb_mask: verbMask,
      requestor_mask: same ? forWhom(rows, want.service_id) : API,
    });
  }
  return [
    ...rows
      .filter(row => masks.get(row) !== row.verbMask)
      .map(row => ({ id: row.id, verb_mask: masks.get(row) })),
    ...added.map(row => ({ ...row })),
  ];
}
