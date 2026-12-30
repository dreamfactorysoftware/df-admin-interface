import { VERB, Verb, verbsFor } from 'src/app/shared/access/access-rule';
import { RoleServiceAccessType } from 'src/app/shared/types/roles';
import { RoleRow, plainPath } from './role-rows';

type SavedRow = Pick<
  RoleServiceAccessType,
  'id' | 'component' | 'verbMask' | 'requestorMask' | 'filters' | 'filterOp'
> & { serviceId: number | null };

/** What the server says about a role's rights; the rest of it stays. */
export interface SavedRights {
  isActive: boolean;
  roleServiceAccessByRoleId: SavedRow[];
}

const content = (row: SavedRow) =>
  JSON.stringify([
    row.serviceId ?? null,
    row.component ?? '',
    row.verbMask,
    row.requestorMask,
    row.filters ?? [],
    row.filters?.length ? (row.filterOp ?? 'AND').toUpperCase() : '',
  ]);

/** Whether two states of a role allow the same, row by row. */
export const sameRights = (a: SavedRights, b: SavedRights): boolean => {
  const all = (rights: SavedRights) =>
    JSON.stringify(rights.roleServiceAccessByRoleId.map(content).sort());
  return !!a.isActive === !!b.isActive && all(a) === all(b);
};

/** What to send so that `now` allows again what `before` did: only the rows
 *  that differ. Without a role a row goes. */
export function wayBack(before: SavedRights, now: SavedRights, roleId: number) {
  const old = new Map(
    before.roleServiceAccessByRoleId.map(row => [row.id, row])
  );
  const current = new Map(
    now.roleServiceAccessByRoleId.map(row => [row.id, row])
  );
  const send = (row: SavedRow, id: number | null) => ({
    ...(id === null ? {} : { id }),
    roleId,
    serviceId: row.serviceId ?? null,
    component: row.component ?? '',
    verbMask: row.verbMask,
    requestorMask: row.requestorMask,
    filters: row.filters ?? [],
    filterOp: row.filterOp ?? 'AND',
  });
  return {
    isActive: before.isActive,
    roleServiceAccessByRoleId: [
      ...[...current.keys()]
        .filter(id => !old.has(id))
        .map(id => ({ id, roleId: null })),
      ...[...old.values()]
        .filter(row => {
          const same = current.get(row.id);
          return !same || content(same) !== content(row);
        })
        .map(row => send(row, current.has(row.id) ? row.id : null)),
    ],
  };
}

const SOME_API = '\u0000';

function toRows(
  rights: SavedRights,
  nameOf: (id: number) => string | undefined
): RoleRow[] {
  return rights.roleServiceAccessByRoleId.map(row => ({
    service: row.serviceId
      ? (nameOf(row.serviceId) ?? `#${row.serviceId}`)
      : null,
    component: row.component ?? '',
    verbMask: row.verbMask,
    requestorMask: row.requestorMask,
    filtered: !!row.filters?.length,
  }));
}

/** One path that a row covers and hardly any other row names. */
const inside = (component: string | null) =>
  plainPath(component).replace('*', '\u0000');

const nameOfRow = (service: string | null, component: string | null) =>
  [service, component || '/'].filter(Boolean).join(' ');

/**
 * What `before` allows and `now` does not: "claims _table/members/*: GET".
 * Empty when going back opens nothing.
 */
export function opensAgain(
  before: SavedRights,
  now: SavedRights,
  nameOf: (id: number) => string | undefined
): string[] {
  if (!before.isActive) return [];
  const old = toRows(before, nameOf);
  const current = now.isActive ? toRows(now, nameOf) : [];
  const services = new Set([...old, ...current].map(row => row.service));
  const found = new Map<string, number>();
  for (const service of services) {
    const api = service ?? SOME_API;
    for (const row of [...old, ...current]) {
      if (row.service && row.service !== service) continue;
      for (const caller of [1, 2, 4]) {
        for (const path of [
          inside(row.component),
          plainPath(row.component).replace(/\/?\*$/, ''),
        ]) {
          const mask =
            verbsFor(old, api, path, caller) &
            ~verbsFor(current, api, path, caller);
          if (!mask) continue;
          const name = nameOfRow(service, row.component);
          found.set(name, (found.get(name) ?? 0) | mask);
        }
      }
    }
  }
  const opened = [...found].map(
    ([name, mask]) =>
      `${name}: ${(Object.keys(VERB) as Verb[])
        .filter(verb => mask & VERB[verb])
        .join(', ')}`
  );
  // A filter set by the save goes again, and with it other records.
  const same = new Set(before.roleServiceAccessByRoleId.map(content));
  const filters = now.roleServiceAccessByRoleId
    .map((saved, i) => ({ saved, row: current[i] }))
    .filter(
      ({ saved, row }) =>
        row?.filtered &&
        !same.has(content(saved)) &&
        verbsFor(old, row.service ?? SOME_API, inside(row.component), 7) &
          row.verbMask
    )
    .map(({ row }) => `${nameOfRow(row.service, row.component)}: all records`);
  return [...opened, ...filters];
}
