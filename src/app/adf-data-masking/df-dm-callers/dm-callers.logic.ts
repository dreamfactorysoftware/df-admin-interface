import {
  Gets,
  ValuesCaller,
  Who,
  columnId,
} from 'src/app/shared/access/real-values';
import { getsReal, stateOf } from 'src/app/shared/access/values-state';
import { MaskedColumn } from '../data-masking.types';

/** A column of personal data in the row of a caller. */
export interface CallerColumn {
  id: string;
  service: string;
  table: string;
  column: string;
  gets: Gets;
  /** What it comes as when it is masked. */
  format: MaskedColumn['format'];
  example: string | null;
}

export interface CallerRow {
  id: string;
  who: Who;
  caller: ValuesCaller;
  columns: CallerColumn[];
  /** AI in the name of an administrator, where it gets just the same. */
  ai?: CallerRow;
}

export function whoOf({ kind, id }: ValuesCaller): Who {
  switch (kind) {
    case 'key':
      return { key: +id };
    case 'agent':
      return { agent: id };
    case 'person': {
      const [person, role] = id.split(':');
      return { person: +person, role: +role };
    }
    default:
      return { admin: null, ai: kind === 'agent_as_admin' };
  }
}

/** Those that get personal data as it is stored come first, then the rest
 *  that can read some; `quiet` are the ones it makes no difference for now. */
export function callerRows(
  callers: ValuesCaller[],
  columns: Map<string, MaskedColumn>,
  service?: string
): { reading: CallerRow[]; quiet: CallerRow[] } {
  const reading: CallerRow[] = [];
  const quiet: CallerRow[] = [];
  for (const caller of callers) {
    const row: CallerRow = {
      id: `${caller.kind}:${caller.id}`,
      who: whoOf(caller),
      caller,
      columns: caller.reads.flatMap(({ service, table, columns: read }) =>
        read.map(({ name, gets, format, example }) => {
          const id = `${service}.${table}.${name}`;
          const known = columns.get(id);
          return {
            id,
            service,
            table,
            column: name,
            gets,
            format: (format as MaskedColumn['format']) ?? known?.format ?? null,
            example: example ?? known?.example ?? null,
          };
        })
      ),
    };
    (stateOf(caller, service).state !== 'none' ? reading : quiet).push(row);
  }
  // What can be changed for an app or an agent comes before the administrators.
  const real = ({ caller }: CallerRow) =>
    (getsReal(caller, service) ? 0 : 3) +
    (caller.kind === 'admins' ? 1 : caller.kind === 'agent_as_admin' ? 2 : 0);
  reading.sort((a, b) => real(a) - real(b));
  return { reading: joined(reading), quiet: joined(quiet) };
}

/** Administrators and AI signed in as one are one row while they get the same. */
function joined(rows: CallerRow[]): CallerRow[] {
  const of = (kind: ValuesCaller['kind']) =>
    rows.find(({ caller }) => caller.kind === kind);
  const [admins, ai] = [of('admins'), of('agent_as_admin')];
  if (!admins || !ai || said(admins) !== said(ai)) return rows;
  return rows
    .filter(row => row !== ai)
    .map(row => (row === admins ? { ...row, ai } : row));
}

const said = ({ caller, columns }: CallerRow): string =>
  JSON.stringify([
    caller.values,
    caller.active,
    !!caller.fixed,
    !!caller.exceptRestricted,
    caller.exceptions?.map(e => `${columnId(e)}=${e.values}`).sort() ?? [],
    caller.peopleReal?.map(({ name }) => name).sort() ?? [],
    columns.map(({ id, gets }) => `${id}=${gets}`).sort(),
  ]);
