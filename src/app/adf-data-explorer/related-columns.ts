import { looksPersonal } from 'src/app/shared/access/personal-data';
import { PersonalScan, personalColumns } from './table-readers';
import type { FieldInfo, RelatedInfo } from './services/data-explorer.service';

/** A related table that can be read along with the open one. */
export interface Relation extends RelatedInfo {
  /** The table, and the column between them where one table has several. */
  label: string;
}

export interface RelatedColumn {
  name: string;
  chosen: boolean;
  personal: boolean;
  /** Nobody has decided whether it is. */
  waits: boolean;
}

/** One that was chosen, with the columns it has. */
export interface ChosenRelation {
  relation: Relation;
  /** Null until they are read. */
  columns: RelatedColumn[] | null;
  /** The table could not be looked up. */
  failed: boolean;
}

export function relationsOf(related: RelatedInfo[] = []): Relation[] {
  const times = new Map<string, number>();
  for (const { refTable } of related) {
    times.set(refTable, (times.get(refTable) ?? 0) + 1);
  }
  return related.map(one => ({
    ...one,
    label:
      (times.get(one.refTable) ?? 0) > 1
        ? `${one.refTable} (${one.name})`
        : one.refTable,
  }));
}

/** All columns but the personal ones, which somebody has to choose. */
export function columnsToChoose(
  fields: FieldInfo[],
  scan: PersonalScan | null,
  table: string
): RelatedColumn[] {
  const names = fields.map(({ name }) => name);
  const personal = new Map(
    personalColumns(scan, table, names).map(one => [
      one.name.toLowerCase(),
      one,
    ])
  );
  return names.map(name => {
    const is = personal.has(name.toLowerCase()) || looksPersonal(name);
    const waits = !!personal.get(name.toLowerCase())?.waits;
    return { name, chosen: !is, personal: is, waits };
  });
}

export const chosenOf = ({ columns }: ChosenRelation): RelatedColumn[] =>
  (columns ?? []).filter(({ chosen }) => chosen);

/** `related=visits_by_id` and `visits_by_id.fields=day,room`. A table without
 *  a chosen column is not asked for. */
export function relatedParams(
  relations: ChosenRelation[]
): Record<string, string> {
  const asked = relations.filter(one => chosenOf(one).length);
  if (!asked.length) return {};
  return {
    related: asked.map(({ relation }) => relation.name).join(','),
    ...Object.fromEntries(
      asked.map(one => [
        `${one.relation.name}.fields`,
        chosenOf(one)
          .map(({ name }) => name)
          .join(','),
      ])
    ),
  };
}

/** The values of one related column in one row: none, one, or many. */
export function relatedValue(value: unknown, column: string): unknown {
  if (Array.isArray(value)) {
    return value
      .map(row => (row as Record<string, unknown> | null)?.[column])
      .map(one =>
        one === null || one === undefined
          ? 'NULL'
          : typeof one === 'object'
            ? JSON.stringify(one)
            : String(one)
      )
      .join(', ');
  }
  // No related record is not the same as one with an empty column.
  if (!value || typeof value !== 'object') return '';
  return (value as Record<string, unknown>)[column] ?? null;
}
