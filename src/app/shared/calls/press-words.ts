import type { Change } from '../news/news.types';
import type { LoggedChange, Page, Press } from './calls.types';
import {
  KINDS,
  Names,
  andList,
  changeLines,
  changeLink,
  changeTitle,
} from './change-words';
import { inText } from './when';

/** What a press was about, before what came with it. */
const FIRST = ['key', 'role', 'api', 'mcp', 'agent', 'user', 'admin'];
const rank = ({ type, name }: LoggedChange) => {
  const at = FIRST.indexOf(type);
  return at >= 0
    ? at
    : // A column says more than the settings it is kept in.
      FIRST.length + (type === 'masking' ? (name.includes('.') ? 1 : 2) : 0);
};

/** The entries, the one the press was about first. What was made and set
 *  further in one press was made. */
export const inOrder = (entries: LoggedChange[]): LoggedChange[] => {
  const later = (one: LoggedChange) =>
    one.action === 'changed' &&
    entries.some(
      ({ type, recordId, action }) =>
        action === 'created' && type === one.type && recordId === one.recordId
    )
      ? 1
      : 0;
  return [...entries].sort(
    (a, b) => rank(a) - rank(b) || later(a) - later(b) || b.id - a.id
  );
};

export interface PressWords {
  title: string;
  name: string;
  link: string | null;
  details: string[];
}

/** One press in words, however many records it touched. */
export function pressWords(press: Press, names?: Names): PressWords {
  const [first, ...others] = inOrder(press.entries);
  const { type, action } = first;
  // Why, which not every step of it has.
  const note = press.entries.find(entry => entry.note)?.note;
  const same = press.entries.filter(
    entry => entry.action === action && rank(entry) === rank(first)
  );
  const called = [...new Set(same.map(({ name }) => name))];
  const isColumn = type === 'masking' && first.name.includes('.');
  // Several of the same kind: none of them is more than the others.
  if (called.length > 1 && press.entries.every(entry => entry.type === type)) {
    const lines = press.entries.flatMap(entry =>
      changeLines(entry, names).map(line =>
        type === 'masking' ? line : `${entry.name}: ${line}`
      )
    );
    const kind = KINDS[type]?.many ?? type;
    return {
      title: isColumn
        ? `Changed masking of ${called.length} columns:`
        : `${changeTitle(first).split(' ')[0]} ${called.length} ${kind}:`,
      name: andList(called),
      link: null,
      details: [...new Set(lines)],
    };
  }
  return {
    title: isColumn
      ? 'Changed masking of'
      : first.name === 'Data masking'
        ? 'Changed'
        : changeTitle(first),
    name: first.name,
    link: changeLink(first),
    details: [
      ...new Set([
        ...changeLines({ ...first, note: first.note ?? note }, names),
        ...others.flatMap(entry => {
          const lines = changeLines({ ...entry, note: null }, names);
          if (entry.type === 'masking') return lines;
          const title = `${changeTitle(entry)} ${entry.name}`;
          return [lines.length ? `${title}: ${lines.join('. ')}` : title];
        }),
      ]),
    ],
  };
}

/** "Undone today 07:02 by you" */
export function undoneWords(
  { undone }: Press,
  me?: number,
  several = false
): string {
  if (!undone) return '';
  const { actor } = undone;
  const by =
    me && undone.actorId === me
      ? several && actor
        ? `${actor} (you)`
        : 'you'
      : actor;
  const why = undone.note ? `: “${undone.note}”` : '';
  return `Undone ${inText(undone.at)}${by ? ` by ${by}` : ''}${why}`;
}

const ORIGINS: Record<string, string> = {
  interface: 'Interface',
  api: 'API',
  command_line: 'Command line',
  scan: 'Scan',
  ai_client: 'AI client',
  link: 'Link',
  sample_data: 'Sample data',
  setup: 'First setup',
  others_covered: 'All others covered',
};
/** Where it was done; empty where that was not recorded. */
export const originWords = (origin?: string | null): string =>
  ORIGINS[origin ?? ''] ?? '';

