import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import { MASK_GLYPH, applyMask } from 'src/app/adf-data-masking/mask-format';
import { Answer, Row, sameRecord } from '../access/one-record';
import { arrivedAs } from '../access/what-arrives';

/** More beside each other than this is no picture any more. */
export const MOST_KEYS = 3;
export const MOST_FIELDS = 6;
const LONGEST = 40;

/** `stored`: nobody asked, it is what the others are a view of. `newKey`: worked
 *  out from the settings. */
export type Kind = 'stored' | 'you' | 'key' | 'newKey' | 'agent' | 'none';

/** Somebody the record is asked for as. */
export interface Eye {
  id: string;
  kind: Kind;
  name: string;
  /** An assistant that comes in with a key: its name. */
  via?: string;
  /** Switched off, by itself or by its role. */
  stopped?: boolean;
  /** Whether its role leaves records out; not set where nobody knows. */
  someRows?: boolean;
}

/** What came back for one of them. */
export interface Seen extends Eye {
  answer: Answer | null;
  /** Asked for by its place in the list: who gets the key of a record masked
   *  cannot find it by that. */
  byPlace?: boolean;
}

export interface Cell {
  /** `stored`: there is a value, and nobody here gets it. */
  kind: 'real' | 'masked' | 'empty' | 'missing' | 'unknown' | 'stored';
  /** The value as it came, the masked one too; a masked one is empty where
   *  nobody can say what it looks like. */
  text: string;
  /** Masked with nothing in its place. */
  blank?: boolean;
  /** Stays covered until somebody asks for it. */
  personal: boolean;
}

export type Outcome =
  | 'stored'
  | 'everything'
  | 'masked'
  | 'nothing'
  | 'notThis'
  | 'other'
  | 'busy'
  | 'failed';

export interface Line extends Eye {
  outcome: Outcome;
  masked: number;
  /** Fields it got, of all there are. */
  given: number;
  /** More is masked than could be counted. */
  atLeast: boolean;
  status: number;
  cells: Cell[];
  /** AI agents that come in as this one and get the same. */
  agents?: Array<Pick<Eye, 'name' | 'via'>>;
}

