import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import type { RecordColumn } from './one-record';
import { STAND_INS } from './personal-data';
import type { ColumnValues, Values } from './real-values';
import type { Said } from '../rehearsal/rehearsal.logic';

/** A column as a scan lists it, with what it points to. */
export interface Keyed {
  service?: string;
  table: string;
  column: string;
  key?: { kind: string; ref: string | null } | null;
  /** Ids of columns that name the same record. */
  alike?: { with: string[] } | null;
}

/** Column as "table.column" -> what it gets, where somebody chose. */
export type Picks = ReadonlyMap<string, Values>;

/** "table.column" -> the keys of other tables that name the same record. */
export function linkedKeys(columns: Keyed[]): Map<string, string[]> {
  const groups = new Map<string, Set<string>>();
  for (const { service, table, column, key, alike } of columns) {
    const own = `${table}.${column}`;
    const same = (alike?.with ?? []).map(id =>
      service && id.startsWith(`${service}.`)
        ? id.slice(service.length + 1)
        : id
    );
    for (const other of key?.ref ? [key.ref, ...same] : same) {
      const group = new Set([
        ...(groups.get(own) ?? [own]),
        ...(groups.get(other) ?? [other]),
      ]);
      group.forEach(id => groups.set(id, group));
    }
  }
  return new Map(
    [...groups].map(([id, group]) => [id, [...group].filter(o => o !== id)])
  );
}

/** A choice counts for all keys that name the same record, so that they still
 *  match each other. */
export function withPick(
  picks: Picks,
  id: string,
  values: Values,
  linked: Map<string, string[]>
): Map<string, Values> {
  const next = new Map(picks);
  for (const one of [id, ...(linked.get(id) ?? [])]) next.set(one, values);
  return next;
}

/** A column as it comes: masked in a form, or null for as it is stored. */
export type Comes = ReadonlyMap<string, MaskFormat | null>;

/** "table.column" -> the keys it no longer matches. One line for each record
 *  that they name, beside the first of them. */
export function apartIn(
  comes: Comes,
  linked: Map<string, string[]>
): Map<string, string> {
  const apart = new Map<string, string>();
  const seen = new Set<string>();
  for (const [id, format] of comes) {
    if (seen.has(id)) continue;
    const others = (linked.get(id) ?? []).filter(other => comes.has(other));
    [id, ...others].forEach(one => seen.add(one));
    const lost = others.filter(other => {
      const form = comes.get(other);
      return form !== format || (form !== null && !STAND_INS.includes(form));
    });
    if (lost.length) apart.set(id, lost.join(', '));
  }
  return apart;
}

/** The forms with which a key matches the others again. */
export function mended(
  forms: ReadonlyMap<string, MaskFormat>,
  id: string,
  linked: Map<string, string[]>,
  known: (id: string) => RecordColumn | undefined
): Map<string, MaskFormat> {
  const next = new Map(forms);
  for (const one of [id, ...(linked.get(id) ?? [])]) {
    next.delete(one);
    const column = known(one);
    if (!column?.format || STAND_INS.includes(column.format)) continue;
    const stand = column.formats?.find(f => STAND_INS.includes(f.format));
    if (stand) next.set(one, stand.format);
  }
  return next;
}

/** What is said beside a column that takes others along. */
export function linkNotes(
  picks: Picks,
  linked: Map<string, string[]>,
  reads: (id: string) => boolean
): Map<string, Said[]> {
  const notes = new Map<string, Said[]>();
  for (const id of picks.keys()) {
    const columns = (linked.get(id) ?? []).filter(reads).join(', ');
    if (columns) {
      notes.set(id, [{ key: 'alike', params: { columns } }]);
    }
  }
  return notes;
}

const tableOf = (id: string) => id.slice(0, id.lastIndexOf('.'));

/** The picks for the server; what it gets in general anyway is no exception. */
export const pickedColumns = (
  service: string,
  picks: Iterable<readonly [string, Values]>,
  general: Values
): ColumnValues[] =>
  [...picks].map(([id, values]) => ({
    service,
    table: tableOf(id),
    column: id.slice(id.lastIndexOf('.') + 1),
    values: values === general ? null : values,
  }));