/** Why there is no Undo; empty where nothing is to be said. */
export function whyNot({ undo, entries, undone }: Press): string {
  if (undone || !undo || undo.possible) return '';
  switch (undo.reason) {
    case 'changed_since':
      return 'Cannot be undone here, it was changed again since.';
    case 'gone':
      return 'Cannot be undone, it no longer exists.';
    case 'in_use':
      return 'Cannot be undone, something else uses it now.';
    case 'cost_not_acknowledged':
      return 'Cannot be undone here. Rows that cost money are switched on at their API, where the cost is confirmed.';
    case 'not_kept':
      return entries.some(({ action }) => action === 'deleted')
        ? 'Cannot be undone, deleted records are not kept.'
        : 'Cannot be undone here.';
    default:
      return '';
  }
}

/** "This also deletes the key Partner and the role Partner." */
export function removesWords({ undo }: Press): string {
  const all = (undo?.removes ?? []).map(
    ({ type, name }) => `the ${KINDS[type]?.one ?? type} ${name}`
  );
  return all.length ? `This deletes ${andList(all)}.` : '';
}

/**
 * An undo is not news beside the change it took back, which says so itself.
 * It stays where that one is not in the list, or was not taken back as a whole.
 */
export function withoutUndos(all: Press[]): Press[] {
  const undone = new Map(
    all.flatMap(({ entries, undone: by }) =>
      by ? entries.map(({ id }) => [id, by.id] as const) : []
    )
  );
  return all.filter(({ undoes, entries }) => {
    const by = undoes ? undone.get(undoes) : undefined;
    // Without a number several entries took it back together.
    return !(by === null || entries.some(({ id }) => id === by));
  });
}

/** A name, and the order in which it is named: 0 whoever asks, 1 other people,
 *  2 scans, 3 programs. */
type Maker = [name: string, order: number];

/** Everybody once. */
const inTurn = (makers: Array<Maker | null>): string[] =>
  [...new Map(makers.flatMap(maker => (maker ? [maker] : [])))]
    .sort(([, a], [, b]) => a - b)
    .map(([name]) => name);

/** Who made a change, for a line that names everybody once: a person by one
 *  name, however it was done, and a scan or a program that did it on its own. */
function makerOf(
  { actor, actorId, via, type, origin, client }: LoggedChange,
  me?: number
): Maker | null {
  if (origin === 'ai_client') return [client || 'an AI client', 3];
  if (origin === 'others_covered' && !actor) return ['the server', 3];
  const nobody = !actor || actor === 'System';
  if (via === 'scan' || (type === 'masking' && nobody && !via)) {
    return ['a scan', 2];
  }
  if (me && actorId === me) return ['You', 0];
  if (actor) return [actor, 1];
  if (via === 'link') return ['somebody with the link', 1];
  if (!via) return null;
  return [via === 'console' ? 'the command line' : `the key ${via}`, 3];
}

interface Made {
  n: number;
  more: boolean;
  who: string[];
}

/** How many lines the list of changes has for these, and who made them:
 *  whoever asks first, then other people, scans and programs. */
export function madeBy({ rows, before }: Page<Press>, me?: number): Made {
  const lines = withoutUndos(rows);
  return {
    n: lines.length,
    more: before !== null,
    who: inTurn(
      lines.map(press => {
        const [change] = inOrder(press.entries);
        return makerOf({ ...change, ...press }, me);
      })
    ),
  };
}

/** The same from other records, where the server has no list of changes. They
 *  know a person by the email address. */
export function madeByRecords(
  rows: Array<Pick<Change, 'by' | 'count'>>,
  me?: string
): Made {
  return {
    n: rows.reduce((sum, { count }) => sum + count, 0),
    more: false,
    who: inTurn(
      rows.map(({ by }) => {
        if (!by) return null;
        if (by.ref === me) return ['You', 0];
        return [by.name, by.ref.startsWith('api:') ? 3 : 1];
      })
    ),
  };
}
