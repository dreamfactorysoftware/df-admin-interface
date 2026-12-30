import {
  RealValues,
  ValuesCaller,
  readersOf,
} from '../shared/access/real-values';
import { columnState, undecided } from './column-state';
import { MaskedColumn, ServiceTables } from './data-masking.types';

/** A column with personal data, found or still to confirm. */
export interface PersonalColumn extends MaskedColumn {
  serviceLabel: string;
}

/** Where personal data is, and who reads it. */
export interface MaskingImpact {
  /** Columns the last scan read. */
  scanned: number;
  columns: PersonalColumn[];
  databases: number;
  /** Columns nobody can say anything about yet. */
  unchecked: number;
  /** Of these, the ones the scan could not look at. */
  notChecked: number;
  /** Null while it could not be read who gets what. */
  values: RealValues | null;
  /** Working keys, agents and people that can read at least one of them. */
  readers: ValuesCaller[] | null;
  /** Columns that none of them can read. */
  unread: PersonalColumn[] | null;
}

export function personalColumns(
  columns: MaskedColumn[],
  services: ServiceTables[]
): PersonalColumn[] {
  const labels = new Map(services.map(s => [s.service, s.label]));
  return columns
    .filter(c => c.verdict !== 'clear')
    .map(c => ({ ...c, serviceLabel: labels.get(c.service) || c.service }));
}

/** "members.full_name, ssn_vault.ssn" and how many more. */
export function columnNames(columns: MaskedColumn[], max = 3): string {
  const names = columns.map(c => `${c.table}.${c.column}`);
  const more = names.length - max;
  return more > 0
    ? `${names.slice(0, max).join(', ')} +${more}`
    : names.join(', ');
}

/** Everybody but the admins, who can open every API anyway. */
export const appReaders = (values: RealValues): ValuesCaller[] =>
  readersOf(values).filter(
    ({ kind }) => kind !== 'admins' && kind !== 'agent_as_admin'
  );

export function maskingImpact(
  all: MaskedColumn[],
  services: ServiceTables[],
  values: RealValues | null
): MaskingImpact {
  const columns = personalColumns(all, services);
  const readers = values && appReaders(values);
  const read = new Set(
    readers
      ?.flatMap(({ reads }) => reads)
      .flatMap(r => r.columns.map(c => `${r.service}.${r.table}.${c.name}`))
  );
  return {
    scanned: all.length,
    columns,
    databases: new Set(columns.map(c => c.service)).size,
    unchecked: all.filter(undecided).length,
    notChecked: all.filter(c => columnState(c) === 'notChecked').length,
    values,
    readers,
    unread: readers && columns.filter(c => !read.has(c.id)),
  };
}