export interface Picture {
  fields: string[];
  /** Fields of the record that are not in the picture. */
  more: string[];
  /** Those of them that are personal and arrived as they are stored. */
  moreReal?: string[];
  total: number;
  lines: Line[];
  /** Something in it is covered, or was. */
  personal: boolean;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const has = (names: Iterable<string>, name: string) =>
  [...names].some(other => same(other, name));

function textOf(value: unknown): string {
  const text = typeof value === 'object' ? JSON.stringify(value) : `${value}`;
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
}

/** Two ways to the same record may write a number differently. */
function sameValue(a: unknown, b: unknown): boolean {
  if (textOf(a) === textOf(b)) return true;
  const [x, y] = [a, b].map(v => (typeof v === 'boolean' ? NaN : Number(v)));
  return x === y;
}

/**
 * The masked fields of an answer that does not name them, from the same record
 * as this admin gets it. `partial`: some of it stays open.
 */
export function maskedByValue(
  row: Row,
  own: Answer,
  personal: string[]
): Pick<Answer, 'masked' | 'partial'> {
  const masked: string[] = [];
  let partial = false;
  for (const [name, value] of Object.entries(row)) {
    const mine = own.row?.[name];
    if (own.partial || !own.row || !(name in own.row)) {
      partial = true;
    } else if (has(own.masked, name)) {
      if (sameValue(mine, value) || looksMasked(value)) masked.push(name);
      else partial = true;
    } else if (
      !sameValue(mine, value) &&
      (looksMasked(value) || has(personal, name))
    ) {
      masked.push(name);
    }
  }
  return { masked, ...(partial && { partial: true as const }) };
}

const looksMasked = (value: unknown): boolean =>
  typeof value === 'string' &&
  (value.includes(MASK_GLYPH) || /^[A-Z]+_[0-9a-f]{6,}$/.test(value));

function cellOf(answer: Answer, name: string, personal: boolean): Cell {
  const row = answer.row as Row;
  const cell = { text: '', personal: false };
  if (!(name in row)) return { ...cell, kind: 'missing' };
  const value = row[name];
  if (has(answer.masked, name)) {
    const blank = arrivedAs(value, true).as === 'nothing';
    return {
      ...cell,
      kind: 'masked',
      text: blank ? '' : textOf(value),
      ...(blank && { blank }),
    };
  }
  if (value === null || value === '') return { ...cell, kind: 'empty' };
  // The server named only some of the masked fields.
  if (answer.partial) return { ...cell, kind: 'unknown' };
  return { ...cell, kind: 'real', text: textOf(value), personal };
}

/** The same record with another number or a stand-in where this admin gets the
 *  value: that is covered, whether the answer names it or not. */
function withStandIns(answer: Answer, own: Answer | null): Answer {
  const { row, masked } = answer;
  if (!row || !own?.row || own === answer) return answer;
  const others = Object.keys(row).filter(name => {
    const mine = own.row?.[name] ?? null;
    const theirs = row[name] ?? null;
    return (
      ![mine, theirs].some(value => value === null || value === '') &&
      !has(masked, name) &&
      !has(own.masked, name) &&
      !sameValue(mine, theirs)
    );
  });
  return others.length ? { ...answer, masked: [...masked, ...others] } : answer;
}

/** Nothing in it is real, whichever record it is. */
const allCovered = ({ row, masked, partial }: Answer): boolean =>
  !partial && Object.keys(row ?? {}).every(name => has(masked, name));

function outcomeOf(
  { answer, kind, byPlace }: Seen,
  own: Answer | null,
  byId: boolean
): Outcome {
  const status = answer?.status ?? 0;
  if (!answer || !status) return 'failed';
  if (status === 429) return 'busy';
  if ([401, 403].includes(status) || (kind === 'none' && status === 400)) {
    return 'nothing';
  }
  if (status >= 400) return 'failed';
  if (!answer.row) return 'notThis';
  if (
    kind !== 'you' &&
    (!byId || byPlace) &&
    !(own && sameRecord(own, answer)) &&
    !allCovered(answer)
  ) {
    return 'other';
  }
  return answer.masked.length || answer.partial ? 'masked' : 'everything';
}

/** What the database holds, as far as the answers tell. Only where nobody gets
 *  all of it: else the first line shows it already. */
function storedLine(fields: string[], lines: Line[]): Line[] {
  const got = lines.filter(({ cells }) => cells.length);
  if (!got.some(l => l.masked) || got.some(l => l.outcome === 'everything')) {
    return [];
  }
  const none = { text: '', personal: false };
  return [
    {
      id: 'stored',
      kind: 'stored',
      name: '',
      outcome: 'stored',
      status: 0,
      masked: 0,
      given: fields.length,
      atLeast: false,
      cells: fields.map((_, i): Cell => {
        const cells = got.map(l => l.cells[i]);
        const known = (kind: Cell['kind']) => cells.find(c => c.kind === kind);
        const masked = known('masked');
        return (
          known('real') ??
          known('empty') ??
            // A mask over nothing does not say whether there is a value.
            { ...none, kind: masked && !masked.blank ? 'stored' : 'unknown' }
        );
      }),
    },
  ];
}

/** What is set for keys that are made from now on. */
export interface NewKey {
  /** The columns that come masked then. */
  personal: string[];
  /** In which form, by column. */
  forms?: Record<string, { format: MaskFormat | null; example: string | null }>;
}

/** The form a mask has where nobody in the picture got the field masked. */
function formOf(
  name: string,
  { forms = {} }: NewKey,
  { kind, text }: Cell
): Pick<Cell, 'text' | 'blank'> {
  const { format = null, example = null } = forms[name] ?? {};
  if (format === 'null') return { text: '', blank: true };
  // Only the server can work out a stand-in, so its beginning has to do.
  const [prefix] = (format === 'token' && /^[A-Z]+_/.exec(example ?? '')) || [];
  if (prefix) return { text: prefix + MASK_GLYPH.repeat(8) };
  const known =
    kind === 'real' &&
    !!format &&
    ['redact', 'last4', 'initial', 'year', 'year_month', 'year_iso'].includes(
      format
    );
  return { text: known ? textOf(applyMask(text, format, '')) : '' };
}

/** From the line of the admin, as nobody can ask with such a key. */
function newKeyLine(
  newKey: NewKey,
  fields: string[],
  drawn: Line[]
): Line | null {
  const { personal } = newKey;
  const you = drawn.find(({ kind, cells }) => kind === 'you' && cells.length);
  if (!you) return null;
  const masks = (i: number) => has(personal, fields[i]);
  return {
    id: 'new-key',
    kind: 'newKey',
    name: '',
    outcome: personal.length ? 'masked' : 'everything',
    status: 0,
    masked: personal.length,
    given: you.given,
    atLeast: false,
    cells: you.cells.map((cell, i): Cell => {
      if (masks(i)) {
        // Covered looks the same for all. Nothing at all may be a choice for
        // one of them alone, so a new key does not get that from others.
        const theirs = drawn
          .map(({ cells }) => cells[i])
          .find(other => other?.kind === 'masked' && !other.blank);
        const form = theirs ?? formOf(fields[i], newKey, cell);
        return {
          kind: 'masked',
          text: form.text,
          ...(form.blank && { blank: true }),
          personal: false,
        };
      }
      // This admin gets it masked: the key would get what nobody sees here.
      return cell.kind === 'masked'
        ? { kind: 'stored', text: '', personal: false }
        : cell;
    }),
  };
}

/** The record that shows the most: the most of these fields have a value. */
export function fullest(records: Row[], fields: string[]): number {
  const filled = (row: Row) =>
    fields.filter(name => !['', null, undefined].includes(row[name] as null))
      .length;
  const counts = records.map(filled);
  return Math.max(0, counts.indexOf(Math.max(...counts, 0)));
}

/**
 * One record, a line for everybody who asked for it. `personal`: what the scan
 * marked, or the names of the columns say; `byId`: all were asked for the
 * record by its key, so it is the same one; `unchecked`: fields nobody knows
 * enough about, which are covered like personal ones; `keys`: the columns that
 * say which record it is, always in the picture; `newKey`: what a key gets that
 * does not exist yet; `asked`: the columns somebody came for, the one that was
 * pressed first. A field that is masked for one of them is personal for all.
 */
export function pictureOf(
  seen: Seen[],
  personal: string[],
  byId: boolean,
  unchecked: string[] = [],
  keys: string[] = [],
  newKey: NewKey | null = null,
  asked: string[] = []
): Picture {
  const own = seen.find(({ kind }) => kind === 'you')?.answer ?? null;
  const lines = seen.map(asked => {
    const { answer, byPlace } = asked;
    const one =
      answer && byId && !byPlace
        ? { ...asked, answer: withStandIns(answer, own) }
        : asked;
    return { one, outcome: outcomeOf(one, own, byId) };
  });
  const got = lines.filter(({ outcome }) =>
    ['everything', 'masked'].includes(outcome)
  );
  const rows = got.map(({ one }) => one.answer as Answer);
  const all = [...new Set(rows.flatMap(({ row }) => Object.keys(row as Row)))];
  const covered = new Set([
    ...all.filter(name => has(personal, name)),
    ...rows.flatMap(({ masked }) => masked),
  ]);
  const differs = (name: string) =>
    has(covered, name) || rows.some(({ row }) => !(name in (row as Row)));
  const filled = (name: string) =>
    rows.some(
      ({ row }) => !['', null, undefined].includes(row?.[name] as null)
    );
  const masked = new Set(rows.flatMap(({ masked }) => masked));
  const rank = (name: string) =>
    differs(name)
      ? filled(name)
        ? has(masked, name)
          ? -1
          : 0
        : 2
      : filled(name)
        ? 1
        : 3;
  // The number of a record is the last thing somebody wants to look at.
  const plain = (name: string) => (/(^|_)id$/i.test(name) ? 0.5 : 0);
  const wanted = asked
    .map(name => all.find(other => same(other, name)))
    .filter((name): name is string => !!name);
  const turn = (name: string) =>
    name === wanted[0]
      ? 0
      : has(keys, name)
        ? 1
        : wanted.includes(name)
          ? 2
          : 3;
  const chosen = new Set(
    [...all]
      .sort(
        (a, b) => turn(a) - turn(b) || rank(a) + plain(a) - rank(b) - plain(b)
      )
      .slice(0, MOST_FIELDS)
  );
  const fields = [...new Set([...wanted, ...all])].filter(name =>
    chosen.has(name)
  );
  // Who gets the most stands on top, so that the record vanishes downwards.
  const place = ({ one, outcome }: (typeof lines)[number]) =>
    one.kind === 'you'
      ? 0
      : one.kind === 'none'
        ? 5
        : ({ everything: 1, masked: 2 }[outcome as string] ?? 3);
  const drawn = [...lines]
    .sort((a, b) => place(a) - place(b))
    .map(({ one, outcome }): Line => {
      const { answer, byPlace: _byPlace, ...eye } = one;
      const shows = outcome === 'everything' || outcome === 'masked';
      return {
        ...eye,
        outcome,
        status: answer?.status ?? 0,
        masked: shows ? (answer?.masked.length ?? 0) : 0,
        given: shows ? Object.keys(answer?.row ?? {}).length : 0,
        atLeast: !!answer?.partial,
        cells: shows
          ? fields.map(name =>
              cellOf(
                answer as Answer,
                name,
                has(covered, name) || has(unchecked, name)
              )
            )
          : [],
      };
    });
  const drawnLines = [...storedLine(fields, drawn), ...drawn];
  const later = newKey && own?.row ? newKeyLine(newKey, fields, drawn) : null;
  if (later) {
    const end = drawnLines.findIndex(({ kind }) => kind === 'none');
    drawnLines.splice(end < 0 ? drawnLines.length : end, 0, later);
  }
  const more = all.filter(name => !chosen.has(name));
  const callers = got.filter(({ one }) => one.kind !== 'you');
  return {
    fields,
    more,
    moreReal: more.filter(
      name =>
        has(covered, name) &&
        callers.some(
          ({ one: { answer } }) =>
            !has(answer?.masked ?? [], name) &&
            !['', null, undefined].includes(answer?.row?.[name] as null)
        )
    ),
    total: all.length,
    lines: drawnLines,
    personal: drawn.some(({ cells }) => cells.some(cell => cell.personal)),
  };
}

/** What somebody gets, whoever it is. */
const getsOf = ({ outcome, masked, atLeast, cells }: Line) =>
  JSON.stringify([outcome, masked, atLeast, cells]);

/** Whose line an agent can stand with: its key, or the admin it signs in as. */
const hostOf = ({ id }: Line) =>
  id === 'agent-admin' ? 'you' : id.replace(/^agent/, 'key');

/** Fewer lines for the same: an agent that gets what its key or its admin gets
 *  stands with that one, and keys that get the same share a line. On screen
 *  each key keeps its own, as keys are chosen there one by one. */
export function forMeeting(picture: Picture, joinKeys = true): Picture {
  const lines: Line[] = [];
  const alike = new Map<string, Line>();
  const hosts = new Map<string, Line>();
  const agents: Line[] = [];
  for (const line of picture.lines) {
    if (line.kind === 'agent') {
      const host = picture.lines.find(({ id }) => id === hostOf(line));
      if (host && host !== line && getsOf(host) === getsOf(line)) {
        agents.push(line);
        continue;
      }
    }
    const { id: _id, name, via, ...gets } = line;
    const kind = JSON.stringify([gets, !!via]);
    const first =
      joinKeys && ['key', 'agent'].includes(line.kind) && alike.get(kind);
    if (first) {
      const join = (a?: string, b?: string) =>
        [...new Set([...(a?.split(', ') ?? []), b])].filter(Boolean).join(', ');
      first.name = join(first.name, name);
      if (via) first.via = join(first.via, via);
      hosts.set(line.id, first);
      continue;
    }
    const next = { ...line };
    alike.set(kind, next);
    hosts.set(line.id, next);
    lines.push(next);
  }
  for (const agent of agents) {
    const { name, via } = agent;
    const host = hosts.get(hostOf(agent)) as Line;
    host.agents = [...(host.agents ?? []), { name, via }];
  }
  return { ...picture, lines: joinKeys ? withAgents(lines) : lines };
}

/** An agent that gets what a key gets stands with it, whatever it comes in
 *  with; so do agents that get the same. */
function withAgents(lines: Line[]): Line[] {
  const like = (a: Line, b: Line) =>
    getsOf(a) === getsOf(b) &&
    !!a.stopped === !!b.stopped &&
    !!a.someRows === !!b.someRows;
  const out: Line[] = [];
  const order = [...lines].sort(
    (a, b) => Number(a.kind === 'agent') - Number(b.kind === 'agent')
  );
  for (const line of order) {
    const host =
      line.kind === 'agent' &&
      out.find(o => ['key', 'agent'].includes(o.kind) && like(o, line));
    if (host) {
      host.agents = [
        ...(host.agents ?? []),
        { name: line.name, via: line.via },
        ...(line.agents ?? []),
      ];
    } else out.push(line);
  }
  return lines.filter(line => out.includes(line));
}

/** Relative widths of the fields, for what stands in them. */
export function widthsOf({ fields, lines }: Picture, shown: boolean): number[] {
  const wide = ({ kind, personal, text }: Cell) =>
    kind === 'masked'
      ? Math.max(8, text.length)
      : kind === 'stored' || (personal && !shown)
        ? 11
        : text.length;
  return fields.map(
    (name, i) =>
      // The gap to the next one is as wide as two characters.
      2 +
      Math.min(
        22,
        Math.max(
          6,
          // The names are set smaller than the values.
          name.length * 0.8,
          ...lines.map(({ cells }) => (cells[i] ? wide(cells[i]) : 0))
        )
      )
  );
}

/** Which keys to begin with: one of each kind first, so that a difference is
 *  seen where there is one. */
export function firstKeys(
  keys: Array<{ id: number; sight: 'real' | 'masked' | 'refused' }>
): number[] {
  const groups = (['real', 'masked', 'refused'] as const).map(sight =>
    keys.filter(key => key.sight === sight)
  );
  const picked = new Set<number>();
  for (let i = 0; picked.size < Math.min(MOST_KEYS, keys.length); i++) {
    for (const group of groups) {
      if (group[i] && picked.size < MOST_KEYS) picked.add(group[i].id);
    }
  }
  return groups
    .flat()
    .map(({ id }) => id)
    .filter(id => picked.has(id));
}

/** How to ask everybody for the same record. */
export interface Which {
  /** Value of its key; null when it only has a place in the list. */
  id: string | null;
  at: number;
}

export function whichRecord(
  row: Row,
  masked: string[],
  keys: string[],
  at: number
): Which {
  const [key] = keys;
  const value = key === undefined ? undefined : row[key];
  const usable =
    keys.length === 1 &&
    !has(masked, key) &&
    ['string', 'number'].includes(typeof value) &&
    !/[,]|^$/.test(`${value}`);
  return { id: usable ? `${value}` : null, at };
}

export function queryOf({ id, at }: Which): string {
  return id === null ? `limit=1&offset=${at}` : `ids=${encodeURIComponent(id)}`;
}
