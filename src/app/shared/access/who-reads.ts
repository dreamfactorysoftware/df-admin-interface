import type {
  Reader,
  ReaderKind,
  TableReaders,
} from 'src/app/adf-data-explorer/table-readers';
import type { Sight } from './real-values';

const LISTS = {
  key: 'keys',
  agent: 'agents',
  person: 'people',
  admin: 'admins',
} as const;

/** Whether somebody reads the table, and what they get of it. Null: they do
 *  not; undefined: that could not be read. */
export function readerIn(
  readers: TableReaders,
  kind: ReaderKind,
  id: number
): Reader | null | undefined {
  const list = readers[LISTS[kind]];
  return list ? (list.find(one => one.id === id) ?? null) : undefined;
}

/** An AI agent that comes in with keys. */
export interface AgentWithKeys {
  name: string;
  keys: string[];
  /** The most it gets with one of them. */
  sight: Sight;
}

/** Agents that read it with one of these keys, or with any. One that only
 *  administrators use is not among them. */
export function agentsWithKeys(
  { agents }: Pick<TableReaders, 'agents'>,
  names?: readonly string[]
): AgentWithKeys[] {
  return (agents ?? []).flatMap(({ name, ways }) => {
    const used = ways.filter(
      way => way.by === 'key' && (!names || names.includes(way.name))
    );
    if (!used.length) return [];
    const order: Sight[] = [
      'clear',
      'partly',
      'unknown',
      'check',
      'undecided',
      'masked',
    ];
    return [
      {
        name,
        keys: used.map(way => way.name),
        sight:
          order.find(sight => used.some(way => way.sight === sight)) ?? 'none',
      },
    ];
  });
}
