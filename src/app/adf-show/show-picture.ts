import { arrivedAs, barWidth } from '../shared/access/what-arrives';
import type { Cell, Line, Picture } from '../shared/compare/compare.logic';

/** Numbers that name one person for life: where nobody gets them, the row is
 *  a black band. */
const STRICT = ['national_id', 'tax_id', 'passport_number', 'drivers_license'];
/** Between the person looking and a call without a key. */
const MOST_BETWEEN = 3;

export interface ShowCell {
  /** `covered`: arrives covered. `hidden`: arrives as stored, not shown here.
   *  `said`: a word of the scope, below `show`. */
  look: 'covered' | 'hidden' | 'text' | 'said' | 'blank';
  text: string;
  bar: number;
  /** Refused, as it should be. */
  refused?: boolean;
}

export interface ShowRow {
  field: string;
  kind: string | null;
  /** Nobody who was asked gets it, and it is worth a band. */
  band: boolean;
  cells: ShowCell[];
}

/** What one caller got of the kinds of personal data in the picture. */
export interface Got {
  /** Arrived as stored. */
  real: string[];
  /** Arrived covered, or not at all. */
  covered: string[];
}

export interface Shown {
  /** The person looking stands first, a call without a key last. */
  columns: Line[];
  rows: ShowRow[];
  /** Asked too, without a column. */
  others: Line[];
  /** The one the headline is about. */
  hero: Line | null;
}

const gotRow = ({ outcome }: Line) =>
  outcome === 'everything' || outcome === 'masked';
export const isAdminAi = ({ id }: Line): boolean => id === 'agent-admin';
/** AI: by itself, or in the line of the key it comes in with. */
export const isAi = (line: Line): boolean =>
  !isAdminAi(line) &&
  (line.kind === 'agent' ||
    (line.kind === 'key' && !!line.agents?.some(({ via }) => !!via)));

function cellFor(cell: Cell, row: number, shown: boolean): ShowCell {
  const of = (look: ShowCell['look'], text = '', bar = 0): ShowCell => ({
    look,
    text,
    bar,
  });
  switch (cell.kind) {
    case 'masked': {
      if (cell.blank) return of('said', 'nothing');
      const { as } = arrivedAs(cell.text, true);
      return as === 'part'
        ? of('text', cell.text)
        : of('covered', '', barWidth(row));
    }
    case 'stored':
      return of('hidden', '', barWidth(row));
    case 'real':
      return cell.personal && !shown
        ? of('hidden', '', barWidth(row))
        : of('text', cell.text);
    default:
      return of('said', cell.kind);
  }
}

/** What came back where no record did: said once, in the first row. */
function without(line: Line, row: number): ShowCell {
  if (row) return { look: 'blank', text: '', bar: 0 };
  return {
    look: 'said',
    text: line.outcome,
    bar: 0,
    ...(line.outcome === 'nothing' && { refused: true }),
  };
}

/** By the name of a field; personal data only. */
export function gotOf(
  line: Line,
  { fields }: Picture,
  kinds: ReadonlyMap<string, string>
): Got {
  const real = new Set<string>();
  const covered = new Set<string>();
  fields.forEach((field, i) => {
    const kind = kinds.get(field);
    if (!kind) return;
    const cell = line.cells[i];
    // An empty field says nothing about what its caller may get.
    if (cell && ['empty', 'unknown'].includes(cell.kind)) return;
    const isReal = cell?.kind === 'real';
    (isReal ? real : covered).add(kind);
  });
  const strictFirst = (all: Set<string>) =>
    [...all].sort(
      (a, b) => Number(STRICT.includes(b)) - Number(STRICT.includes(a))
    );
  return {
    real: strictFirst(real),
    covered: strictFirst(covered).filter(kind => !real.has(kind)),
  };
}

/**
 * The picture turned by a quarter: a field is a row, a caller a column.
 * `wanted`: ids of lines the page was opened for.
 */
export function shownOf(
  picture: Picture,
  kinds: ReadonlyMap<string, string>,
  shown: boolean,
  wanted: readonly string[] = []
): Shown {
  const { lines, fields } = picture;
  const asked = lines.filter(
    line => ['key', 'agent'].includes(line.kind) && !isAdminAi(line)
  );
  const none = lines.find(({ kind }) => kind === 'none') ?? null;
  const covers = (line: Line) => gotOf(line, picture, kinds).covered.length;
  const working = asked.filter(
    line => !line.stopped && (gotRow(line) || line.outcome === 'nothing')
  );
  const hero =
    working.find(({ id }) => wanted.includes(id)) ??
    working.filter(isAi).sort((a, b) => covers(b) - covers(a))[0] ??
    [...working].sort((a, b) => covers(b) - covers(a))[0] ??
    none;
  const between = [
    ...(hero && hero !== none ? [hero] : []),
    ...asked.filter(line => line !== hero && isAi(line)).slice(0, 1),
    ...asked.filter(line => line !== hero && !isAi(line)),
    ...asked.filter(line => line !== hero && isAi(line)).slice(1),
    ...lines.filter(({ kind }) => kind === 'newKey'),
  ];
  // An AI tool of an administrator gets what the person looking gets, or else
  // it is worth a column.
  const adminAi = lines.filter(line => isAdminAi(line));
  const middle = between.slice(0, MOST_BETWEEN);
  const columns = [
    ...lines.filter(({ kind }) => kind === 'you'),
    ...adminAi.slice(0, middle.length < MOST_BETWEEN ? 1 : 0),
    ...middle,
    ...(none ? [none] : []),
  ];
  const rows = fields.map((field, i): ShowRow => {
    const kind = kinds.get(field) ?? null;
    const cells = columns.map(line =>
      line.cells.length ? cellFor(line.cells[i], i, shown) : without(line, i)
    );
    const theirs = columns
      .map((line, at) => ({ line, cell: cells[at] }))
      .filter(({ line }) => line.kind !== 'you' && !isAdminAi(line));
    const band =
      !!kind &&
      STRICT.includes(kind) &&
      i > 0 &&
      theirs.some(({ cell }) => cell.look === 'covered') &&
      theirs.every(
        ({ line, cell }) =>
          cell.look === 'covered' ||
          (cell.look === 'blank' && line.outcome === 'nothing')
      );
    return { field, kind, band, cells };
  });
  return {
    columns,
    rows,
    others: [...between, ...adminAi].filter(
      line => !columns.includes(line) && line.kind !== 'newKey'
    ),
    hero,
  };
}

/** Of what no app and no AI agent that was asked got the real values; null
 *  where one got some. */
export function nobodyGot(
  picture: Picture,
  kinds: ReadonlyMap<string, string>
): { covered: string[]; real: Array<{ line: Line; kinds: string[] }> } {
  const asked = picture.lines.filter(
    line =>
      ['key', 'agent', 'none'].includes(line.kind) &&
      !isAdminAi(line) &&
      (gotRow(line) || line.outcome === 'nothing')
  );
  const got = asked.map(line => ({ line, ...gotOf(line, picture, kinds) }));
  const real = got
    .filter(one => gotRow(one.line) && one.real.length)
    .map(({ line, real }) => ({ line, kinds: real }));
  const some = new Set(real.flatMap(one => one.kinds));
  const covered = [...new Set(got.flatMap(one => one.covered))].filter(
    kind => !some.has(kind)
  );
  return { covered, real };
}
