import type { ValuesBook } from './rule-values';
import type { Caller, Role, Sheet } from './rules.types';

/** A role with those of its callers that get the same: AI sessions of a role
 *  sit apart where masking treats them otherwise than its keys. */
export interface Seat {
  /** role:4, or role:4:ai */
  who: string;
  role: Role;
  ai: boolean;
  callers: Caller[];
}

/** Everybody with equal rights who gets the same values. */
export interface Group {
  /** The first of its seats, so that it stays the same while rights do. */
  id: string;
  seats: Seat[];
  /** Named by its first role; `more` others have equal rights. */
  name: string;
  more: number;
  callers: Caller[];
}

/** One column of the table. */
export interface RuleColumn {
  id: string;
  /** `others`: groups that found no place of their own, or are one caller. */
  kind: 'group' | 'others';
  groups: Group[];
  pinned: boolean;
  /** Came out of a group that was opened in place. */
  opened: boolean;
}

export interface Arrangement {
  /** Ids of groups or callers, in the order somebody pinned them. */
  pinned?: readonly string[];
  /** Ids of columns that were opened in place. */
  opened?: readonly string[];
  /** Columns that fit. */
  room?: number;
  /** Whom the page is about: they stand before the others. */
  about?: ((group: Group) => boolean) | null;
}

/** From here on groups come before single callers. */
export const FEW_CALLERS = 12;
export const OTHERS = 'others';

const AI = new Set<Caller['kind']>(['agent', 'chat']);

export function seatsOf(sheet: Sheet, values: ValuesBook | null): Seat[] {
  return sheet.roles.flatMap(role => {
    const seat = (ai: boolean, callers: Caller[]): Seat => ({
      who: `role:${role.id}${ai ? ':ai' : ''}`,
      role,
      ai,
      callers,
    });
    const agents = role.callers.filter(({ kind }) => AI.has(kind));
    if (!agents.length || !values?.aiDiffers(role.id)) {
      return [seat(false, role.callers)];
    }
    const rest = role.callers.filter(({ kind }) => !AI.has(kind));
    return [...(rest.length ? [seat(false, rest)] : []), seat(true, agents)];
  });
}

const groupOf = (seats: Seat[]): Group => ({
  id: seats[0].who,
  seats,
  name: seats[0].role.name,
  more: new Set(seats.map(({ role }) => role.id)).size - 1,
  callers: seats.flatMap(({ callers }) => callers),
});

/** Equal is: the same rights and the same values. A limit does not part them;
 *  the opened sentence names it. */
export function groupsOf(seats: Seat[], values: ValuesBook | null): Group[] {
  const equal = new Map<string, Seat[]>();
  for (const seat of seats) {
    // A role that is off opens nothing, whatever its rules say.
    const key = [
      seat.role.on ? 1 : seat.who,
      seat.role.rights,
      values?.digest(seat.who) ?? '',
    ].join('\u0001');
    const same = equal.get(key);
    if (same) same.push(seat);
    else equal.set(key, [seat]);
  }
  return [...equal.values()]
    .map(groupOf)
    .sort((a, b) => +!a.callers.length - +!b.callers.length);
}

/** Whether a name from outside means this group: the group, a role, a seat, or
 *  one of its callers. */
export const isIn = (group: Group, id: string): boolean =>
  group.id === id ||
  group.seats.some(({ who }) => who === id) ||
  group.callers.some(caller => caller.id === id);

const column = (
  groups: Group[],
  more: Partial<RuleColumn> = {}
): RuleColumn => ({
  id: groups[0].id,
  kind: 'group',
  groups,
  pinned: false,
  opened: false,
  ...more,
});

/**
 * The columns: what is pinned, then groups by their size, then everybody else
 * in one. Few callers stand side by side as they are, as many as there is room
 * for.
 */
export function columnsOf(
  groups: Group[],
  { pinned = [], opened = [], room = Infinity, about }: Arrangement = {}
): RuleColumn[] {
  const callers = groups.reduce((n, group) => n + group.callers.length, 0);
  const few = callers <= FEW_CALLERS;
  const left = new Set(groups);
  const first: RuleColumn[] = [];
  for (const id of pinned) {
    const found = [...left].find(group => isIn(group, id));
    if (!found) continue;
    left.delete(found);
    first.push(column([found], { pinned: true }));
  }
  const big = [...left].filter(
    group => few || group.callers.length > 1 || about?.(group)
  );
  if (!few) big.sort((a, b) => b.callers.length - a.callers.length);
  if (about) big.sort((a, b) => +about(b) - +about(a));
  const own = big.flatMap(group =>
    opened.includes(group.id) && group.seats.length > 1
      ? group.seats.map(seat => column([groupOf([seat])], { opened: true }))
      : [column([group])]
  );
  const rest = few ? [] : [...left].filter(group => !big.includes(group));
  const single = rest.map(group => column([group], { opened: true }));
  const all = [...first, ...own];
  if (opened.includes(OTHERS)) all.push(...single);
  else if (rest.length === 1) all.push(column(rest));
  else if (rest.length) {
    all.push(column(rest, { id: OTHERS, kind: 'others' }));
  }
  if (all.length <= room) return all;
  // What does not fit goes to the others, which then need a place themselves.
  const shown = all
    .filter(({ kind }) => kind !== 'others')
    .slice(0, Math.max(0, room - 1));
  const cut = all.filter(one => !shown.includes(one));
  return [
    ...shown,
    column(
      cut.flatMap(one => one.groups),
      { id: OTHERS, kind: 'others' }
    ),
  ];
}
