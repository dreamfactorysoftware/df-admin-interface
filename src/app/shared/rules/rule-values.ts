import {
  columnId,
  type ColumnRef,
  type ValuesCaller,
  type Who,
} from '../access/real-values';
import type { AdminsGet, CallerState, ToCheck } from '../access/values-state';
import { wayOf, type Got } from '../access/what-arrives';
import type { Kind, Style, Values, Yes } from './rules.types';

/** An answer that keeps values covered is kept as well, and is no reason for
 *  real ones. An older server keeps no other answer than real. */
export const givesReal = ({ answer = 'real' }: { answer?: string }): boolean =>
  answer === 'real';

/** What masking says about everybody, by an id such as role:4. */
export interface ValuesBook {
  /** Null where nothing is known of them. */
  of(
    who: string,
    service: string,
    table: string | null
  ): Omit<Values, 'yes' | 'reasons'> | null;
  /** Equal for whom everything arrives the same way. */
  digest(who: string): string;
  /** Whether AI sessions of a role get other values than its keys. */
  aiDiffers(role: number): boolean;
  /** Reasons that somebody gave; null where the server keeps none. */
  yes(who: string, service: string): Yes[] | null;
  /** One caller can get a column otherwise than the others, also where nobody
   *  has decided what it is. */
  decides?: boolean;
  /** Kinds of personal data in a table; empty where none is known. */
  kinds(service: string, table: string): Kind[];
  /** Columns with personal data, and those nobody has decided about. */
  columns?(service: string, table: string): KnownColumn[];
  api(service: string): ApiValues | null;
  /** Columns that are held back from somebody until it is decided what they
   *  are. Missing where a server does not say. */
  waits?(service: string): Array<{ who: string; column: ColumnRef }>;
  /** Columns nobody has decided about: those that reach somebody, and the
   *  others. Of an API, or of one of its tables. */
  toCheck(service: string, table?: string): ToCheck;
  /** What administrators and AI in their name get of a table, an API or
   *  everything. Null: no personal data there; undefined: not known. */
  admins(service?: string, table?: string): AdminsGet | null | undefined;
}

export interface KnownColumn {
  column: string;
  /** Null: nobody has decided whether it is personal. */
  kind: Kind | null;
  /** Not personal either: it is listed because somebody does not get it. */
  settled?: boolean;
  /** Held back it comes as another number, not as nothing. */
  number?: true;
  /** How it arrives; null: that caller does not read it. */
  gets(who: string): Got | null;
}

export interface ApiValues {
  /** Who decides about it, by name, each with a deputy. */
  deciders: Array<{ name: string; deputy: string | null }>;
  /** Columns that nobody has decided about, whomever they reach. Pages count
   *  with `toCheck`. */
  waiting: number;
  /** Questions without an answer. */
  asked: number;
  /** False: masking does not cover this API at all. */
  covered: boolean;
  /** Whether anybody has searched it for personal data; missing where the
   *  server does not say. */
  looked?: boolean;
}

/** Columns of which nothing arrives for this caller, so they are not among the
 *  covered ones. */
export const emptyFor = (caller?: ValuesCaller | null): ReadonlySet<string> =>
  new Set(
    (caller?.reads ?? []).flatMap(({ service, table, columns }) =>
      columns
        .filter(one => wayOf(one) === 'nothing')
        .map(({ name }) => columnId({ service, table, column: name }))
    )
  );

/** The kinds and columns behind the state that `values-state.ts` found. */
export function valuesOf(
  state: CallerState,
  about: (column: ColumnRef) => { kind: Kind; style?: Style } | undefined,
  held: ColumnRef[] = [],
  left: ColumnRef[] = []
): Omit<Values, 'yes' | 'reasons' | 'shownToYou'> {
  const plain = ({ table, column }: ColumnRef) => ({ table, column });
  const covered = new Map<Kind, Style>();
  const real = new Set<Kind>();
  for (const column of state.real) {
    const known = about(column);
    if (known) real.add(known.kind);
  }
  for (const column of state.masked) {
    const known = about(column);
    if (known && !covered.has(known.kind)) {
      covered.set(known.kind, known.style ?? null);
    }
  }
  return {
    real: [...real],
    covered: [...covered].map(([kind, style]) => ({ kind, style })),
    open: state.check.map(plain),
    held: held.map(plain),
    left: left.map(plain),
  };
}

/** An id such as role:4:ai, as the list of callers asks for it. */
export function whoIs(who: string): Who {
  const [, role, ai] = who.split(':');
  return { role: +role, ...(ai && { ai: true }) };
}
