import { inText } from '../calls/when';

/** A text key at the root of the translations, with what goes into it. */
export interface Said {
  key: string;
  params: Record<string, unknown>;
}

/** Reads of personal data, and how far back the record of them goes. */
export interface ReadPeriod {
  /** Reads whose columns are on record; null: the log does not tell the calls
   *  of this caller apart. */
  reads: number | null;
  /** Reads of the same tables whose columns are not on record. */
  notKnown: number;
  /** All of those came before `since`. */
  earlier?: boolean;
  /** Only administrators made them. */
  byAdmins?: boolean;
  /** From when on columns are on record; null: not told. */
  since: Date | null;
  /** How far back the numbers go. */
  days: number;
}

const DAY_MS = 86_400_000;
const one = (key: string, n: number) => (n === 1 ? `${key}One` : key);

/**
 * "16 calls since today 01:22." and "94 earlier calls: columns not known."
 * Never a longer time than the record has. `when` writes the time, for texts
 * that are read on another day.
 */
export function readPeriod(
  { reads, notKnown, earlier, byAdmins, since, days }: ReadPeriod,
  when: (date: Date) => string = inText,
  now = Date.now()
): { known: Said; notKnown: Said | null } {
  if (reads === null) {
    return { known: { key: 'readPeriod.notTold', params: {} }, notKnown: null };
  }
  const number = (n: number) => n.toLocaleString('en-US');
  const shorter = !!since && since.getTime() > now - days * DAY_MS;
  const kind = reads ? one(shorter ? 'since' : 'days', reads) : '';
  return {
    known: {
      key: `readPeriod.${kind || (shorter ? 'noneSince' : 'noneDays')}`,
      params: {
        count: number(reads),
        ...(shorter ? { when: when(since) } : { days }),
      },
    },
    notKnown: notKnown
      ? {
          key: `readPeriod.${one(
            `${shorter && earlier ? 'earlier' : 'more'}${byAdmins ? 'Admins' : ''}`,
            notKnown
          )}`,
          params: { count: number(notKnown) },
        }
      : null,
  };
}
