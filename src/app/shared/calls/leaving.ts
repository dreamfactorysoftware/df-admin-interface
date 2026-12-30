import { Classified, RealValues, Who, columnsFor } from '../access/real-values';
import {
  ScannedColumn,
  looksPersonal,
  personalByScan,
} from '../access/personal-data';

export type Scanned = ScannedColumn & Omit<Classified, 'name'>;

/** The personal columns of one table, by how a role would get them. */
export interface Leaving {
  clear: string[];
  masked: string[];
  /** Personal, but how they go out could not be read. */
  unsure: string[];
  /** `names`: no scan has seen the table, the names had to do. */
  source: 'scan' | 'names' | 'nothing';
}

/**
 * What somebody gets once they may read a table. Columns that wait for a
 * decision are masked like the others. `scan` and `values` are null when they
 * could not be read, `columns` when nobody knows the names.
 */
export function leaving(
  service: string,
  table: string,
  who: Who,
  scan: Scanned[] | null,
  values: RealValues | null,
  columns: string[] | null
): Leaving {
  const seen = scan && personalByScan(scan).get(table);
  if (!seen) {
    return {
      clear: (columns ?? []).filter(looksPersonal),
      masked: [],
      unsure: [],
      source: columns ? 'names' : 'nothing',
    };
  }
  const got = columnsFor(
    values,
    who,
    service,
    table,
    seen.map(name => ({
      ...scan.find(c => c.table === table && c.column === name),
      name,
    }))
  );
  const that = (gets?: 'real' | 'masked') =>
    seen.filter(name => got.get(name) === gets);
  return {
    clear: that('real'),
    masked: that('masked'),
    unsure: that(undefined),
    source: 'scan',
  };
}

/** The same table once it goes out masked; `unsure` where no scan saw it. */
export const onceMasked = (found: Leaving): Leaving =>
  found.source === 'scan'
    ? {
        ...found,
        clear: [],
        masked: [...found.clear, ...found.masked, ...found.unsure],
        unsure: [],
      }
    : found;

export const and = (names: string[]) =>
  names.length < 2
    ? names.join()
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function leavingWords(
  { clear, masked, unsure, source }: Leaving,
  table: string
): string {
  if (source === 'nothing') {
    return `Whether ${table} holds personal data is not known.`;
  }
  if (!clear.length && !masked.length && !unsure.length) {
    return source === 'scan'
      ? `The last scan found no personal data in ${table}.`
      : `${table} was not scanned. No column name looks like personal data.`;
  }
  return [
    clear.length && `${and(clear)} would go out as stored.`,
    masked.length && `${and(masked)} would go out covered.`,
    unsure.length &&
      `${and(unsure)} would go out; whether covered could not be read.`,
    source === 'names' && `Judged by column names: ${table} was not scanned.`,
  ]
    .filter(Boolean)
    .join(' ');
}
