import { costsPerUse } from '../rules/charged';
import type { RuleBook } from '../rules/rule-book';
import type { Api } from '../rules/rules.types';

export interface Place {
  api: Api;
  table: string;
}

/** The tables of the databases that are on, for one caller. */
export interface Places {
  reads: Place[];
  /** Not read, of the APIs from which it reads something. */
  not: Place[];
  /** Not read, of all the others. */
  elsewhere: Place[];
}

/** What is personal stands first: whether that holds matters most. */
export function sensitiveFirst(
  book: Pick<RuleBook, 'closed' | 'kinds'>,
  places: readonly Place[]
): Place[] {
  const weight = ({ api, table }: Place) =>
    (book.closed(api, table) ? 100 : 0) + book.kinds(api, table).length;
  return [...places].sort((a, b) => weight(b) - weight(a));
}

/** Holds something that not everybody should read. */
export const isSensitive = (
  book: Pick<RuleBook, 'closed' | 'kinds'>,
  { api, table }: Place
): boolean => book.closed(api, table) || !!book.kinds(api, table).length;

/** Out of the rules. Tables of a database that nobody has listed are missing. */
export function placesOf(book: RuleBook, who: string): Places {
  const found: Places = { reads: [], not: [], elsewhere: [] };
  for (const api of book.apis) {
    if (api.kind !== 'tables' || !api.on) continue;
    const some = !!book.rule(who, api)?.span?.counts.read;
    for (const table of book.tables(api).names) {
      const reads = !!book.rule(who, api, table)?.verbs.includes('read');
      found[reads ? 'reads' : some ? 'not' : 'elsewhere'].push({ api, table });
    }
  }
  return {
    reads: sensitiveFirst(book, found.reads),
    not: sensitiveFirst(book, found.not),
    elsewhere: sensitiveFirst(book, found.elsewhere),
  };
}

/** Which of the tables it reads it may change as well, and the first one of the
 *  others: the place to try that writing is refused. Never where it would be
 *  let in, and never where a call can cost money. */
export function writesOf(
  book: Pick<RuleBook, 'rule'>,
  who: string,
  reads: readonly Place[]
): { may: Place[]; refused: Place | null } {
  const writes = ({ api, table }: Place) =>
    !!book.rule(who, api, table)?.verbs.some(verb => verb !== 'read');
  return {
    may: reads.filter(writes),
    refused:
      reads.find(place => !writes(place) && !costsPerUse(place.api)) ?? null,
  };
}
