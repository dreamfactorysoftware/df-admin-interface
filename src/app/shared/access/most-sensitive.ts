import { CLASSES } from 'src/app/adf-data-masking/data-masking.catalog';

export interface SensitiveTable {
  name: string;
  /** Its personal columns, by name. */
  personal: string[];
  scan: Array<{ class?: string | null; verdict?: string }>;
}

/** Without a scan the name has to do. */
const BY_NAME = /ssn|social|passport|tax|iban|card|account|diagnos/i;

/** 0 for the kind of data that is protected most, such as a national id. */
function rankOf({ name, personal, scan }: SensitiveTable): number {
  const kinds = scan
    .filter(({ verdict }) => verdict !== 'clear')
    .map(found => CLASSES.findIndex(({ id }) => id === found.class))
    .filter(at => at >= 0);
  if (kinds.length) return Math.min(...kinds);
  if (!personal.length) return Infinity;
  return [name, ...personal].some(text => BY_NAME.test(text))
    ? 0
    : CLASSES.length;
}

/** The table whose refusal says most comes first. */
export const mostSensitiveFirst = <T extends SensitiveTable>(
  tables: T[]
): T[] =>
  tables
    .map(table => ({ table, rank: rankOf(table) }))
    .sort(
      (a, b) =>
        (a.rank === b.rank ? 0 : a.rank - b.rank) ||
        b.table.personal.length - a.table.personal.length
    )
    .map(({ table }) => table);
