import type { Limit, Verb } from 'src/app/shared/rules/rules.types';
import {
  ConnectionParts,
  readConnection,
} from 'src/app/adf-services/df-service-details/connection-string';
import { NetworkAsked, networkIn, requestIn } from './read-network';
import { isQuestion } from './read-question';
import {
  Around,
  Condition,
  SaidRows,
  Token,
  rowsAt,
  tokensOf,
} from './read-rows';

/** What this server has, by the names people use for it. */
export interface Names {
  apis: ReadonlyArray<{
    name: string;
    label: string;
    kind: 'tables' | 'whole';
    tables: readonly string[];
  }>;
  /** Keys, agents and people, with the role they have. */
  callers: ReadonlyArray<{ id: string; name: string; role: number }>;
  roles: ReadonlyArray<{ id: number; name: string }>;
  /** Missing until a text needs them. */
  columns?: ReadonlyArray<ColumnName>;
  /** Tables of the text whose columns nobody could list in time. */
  unseen?: readonly string[];
}

export interface ColumnName {
  api: string;
  table: string;
  name: string;
}

/** What a word was taken for. */
export type Took =
  | 'caller'
  | 'newCaller'
  | 'newAgent'
  | 'role'
  | 'table'
  | 'api'
  | 'read'
  | 'write'
  | 'change'
  | 'add'
  | 'delete'
  /** A stored procedure, after "may call". */
  | 'procedure'
  | 'limit'
  | 'covered'
  | 'column'
  /** Which rows: "where region is 3". */
  | 'rows'
  /** People of a group, who get in by signing in. */
  | 'group'
  | 'ticket'
  | 'web'
  | 'refused'
  | 'connection'
  /** What follows is not given: "but not payments". */
  | 'not'
  /** Says nothing by itself: "needs to". */
  | 'filler'
  /** It can be a column of a table whose columns are not known yet. */
  | 'perhaps'
  | 'unknown';

export interface ReadWord {
  text: string;
  as: Took;
  /** Of a table: the APIs that have one of this name. */
  apis?: string[];
}

export interface Who {
  name: string;
  /** `caller` and `role` exist. */
  kind: 'caller' | 'role' | 'new';
  /** key:12, role:4 */
  id?: string;
  agent: boolean;
}

/** A table, or a whole API. */
export interface Place {
  /** More than one: the text does not say which. */
  apis: string[];
  table: string | null;
}

/** What is said of a column: nothing but it, or how it comes. `gets`: only
 *  that somebody gets it. */
export type Wish = 'only' | 'gets' | 'stored' | 'covered' | 'nothing';

export interface AskedColumn {
  name: string;
  /** Tables that have one of this name. */
  places: Array<{ api: string; table: string }>;
  wish: Wish;
}

/** A condition, and the columns that have its name. */
export interface AskedCondition extends Condition {
  at: ColumnName[];
}

/** What a sentence says about rows. */
export interface AskedRows {
  text: string;
  conditions: AskedCondition[];
  /** Not all of it was understood: a person has to say what is meant. */
  open: boolean;
  /** What it is about; empty where no table was named. */
  places: Place[];
  /** `api.table` of those whose columns are known. */
  known: string[];
}

/** One sentence: who gets what. */
export interface Ask {
  who: Who;
  verbs: Verb[];
  places: Place[];
  columns: AskedColumn[];
  rows: AskedRows[];
  limit: Limit | null;
  /** Further ones for other periods: "60 a minute, 1000 a day". */
  also?: Limit[];
  /** The caller it is to be like. */
  like: string | null;
  /** What it does not get, whatever else is said. Without places: nowhere. */
  not?: Array<{ verbs: Verb[]; places: Place[] }>;
  /** Stored procedures it may call, as they were written. */
  calls?: string[];
  /** Those it may not call, whatever else is said. */
  callsNot?: string[];
  /** The APIs they were said to be in; none of their tables is meant. */
  callsAt?: string[];
}

/** What a question is about. It is answered from the rules as they are. */
export interface About {
  /** Callers and roles by their id. Several: the name fits all of them. */
  who: string[];
  /** Names nobody here has. */
  strangers: string[];
  /** What is asked about, without what comes along with it. */
  verbs: Verb[];
  places: Place[];
}

export type LineKind =
  | 'rule'
  | 'question'
  /** Somebody was refused, and asks why. */
  | 'refused'
  /** Pages at an address want to call this server. */
  | 'web'
  | 'connection'
  /** Another server to be called: a request, or the description of an API. */
  | 'network'
  /** What a group of people gets, which no key can say. */
  | 'group'
  /** Too little of it was understood to say who gets what. */
  | 'vague'
  | 'unknown';

export interface ReadLine {
  kind: LineKind;
  words: ReadWord[];
  asks: Ask[];
  /** Of a question. */
  about?: About;
  unknown: string[];
  /** Words that can be columns of a table whose columns are not known yet. */
  perhaps?: string[];
  ticket: string | null;
  web: string | null;
  connection: ConnectionParts | null;
  network?: NetworkAsked;
  group?: string;
  /** Of one that is vague: the APIs it names, and what it says of rows. */
  vague?: {
    apis: string[];
    rows: AskedRows[];
    who?: string;
    limit?: Limit | null;
    also?: Limit[];
  };
  /** Of a question: the rows it asks about, which its answer leaves open. */
  rows?: string[];
  /** Rows without somebody who gets them: it goes on with the line before. */
  more?: true;
}

const VERBS: ReadonlyArray<[RegExp, Took, Verb[]]> = [
  [
    /^(reads?|reading|sees?|looks?|looking|views?|gets?|query|queries|selects?|get)$/,
    'read',
    ['read'],
  ],
  [
    /^(updates?|updating|changes?|changing|edits?|modif(y|ies)|patch(es)?|put)$/,
    'change',
    ['read', 'change'],
  ],
  // New rows are written as well as old ones. Deleting is a word of its own.
  [/^(writes?|writing)$/, 'write', ['read', 'create', 'change']],
  [
    /^(adds?|adding|creates?|inserts?|inserting|posts?)$/,
    'add',
    ['read', 'create'],
  ],
  [/^(deletes?|deleting|removes?)$/, 'delete', ['read', 'delete']],
];
const FILLER = new Set(
  (
    'a an the to of on for and or with please hi hello thanks thank you we i us they them their our my your needs need wants want should must can could may might would will shall ' +
    'be is are has have had me new partner key keys api apis access table tables column columns only just also from in at by it its this that all rows row data database ' +
    'calls call requests request per give gives let lets allow allowed like as same team get gets an error errors not does do no cannot cant ' +
    'who whom which what when where why how whether if but'
  ).split(' ')
);
/** They end the name of a caller, so they are never the first word of one. */
const NOT_A_NAME = new Set([...FILLER].filter(word => word !== 'team'));
/** They take back what follows them. */
const NOT =
  /^(not|never|no|none|nothing|neither|nor|without|except|excludes?|excluding|hides?|hiding|skips?|minus|unable|cannot|(?:can|mus|should|do|does|is|are|wo|did)n?['’]?t)$/;
/** At the start of a sentence they take back all of it. */
const TAKE_BACK = /^(stop|block|prevent|forbid|deny|revoke|ban|disallow)$/;
/** After them something is given again. */
const AGAIN = /^(also|plus|but|only|just|instead)$/;
/** A part of an API, and not which. */
const SOME =
  /^(some|something|stuff|things?|parts?|bits?|certain|few|several|various)\b/i;
const EVERYTHING = /^(everything|anything)$/;
/** What somebody wants done. At the start of a sentence they are no name. */
const COMMAND =
  /^(join|combine|merge|show|run|list|find|make|build|compare|count|execute|connect|link|display|open)$/;
const REFUSED =
  /^(error|errors|401|403|refused|denied|forbidden|fails?|failing)$/;
const AGENTS =
  /\b(ai|agent|assistant|claude|chatgpt|gpt|copilot|cursor|gemini|bot|llm|mcp)\b/i;
const PERIOD: Record<string, string> = {
  second: 'minute',
  minute: 'minute',
  min: 'minute',
  hour: 'hour',
  hr: 'hour',
  day: 'day',
};
/** "Max 60", "limited to 60", "no more than 60": the number says the rest. */
const CALLS = /^(calls?|calling|runs?|executes?)$/;
const EACH = /^(all|every|each|any|its)$/;
const A_NAME = /^[a-z_][\w.$-]*$/i;
const AT_MOST = /^(max|maximum|limit|limited|most|up|more)$/;
const TO_NUMBER = /^(of|to|than|is)$/;
/** "Max 100 rows" is no limit of calls. */
const OF_TABLES = /^(rows?|records?|entries|lines)$/;
/** Before "own" they say whose rows are meant, so it begins no name. */
const WHOSE =
  /^(their|theirs|his|hers?|its|whose|where|with|without|of|in|from|by|except|excluding|not)$/;
/** After them a verb says what is done with the rows before it: "to read". */
const MAY_READ = /^(needs?|wants?|has|have|is|are|allowed|able)$/;
/** Words of the longest name that is looked for. */
const LONGEST = 5;

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const singular = (text: string): string => text.replace(/s$/, '');

/** "dashboard" as the name of a caller: "Dashboard". One like "pos_7" was
 *  chosen as it is. */
const asName = (text: string): string =>
  /^[a-z]+(?![\w@-])/.test(text)
    ? text.charAt(0).toUpperCase() + text.slice(1)
    : text;

type Known =
  | { as: 'caller'; id: string; name: string }
  | { as: 'role'; id: string; name: string }
  | { as: 'api'; api: string }
  | { as: 'table'; table: string; apis: string[] }
  | { as: 'column'; column: string; at: AskedColumn['places'] };

/** By plain name. What comes first wins: a caller called like a table is the
 *  caller only where somebody is expected. */
class Index {
  private found = new Map<string, Known[]>();
  private hasColumns: boolean;

  constructor({ apis, callers, roles, columns = [] }: Names) {
    this.hasColumns = columns.length > 0;
    for (const { id, name } of callers) {
      this.put(name, { as: 'caller', id, name });
    }
    for (const { id, name } of roles) {
      this.put(name, { as: 'role', id: `role:${id}`, name });
    }
    for (const { name, tables } of apis) {
      for (const table of tables) {
        const same = this.found
          .get(plain(table))
          ?.find(
            (one): one is Known & { as: 'table' } =>
              one.as === 'table' && one.table === table
          );
        if (same) same.apis.push(name);
        else this.put(table, { as: 'table', table, apis: [name] });
      }
    }
    for (const { name, label } of apis) {
      this.put(name, { as: 'api', api: name });
      if (plain(label) !== plain(name)) {
        this.put(label, { as: 'api', api: name });
      }
    }
    // Last, so that a table called like a column is the table.
    for (const { api, table, name } of columns) {
      const same = this.found
        .get(plain(name))
        ?.find((one): one is Known & { as: 'column' } => one.as === 'column');
      if (same) same.at.push({ api, table });
      else this.put(name, { as: 'column', column: name, at: [{ api, table }] });
    }
  }

  private put(name: string, known: Known): void {
    const key = plain(name);
    if (!key) return;
    this.found.set(key, [...(this.found.get(key) ?? []), known]);
  }

  /** Names of columns are known. */
  get columns(): boolean {
    return this.hasColumns;
  }

  /** By its own name: "names" are not the column "name". */
  isColumn(word: string): boolean {
    return !!this.found.get(plain(word))?.some(({ as }) => as === 'column');
  }

  /** As it is, else with or without the "s" at its end. */
  get(text: string): Known[] {
    const key = plain(text);
    return (
      this.found.get(key) ??
      this.found.get(singular(key)) ??
      this.found.get(`${key}s`) ??
      []
    ).filter(({ as }) => as !== 'caller' || this.found.has(key));
  }
}

interface Piece extends ReadWord {
  verbs?: Verb[];
  /** A stored procedure. */
  call?: string;
  limit?: Limit;
  who?: Who;
  api?: string;
  table?: string;
  like?: boolean;
  /** "Max", before a number or behind it. */
  most?: boolean;
  /** What follows is not given; `all`: the whole sentence takes back. */
  not?: 'next' | 'all';
  column?: Pick<AskedColumn, 'name' | 'places'>;
  /** What it says of the columns behind it, or of those before it. */
  cue?: { wish: Wish; behind: boolean };
  rows?: SaidRows;
  /** `rows` are those of the table that follows: "open claims". */
  ahead?: boolean;
  /** A comma follows. */
  ends?: boolean;
}

/** "Only id and status", "without birth_date" */
const BEFORE: ReadonlyArray<[RegExp, Wish]> = [
  [/^(only|just)$/, 'only'],
  [/^(without|except|excluding|not|never|no|hide|hides|hiding)$/, 'nothing'],
];
/** "Member_id covered", "status as stored" */
const BEHIND: ReadonlyArray<[RegExp, Wish]> = [
  [/^(covered|masked|hidden)$/, 'covered'],
  [/^(real|unmasked|uncovered|stored)$/, 'stored'],
];

/** Words that may say something about columns. */
export const mayNameColumns = (text: string): boolean =>
  text
    .toLowerCase()
    .split(/[^\w]+/)
    .some(word => [...BEFORE, ...BEHIND].some(([cue]) => cue.test(word)));

/** The words of a line, each with what it was taken for. */
function piecesOf(line: string, index: Index): Piece[] {
  const tokens = tokensOf(line);
  const pieces: Piece[] = [];
  let i = 0;
  /** Nobody was named since the last verb: a name is one of a caller. */
  const expectsWho = () => !pieces.some(({ verbs, who }) => verbs || who);
  const verbAhead = (from: number) => {
    for (let n = from; n < tokens.length; n++) {
      if (VERBS.some(([verb]) => verb.test(tokens[n].word))) return true;
      if (!FILLER.has(tokens[n].word) || tokens[n].ends) return false;
    }
    return false;
  };
  const isVerb = (word: string) => VERBS.some(([verb]) => verb.test(word));
  /** "Partner wants to have a look": a verb behind filling words. */
  const verbSoon = (from: number): boolean => {
    for (let n = from; n < tokens.length; n++) {
      if (isVerb(tokens[n].word)) return true;
      if (!FILLER.has(tokens[n].word) || tokens[n].ends) return false;
    }
    return false;
  };
  const around: Omit<Around, 'hasTable' | 'isOwnName'> = {
    isColumn: name => index.isColumn(name),
    isNamed: at =>
      !!knownAt(tokens, at, index)?.all.some(({ as }) => as !== 'column'),
    isVerb,
    isFiller: word => FILLER.has(word),
    isLimit: at =>
      saysMost(tokens, at) ||
      (/^\d+$/.test(tokens[at]?.word ?? '') && unitAt(tokens, at + 1) > 0),
    isLook: at => {
      const behind = tokens[at]?.word === 'as' ? at + 1 : at;
      return BEHIND.some(([cue]) => cue.test(tokens[behind]?.word ?? ''));
    },
  };
  /** A table or an API follows, whatever little words stand before it. */
  const placeAhead = (from: number, orVerb: boolean): boolean => {
    for (let n = from; n < tokens.length; n++) {
      const known = knownAt(tokens, n, index);
      if (known) {
        return known.all.some(({ as }) => as === 'table' || as === 'api');
      }
      if (orVerb && isVerb(tokens[n].word)) return true;
      if (!FILLER.has(tokens[n].word) || tokens[n].ends) return false;
    }
    return false;
  };
  /** Words from here that take back what follows: "not", "no longer", "all
   *  but". */
  const notAt = (at: number): number => {
    const word = (n: number) => tokens[n]?.word ?? '';
    const two = `${word(at)} ${word(at + 1)}`;
    const size =
      /^(no longer|no more|not any|apart from|other than)$/.test(two) &&
      !tokens[at].ends
        ? 2
        : NOT.test(word(at)) ||
            (word(at) === 'but' &&
              [1, 2, 3].some(back =>
                /^(all|everything|anything)$/.test(word(at - back))
              ))
          ? 1
          : 0;
    const calls = CALLS.test(word(at + size)) && procedureAt(at + size + 1);
    return size && (placeAhead(at + size, true) || calls) ? size : 0;
  };
  /** A name nothing else here has: "call close_month", not "call it" or
   *  "calls Weather". */
  const procedureAt = (from: number): number | null => {
    let at = from;
    while (/^(the|stored|procedures?)$/.test(tokens[at]?.word ?? '')) at++;
    const one = tokens[at];
    return one &&
      A_NAME.test(one.word) &&
      !FILLER.has(one.word) &&
      !EVERYTHING.test(one.word) &&
      !EACH.test(one.word) &&
      !NOT.test(one.word) &&
      !isVerb(one.word) &&
      !PERIOD[one.word] &&
      !knownAt(tokens, at, index)
      ? at
      : null;
  };
  /** The words of "all stored procedures". */
  const everyProcedureAt = (from: number): number => {
    let at = from;
    while (/^(all|every|each|any|its|the|stored)$/.test(tokens[at]?.word ?? ''))
      at++;
    return /^procedures?$/.test(tokens[at]?.word ?? '') ? at + 1 - from : 0;
  };
  /** One more of them. What has no sign of a procedure begins something
   *  else: "call close_month and dashboard reads". */
  const more = (last: number): number | null => {
    const at = /^(and|or)$/.test(tokens[last + 1]?.word ?? '')
      ? last + 2
      : last + 1;
    return tokens[at]?.word.includes('_') ? procedureAt(at) : null;
  };
  /** Of a name that begins or goes on with "own", the words from there; 0
   *  where it is about rows: "only their own claims". */
  const ownNameAt = (at: number): number => {
    const [own, before] = [tokens[at], tokens[at - 1]];
    if (own?.word !== 'own' || own.quoted) return 0;
    if (before && !before.ends && WHOSE.test(before.word)) return 0;
    const wantsWho = expectsWho();
    // Behind a verb only a capital letter tells a name from a condition.
    if (!wantsWho && !own.text.startsWith('O')) return 0;
    let end = at + 1;
    let place = false;
    let table = false;
    while (end < tokens.length && end - at < LONGEST && !tokens[end - 1].ends) {
      const { word } = tokens[end];
      if (
        (FILLER.has(word) && word !== 'team') ||
        isVerb(word) ||
        NOT.test(word) ||
        /^(whose|having)$/.test(word)
      ) {
        break;
      }
      const all = knownAt(tokens, end, index)?.all ?? [];
      if (all.some(({ as }) => as === 'caller' || as === 'role')) return 0;
      table = all.some(({ as }) => as === 'table');
      place ||= table || all.some(({ as }) => as === 'api');
      end++;
    }
    const more = end - at > 1;
    // "Own claims" are rows, also where a verb follows.
    if (table || (!wantsWho && (place || !more))) return 0;
    if (tokens[end - 1].ends) {
      // "Own Brand Portal: orders, customer"
      const first = pieces.every(({ as }) => as === 'filler');
      return more && first && placeAhead(end, false) ? end - at : 0;
    }
    for (let n = end; n < tokens.length; n++) {
      const { word, ends } = tokens[n];
      if (isVerb(word)) return end - at;
      if (more && (word === 'like' || CALLS.test(word))) return end - at;
      if (more && /^needs?$/.test(word) && placeAhead(n + 1, false)) {
        return end - at;
      }
      const says =
        (FILLER.has(word) || NOT.test(word)) &&
        !/^(rows?|data|columns?|tables?)$/.test(word) &&
        !(word === 'to' && !MAY_READ.test(tokens[n - 1].word));
      if (!says || ends) return 0;
    }
    return 0;
  };
  /** Somebody here has a name that begins with it. */
  const isSomebody = (at: number): boolean => {
    const known = knownAt(tokens, at, index);
    return (
      !!known &&
      known.size > 1 &&
      known.all.some(({ as }) => as === 'caller' || as === 'role')
    );
  };
  while (i < tokens.length) {
    const { text, word } = tokens[i];
    if (COMMAND.test(word) && pieces.every(({ as }) => as === 'filler')) {
      pieces.push({ text, as: 'filler' });
      i++;
      continue;
    }
    if (TAKE_BACK.test(word) && pieces.every(({ as }) => as === 'filler')) {
      pieces.push({ text, as: 'not', not: 'all' });
      i++;
      continue;
    }
    if (/^nothing (else|more)$/.test(`${word} ${tokens[i + 1]?.word}`)) {
      pieces.push({ text: `${text} ${tokens[i + 1].text}`, as: 'filler' });
      i += 2;
      continue;
    }
    // "Orders + products", "the Warehouse app"
    if (word === '+' || (word === 'app' && pieces.at(-1)?.who)) {
      pieces.push({ text, as: 'filler' });
      i++;
      continue;
    }
    // "Partner reads orders" is about somebody called so.
    if (
      word === 'partner' &&
      expectsWho() &&
      (verbSoon(i + 1) ||
        /^(app|portal|site|website)$/.test(tokens[i + 1]?.word))
    ) {
      pieces.push({ text, as: 'unknown' });
      i++;
      continue;
    }
    if (/^needs?$/.test(word) && placeAhead(i + 1, false)) {
      pieces.push({ text, as: 'read', verbs: ['read'] });
      i++;
      continue;
    }
    if (word === 'group' && isGroupAt(tokens, i, index)) {
      const size = nameAfter(tokens, i + 1, index);
      pieces.push({
        text: tokens
          .slice(i + 1, i + 1 + size)
          .map(token => token.text)
          .join(' '),
        as: 'group',
      });
      i += 1 + size;
      continue;
    }
    const named = isSomebody(i) ? 0 : ownNameAt(i);
    if (named) {
      pieces.push({
        text: tokens
          .slice(i, i + named)
          .map(token => token.text)
          .join(' '),
        as: 'unknown',
        ends: tokens[i + named - 1].ends,
      });
      i += named;
      continue;
    }
    const said = rowsAt(tokens, i, {
      ...around,
      isOwnName: at => isSomebody(at) || ownNameAt(at) > 0,
      hasTable: pieces.some(({ table, api }) => table || api),
    });
    if (said) {
      pieces.push({
        text: tokens
          .slice(i, i + said.size)
          .map(token => token.text)
          .join(' '),
        as: said.rows.open ? 'unknown' : 'rows',
        rows: said.rows,
        ends: tokens[i + said.size - 1].ends,
      });
      i += said.size;
      continue;
    }
    const nots = notAt(i);
    if (nots) {
      pieces.push({
        text: tokens
          .slice(i, i + nots)
          .map(token => token.text)
          .join(' '),
        as: 'not',
        not: 'next',
      });
      i += nots;
      continue;
    }
    if (/^https?:\/\/\S+$/i.test(text)) {
      pieces.push({ text, as: 'web' });
      i++;
      continue;
    }
    if (/^[A-Z]{2,}-?\d{2,}$/.test(text)) {
      pieces.push({ text, as: 'ticket' });
      i++;
      continue;
    }
    const known = knownAt(tokens, i, index);
    // "Max reads claims" is about somebody of that name.
    if (
      !known?.all.some(({ as }) => as === 'table') &&
      pieces.some(({ verbs }) => verbs) &&
      saysMost(tokens, i)
    ) {
      pieces.push({ text, as: 'filler', most: true });
      i++;
      continue;
    }
    // Where somebody is expected, a column of that name is not meant.
    if (known && !(expectsWho() && known.all[0].as === 'column')) {
      const { size, all } = known;
      const said = tokens
        .slice(i, i + size)
        .map(token => token.text)
        .join(' ');
      const after = pieces.at(-1);
      const wantsWho =
        expectsWho() || !!after?.like || verbAhead(i + size) || false;
      const wantsApi = /^(in|of|from|on)$/.test(
        after?.text.toLowerCase() ?? ''
      );
      const pick =
        (wantsWho &&
          (all.find(one => one.as === 'caller') ??
            all.find(one => one.as === 'role'))) ||
        (wantsApi && all.find(one => one.as === 'api')) ||
        all.find(one => one.as === 'table') ||
        all.find(one => one.as === 'api') ||
        all[0];
      pieces.push({
        ...pieceOf(said, pick),
        ends: tokens[i + size - 1].ends,
      });
      i += size;
      continue;
    }
    const called = CALLS.test(word) ? procedureAt(i + 1) : null;
    if (called) {
      pieces.push({ text, as: 'filler', verbs: [] });
      for (let at: number | null = called; at !== null; at = more(at)) {
        // "Close_month." ends a sentence.
        const name = tokens[at].text.replace(/[.,;]+$/, '');
        pieces.push({
          text: name,
          as: 'procedure',
          call: name,
          ends: tokens[at].ends,
        });
        i = at + 1;
      }
      continue;
    }
    // "May call all procedures": which ones, a person says.
    const every = CALLS.test(word) ? everyProcedureAt(i + 1) : 0;
    if (every) {
      pieces.push({ text, as: 'filler', verbs: [] });
      pieces.push({
        text: tokens
          .slice(i + 1, i + 1 + every)
          .map(token => token.text)
          .join(' '),
        as: 'unknown',
        call: '',
        ends: tokens[i + every].ends,
      });
      i += 1 + every;
      continue;
    }
    if (EVERYTHING.test(word)) {
      pieces.push({ text, as: 'filler' });
      i++;
      continue;
    }
    const verb = VERBS.find(([one]) => one.test(word));
    // "Get" at the start of a line is a verb; "gets an error" is not.
    if (verb && !REFUSED.test(tokens[i + 1]?.word ?? '')) {
      const error =
        /^gets?$/.test(word) &&
        tokens.slice(i + 1, i + 4).some(token => REFUSED.test(token.word));
      pieces.push(
        error ? { text, as: 'filler' } : { text, as: verb[1], verbs: verb[2] }
      );
      i++;
      continue;
    }
    if (REFUSED.test(word)) {
      pieces.push({ text, as: 'refused' });
      i++;
      continue;
    }
    if (/^\d+$/.test(word) && !OF_TABLES.test(tokens[i + 1]?.word ?? '')) {
      const size = unitAt(tokens, i + 1);
      const period = tokens
        .slice(i + 1, i + 1 + size)
        .map(token => PERIOD[token.word.replace(/^\//, '').replace(/s$/, '')])
        .find(Boolean);
      // A bare number can be anything; "max 60" is one of calls.
      if (size || pieces.at(-1)?.most) {
        pieces.push({
          text: tokens
            .slice(i, i + 1 + size)
            .map(token => token.text)
            .join(' '),
          as: 'limit',
          limit: { rate: Number(word), period: period ?? 'minute' },
        });
        i += 1 + size;
        continue;
      }
    }
    // "As stored", before "as" is taken for "like".
    const behindSize = word === 'as' ? 1 : 0;
    const behind = BEHIND.find(([cue]) =>
      cue.test(tokens[i + behindSize]?.word ?? '')
    );
    if (behind && index.columns) {
      pieces.push({
        text: tokens
          .slice(i, i + behindSize + 1)
          .map(token => token.text)
          .join(' '),
        as: 'covered',
        cue: { wish: behind[1], behind: true },
      });
      i += behindSize + 1;
      continue;
    }
    const before = BEFORE.find(([cue]) => cue.test(word));
    if (before && index.columns) {
      const next = tokens.findIndex(
        (token, n) =>
          n > i && !/^(the|its|their|for|columns?)$/.test(token.word)
      );
      if (next > i && columnAt(tokens, next, index)) {
        pieces.push({
          text,
          as: 'filler',
          cue: { wish: before[1], behind: false },
        });
        i++;
        continue;
      }
    }
    if (word === 'without' || word === 'no') {
      const size = coveredAt(tokens, i + 1);
      if (size) {
        pieces.push({
          text: tokens
            .slice(i, i + 1 + size)
            .map(token => token.text)
            .join(' '),
          as: 'covered',
        });
        i += 1 + size;
        continue;
      }
    }
    if (
      word === 'like' ||
      (word === 'as' &&
        (pieces.some(p => p.who) || tokens[i - 1]?.word === 'same'))
    ) {
      pieces.push({ text, as: 'filler', like: true });
      i++;
      continue;
    }
    pieces.push({
      text,
      as: FILLER.has(word) ? 'filler' : 'unknown',
      ends: tokens[i].ends,
    });
    i++;
  }
  return withRows(namedIn(pieces));
}

/** "Group Sales", "the group Sales": a name nobody has stands behind it. */
const isGroupAt = (tokens: Token[], at: number, index: Index): boolean =>
  !tokens[at].ends &&
  !knownAt(tokens, at, index)?.all.some(({ as }) => as !== 'column') &&
  nameAfter(tokens, at + 1, index) > 0;

/** Words of a name that belongs to nobody here, before the next verb. */
function nameAfter(tokens: Token[], from: number, index: Index): number {
  let size = 0;
  while (
    size < LONGEST &&
    tokens[from + size] &&
    !FILLER.has(tokens[from + size].word) &&
    !VERBS.some(([verb]) => verb.test(tokens[from + size].word)) &&
    !knownAt(tokens, from + size, index)
  ) {
    size++;
    if (tokens[from + size - 1].ends) break;
  }
  return size;
}

/** Before a word that nobody knows they say that it is about rows. */
const OF_ROWS = /^(only|just|from|in|of|by|except|excluding|not)$/i;
/** They say when, not which: "from now on". */
const WHEN =
  /^(now|today|tomorrow|monday|tuesday|wednesday|thursday|friday|production|staging|general|total|time|course|advance|default)\b/i;

/** "Open claims", "claims from Ohio", "claims of region 3": words that may say
 *  which rows are meant. They are named, and a person says what they mean. */
function withRows(pieces: Piece[]): Piece[] {
  return pieces.map((piece, i) => {
    // "Vip customers": a column in that place says which ones.
    if (
      piece.column &&
      !piece.ends &&
      pieces[i + 1]?.table &&
      pieces.slice(0, i).some(({ verbs }) => verbs) &&
      !pieces[i - 1]?.cue &&
      !pieces[i - 1]?.column
    ) {
      return {
        text: piece.text,
        as: 'unknown',
        ahead: true,
        rows: { text: piece.text, conditions: [], open: true },
      };
    }
    if (piece.as !== 'unknown' || piece.rows) return piece;
    if (!pieces.some(({ who }) => who) || WHEN.test(piece.text)) return piece;
    let next = i + 1;
    while (/^(the|a|an)$/i.test(pieces[next]?.text ?? '')) next++;
    let before = i - 1;
    while (/^(the|a|an|their|its|all)$/i.test(pieces[before]?.text ?? '')) {
      before--;
    }
    const verb = pieces.slice(0, i).some(({ verbs }) => verbs);
    const ahead =
      verb && !piece.ends && !!(pieces[next]?.table || pieces[next]?.api);
    if (
      ahead ||
      /\d/.test(piece.text) ||
      /^(except|excluding|unless) ./i.test(piece.text) ||
      OF_ROWS.test(pieces[before]?.text ?? '')
    ) {
      return {
        ...piece,
        ahead,
        rows: { text: piece.text, conditions: [], open: true },
      };
    }
    return piece;
  });
}

/** A column by its own name, in one word or in more. */
const columnAt = (tokens: Token[], at: number, index: Index): boolean =>
  Array.from({ length: LONGEST }, (_, n) =>
    tokens
      .slice(at, at + n + 1)
      .map(({ word }) => word)
      .join(' ')
  ).some(name => index.isColumn(name));

function knownAt(
  tokens: Token[],
  at: number,
  index: Index
): { size: number; all: Known[] } | null {
  for (let size = Math.min(LONGEST, tokens.length - at); size > 0; size--) {
    const part = tokens.slice(at, at + size);
    if (part.slice(0, -1).some(({ ends }) => ends)) continue;
    // "All", "data" and "key" are words before they are names.
    if (size === 1 && FILLER.has(part[0].word)) continue;
    const all = index.get(part.map(({ word }) => word).join(' '));
    if (all.length) return { size, all };
  }
  return null;
}

function pieceOf(text: string, known: Known): Piece {
  switch (known.as) {
    case 'caller':
    case 'role':
      return {
        text,
        as: known.as,
        who: {
          name: known.name,
          kind: known.as,
          id: known.id,
          agent: /^(agent|chat):/.test(known.id),
        },
      };
    case 'api':
      return { text, as: 'api', api: known.api };
    case 'table':
      return { text, as: 'table', table: known.table, apis: known.apis };
    case 'column':
      return {
        text,
        as: 'column',
        column: { name: known.column, places: known.at },
      };
  }
}

/** It stands before a number or behind one: "max 60 a minute", "60 a minute
 *  max". */
function saysMost(tokens: Token[], at: number): boolean {
  const word = (n: number) => tokens[n]?.word ?? '';
  const isNumber = (n: number) => /^\d+$/.test(word(n));
  if (TO_NUMBER.test(word(at))) {
    return isNumber(at + 1) && at > 0 && AT_MOST.test(word(at - 1));
  }
  if (!AT_MOST.test(word(at))) return false;
  const next = TO_NUMBER.test(word(at + 1)) ? at + 2 : at + 1;
  if (isNumber(next)) return true;
  if (!/^max(imum)?$/.test(word(at))) return false;
  return [1, 2, 3, 4].some(
    back => isNumber(at - back) && back - 1 === unitAt(tokens, at - back + 1)
  );
}

/** "calls a minute", "/min", "per hour" */
function unitAt(tokens: Token[], from: number): number {
  let size = 0;
  if (/^(calls?|requests?|times)$/.test(tokens[from]?.word ?? '')) size++;
  if (/^(a|an|per|each|every|\/)$/.test(tokens[from + size]?.word ?? '')) {
    size++;
  }
  const next = tokens[from + size]?.word ?? '';
  // "30 days" is a time, "30 a day" a limit.
  if (!size && !next.startsWith('/')) return 0;
  return PERIOD[next.replace(/^\//, '').replace(/s$/, '')]
    ? size + 1
    : size === 1
      ? 1
      : 0;
}

/** "personal data", "names", "names and mails" */
function coveredAt(tokens: Token[], from: number): number {
  const kind =
    /^(personal|private|names?|mails?|emails?|ssns?|social|security|tax|birth|dates?|phones?|numbers?|addresses|data|pii|columns?|values?)$/;
  let size = 0;
  while (
    kind.test(tokens[from + size]?.word ?? '') ||
    (size > 0 &&
      /^(and|or)$/.test(tokens[from + size]?.word ?? '') &&
      kind.test(tokens[from + size + 1]?.word ?? ''))
  ) {
    size++;
  }
  return size;
}

/** Words nobody knows are the name of somebody new where one is missing. */
function namedIn(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  const isVerb = (piece?: Piece) => !!piece?.verbs;
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i].as !== 'unknown' || pieces[i].rows || pieces[i].call === '') {
      out.push(pieces[i]);
      continue;
    }
    let end = i;
    while (
      pieces[end + 1] &&
      !pieces[end].ends &&
      !pieces[end + 1].rows &&
      (pieces[end + 1].as === 'unknown' ||
        // "Dashboard team", "Data for sales"
        (pieces[end + 1].text.toLowerCase() === 'team' &&
          !pieces[end + 1].like))
    ) {
      end++;
    }
    let next = end + 1;
    // "Kiosk no longer reads", "Kiosk from https://... reads"
    while (
      ['filler', 'not', 'web'].includes(pieces[next]?.as) &&
      !pieces[next].like &&
      !isVerb(pieces[next])
    ) {
      next++;
    }
    const somebody = out.some(({ who }) => who);
    const text = pieces
      .slice(i, end + 1)
      .map(piece => piece.text)
      .join(' ');
    // "the app Kiosk"
    const name = text.replace(/^app (?=\S)/i, '');
    const isWho =
      isVerb(pieces[next]) ||
      !!pieces[next]?.like ||
      (!somebody &&
        // "dashboard team, claims, members", or nothing but a name.
        !pieces.some(isVerb) &&
        pieces.slice(end + 1).some(({ as }) => as === 'table' || as === 'api'));
    if (
      isWho &&
      (/^partner$/i.test(text) || !NOT_A_NAME.has(text.toLowerCase()))
    ) {
      const agent = AGENTS.test(text);
      // "The HR portal": the API before it is a part of the name.
      const before = out.at(-1);
      const api =
        before?.api &&
        !before.ends &&
        !somebody &&
        !/^(in|of|from|on|for)$/i.test(out.at(-2)?.text ?? '')
          ? `${out.pop()?.text} `
          : '';
      out.push({
        text: `${api}${text}`,
        as: agent ? 'newAgent' : 'newCaller',
        who: { name: asName(`${api}${name}`), kind: 'new', agent },
      });
    } else {
      out.push({ text, as: 'unknown', ends: pieces[end].ends });
    }
    i = end;
  }
  return out;
}

const union = (a: readonly Verb[], b: readonly Verb[]): Verb[] => [
  ...new Set([...a, ...b]),
];

/** Each verb begins a rule for whoever was named last before it. */
function asksOf(pieces: Piece[], names: Names): Ask[] {
  const asks: Ask[] = [];
  let ask: Ask | null = null;
  let like = false;
  /** What is said of the columns that follow. */
  let wish: Wish | null = null;
  /** The columns that a word behind them is about. */
  let run: AskedColumn[] = [];
  const rowsOf = askedRows(names);
  /** Said before the table that they are of. */
  let waiting: Array<{ rows: AskedRows; ahead: boolean }> = [];
  /** Tables of this rule that no condition was said about yet. */
  let since: Place[] = [];
  let last: Place[] = [];
  /** What follows is taken back; `verbs` as soon as they were said. */
  let not: { all: boolean; to: NonNullable<Ask['not']>[number] | null } | null =
    null;
  const notCall = (name: string) => {
    if (!ask || !not) return;
    ask.callsNot = [...(ask.callsNot ?? []), name];
    // "May not call close_month, reads claims": that much is said.
    not.to ??= { verbs: [], places: [] };
  };
  const takeBack = (verbs: Verb[]) => {
    if (!ask || !not) return;
    not.to = { verbs, places: [] };
    ask.not = [...(ask.not ?? []), not.to];
  };
  const give = (place: Place) => {
    ask?.places.push(place);
    since.push(place);
    for (const { rows } of waiting) rows.places.push(place);
    waiting = waiting.filter(({ ahead }) => !ahead);
  };
  const begin = (who: Who): Ask => {
    [since, last] = [[], []];
    const next: Ask = {
      who,
      verbs: [],
      places: [],
      columns: [],
      rows: [],
      limit: null,
      like: null,
    };
    // What stands before the first name is about it.
    if (asks.length) waiting = [];
    else next.rows.push(...waiting.map(({ rows }) => rows));
    asks.push(next);
    return next;
  };
  for (const piece of pieces) {
    if (piece.verbs || piece.who || piece.table) {
      wish = null;
      run = [];
    }
    if (piece.not) {
      not = { all: piece.not === 'all', to: null };
      continue;
    }
    if (not && !not.all && AGAIN.test(piece.text.toLowerCase())) not = null;
    if (piece.rows && not?.to?.places.length) {
      // Which rows of it are still given, a person says.
      const rows = { ...rowsOf(piece.rows), open: true };
      ask?.rows.push(rows);
    } else if (piece.rows) {
      const rows = rowsOf(piece.rows);
      const about: Place[] = since.length ? since : last;
      if (piece.ahead || !about.length) {
        waiting.push({ rows, ahead: !!piece.ahead });
      } else {
        rows.places.push(...about);
        [since, last] = [[], about];
      }
      ask?.rows.push(rows);
    } else if (piece.cue) {
      const { wish: said, behind } = piece.cue;
      if (behind && run.length) run.forEach(one => (one.wish = said));
      else wish = said;
      if (behind) run = [];
    } else if (ask && piece.column) {
      const { name, places } = piece.column;
      if (not) {
        // "Cannot see email": the column, and no table.
        wish = 'nothing';
        const { to } = not;
        if (to && !to.places.length) {
          ask.not = ask.not?.filter(other => other !== to);
          if (!ask.not?.length) delete ask.not;
        }
      }
      const one: AskedColumn = { name, places, wish: wish ?? 'gets' };
      ask.columns.push(one);
      // "Without email, status covered": the comma parts them.
      run = piece.ends && wish ? [] : [...run, one];
    } else if (piece.call === '') {
      if (ask) ask.calls = ask.calls ?? [];
    } else if (piece.call) {
      if (not) notCall(piece.call);
      else if (ask) ask.calls = [...(ask.calls ?? []), piece.call];
    } else if (piece.like) like = true;
    else if (piece.who && like && ask) {
      ask.like = piece.who.id ?? null;
      like = false;
    } else if (piece.who) {
      ask = begin(piece.who);
      if (!not?.all) not = null;
    } else if (piece.verbs && !piece.verbs.length && not) {
      // "May not call": of a procedure, which comes next.
      continue;
    } else if (piece.verbs && not && !not.to) {
      // "Cannot delete" leaves reading as it is.
      const more = piece.verbs.filter(verb => verb !== 'read');
      takeBack(more.length ? more : ['read', 'create', 'change', 'delete']);
    } else if (piece.verbs) {
      not = null;
      // "reads claims and changes rates": the same one.
      if (ask?.places.length) {
        const { who, limit, also } = ask;
        ask = begin(who);
        ask.limit = limit;
        if (also) ask.also = also;
      }
      if (ask) ask.verbs = union(ask.verbs, piece.verbs);
    } else if (ask && not && (piece.table || piece.api)) {
      if (!not.to) takeBack(['read', 'create', 'change', 'delete']);
      const places = not.to?.places ?? [];
      const here = places.filter(
        ({ table, apis }) => table !== null && apis.includes(piece.api ?? '')
      );
      if (here.length) {
        here.forEach(place => (place.apis = [`${piece.api}`]));
        // "All but payments in Shop": all the others there.
        if (!ask.places.length && ask.verbs.length) {
          give({ table: null, apis: [`${piece.api}`] });
        }
      } else {
        places.push({
          table: piece.table ?? null,
          apis: piece.api ? [piece.api] : [...(piece.apis ?? [])],
        });
      }
    } else if (ask && piece.table) {
      give({ table: piece.table, apis: [...(piece.apis ?? [])] });
    } else if (ask && piece.api) {
      const { api } = piece;
      if (ask.calls && !ask.verbs.length) {
        ask.callsAt = [...(ask.callsAt ?? []), api];
        continue;
      }
      // "members in Claims" says which one is meant.
      const open = ask.places.filter(
        ({ table, apis }) => table !== null && apis.includes(api)
      );
      if (open.length) open.forEach(place => (place.apis = [api]));
      else give({ table: null, apis: [api] });
    } else if (ask && piece.limit) {
      const { limit } = piece;
      const other = ({ period }: Limit): boolean => period !== limit.period;
      if (ask.limit && other(ask.limit)) {
        ask.also = [...(ask.also ?? []).filter(other), limit];
      } else ask.limit = limit;
    }
  }
  const only = names.apis.length === 1 ? names.apis[0] : null;
  const everything = (one: Ask): Place[] => {
    const place: Place = { table: null, apis: [only?.name ?? ''] };
    one.rows.forEach(({ places }) => places.push(place));
    return [place];
  };
  return asks
    .filter(
      ({
        who,
        not: nots,
        callsNot,
        places,
        verbs,
        columns,
        rows,
        like: as,
        calls,
      }) =>
        // From somebody new there is nothing to take.
        ((nots || callsNot) && who.kind !== 'new') ||
        places.length ||
        verbs.length ||
        columns.length ||
        rows.length ||
        as ||
        calls
    )
    .map(one => ({
      ...one,
      verbs:
        one.verbs.length || ((one.not || one.callsNot) && !one.places.length)
          ? one.verbs
          : (['read'] as Verb[]),
      // "reads everything" on a server with one API.
      places:
        !one.places.length &&
        only &&
        !one.like &&
        !one.columns.length &&
        /\beverything\b/i.test(pieces.map(({ text }) => text).join(' '))
          ? everything(one)
          : one.places,
    }));
}

/** Which columns the conditions of a text are about. */
const askedRows =
  ({ columns = [] }: Names) =>
  ({ text, conditions, open }: SaidRows): AskedRows => ({
    text,
    open,
    places: [],
    conditions: conditions.map(one => {
      const [name, short] = [plain(one.column), singular(plain(one.column))];
      const exact = columns.filter(column => plain(column.name) === name);
      return {
        ...one,
        at: exact.length
          ? exact
          : columns.filter(column => singular(plain(column.name)) === short),
      };
    }),
    known: [...new Set(columns.map(({ api, table }) => `${api}.${table}`))],
  });

const wordsIn = (pieces: readonly Piece[]): number =>
  pieces.reduce((n, { text }) => n + text.split(/\s+/).length, 0);
/** Words of a name that somebody would give. */
const MOST_NAMES = 4;

/** Less than half of what says something was understood. A condition that a
 *  person has to look at does not count. */
function isVague(pieces: readonly Piece[]): boolean {
  const said = pieces.filter(({ as }) => as !== 'filler');
  const isLost = (piece: Piece) =>
    (piece.as === 'unknown' && (!piece.rows || !COND.test(piece.text))) ||
    (piece.who?.kind === 'new' && wordsIn([piece]) > MOST_NAMES);
  const lost = wordsIn(said.filter(isLost));
  const read =
    wordsIn(said.filter(({ as }) => as !== 'unknown')) -
    wordsIn(said.filter(one => one.as !== 'unknown' && isLost(one)));
  return lost > read;
}
/** Begins as a condition does. */
const COND = /^(where|whose|having|only|just|with|if|when)\b/i;

/** Most callers a short name may stand for. */
const MOST_FITTING = 3;
/** No name: whoever it is. */
const ANYBODY =
  /^(?:any|every|some|no)(?:body|one)|^(?:people|persons?|agents?|apps?|callers?|admins?|administrators?|roles?)$/i;

/** "Can dashboard read vault": the caller with that name, else those whose
 *  names have these words in them. */
function aboutOf(pieces: Piece[], { callers }: Names): About {
  const who: string[] = [];
  const strangers: string[] = [];
  const places: Place[] = [];
  for (const { who: one, table, apis, api } of pieces) {
    if (one?.id) who.push(one.id);
    else if (one && ANYBODY.test(one.name)) continue;
    else if (one) {
      const asked = plain(one.name).split(' ');
      const fitting = callers.filter(({ name }) => {
        const words = plain(name).split(' ');
        return asked.every(word => words.includes(word));
      });
      if (fitting.length && fitting.length <= MOST_FITTING) {
        who.push(...fitting.map(({ id }) => id));
      } else strangers.push(one.name);
    } else if (table) places.push({ table, apis: [...(apis ?? [])] });
    else if (api) {
      const open = places.filter(
        place => place.table !== null && place.apis.includes(api)
      );
      if (open.length) open.forEach(place => (place.apis = [api]));
      else places.push({ table: null, apis: [api] });
    }
  }
  const verbs = pieces.flatMap(({ as, verbs: all = [] }) =>
    as === 'read' ? all : all.filter(verb => verb !== 'read')
  );
  return {
    who: [...new Set(who)],
    strangers,
    verbs: verbs.length ? union(verbs, []) : ['read'],
    places,
  };
}

/** "Something in shop", "some tables of shop": not all of it. */
const isPart = (pieces: readonly Piece[]): boolean =>
  !pieces.some(({ table }) => table) &&
  pieces.some(
    ({ as, text }, i) =>
      as === 'unknown' &&
      SOME.test(text) &&
      !!pieces.slice(i + 1).find(next => next.as !== 'filler')?.api
  );

/** One name, with what is said of it: "without hr_rate", "hr_rate covered". */
const MAY_BE_COLUMN =
  /^(?:(?:without|except|only|just|but|not|no)\s+)?[a-z_$][\w$]*(?:\s+(?:covered|masked|hidden|as\s+stored))?$/i;

/** Reads one line. */
export function readLine(line: string, names: Names): ReadLine {
  return readWith(line, names, new Index(names));
}

const EMPTY: ReadLine = {
  kind: 'unknown',
  words: [],
  asks: [],
  unknown: [],
  ticket: null,
  web: null,
  connection: null,
};

function readWith(line: string, names: Names, index: Index): ReadLine {
  const network = networkIn(line);
  if (network) return { ...EMPTY, kind: 'network', network };
  const found = readConnection(line, true);
  const rest = found ? found.rest : line;
  const pieces = piecesOf(rest, index);
  const web = pieces.find(({ as }) => as === 'web')?.text ?? null;
  const refused =
    pieces.some(({ as }) => as === 'refused') && pieces.some(({ who }) => who);
  const asked = !refused && !found && isQuestion(rest);
  const group = pieces.find(({ as }) => as === 'group')?.text;
  const all =
    asked || group || pieces.some(({ as }) => as === 'refused')
      ? []
      : asksOf(pieces, names);
  const vague = all.length > 0 && (isVague(pieces) || isPart(pieces));
  const asks = vague ? [] : all;
  const verbs = pieces.some(piece => piece.verbs);
  const kind: LineKind = refused
    ? 'refused'
    : asked
      ? 'question'
      : group && !found
        ? 'group'
        : asks.length
          ? 'rule'
          : found
            ? 'connection'
            : vague
              ? 'vague'
              : web && !verbs
                ? 'web'
                : 'unknown';
  // Around a connection stand greetings, not words of a rule.
  const said = kind === 'connection' ? [] : pieces;
  const isPerhaps = ({ as, text, call }: Piece): boolean =>
    kind === 'rule' &&
    !!names.unseen?.length &&
    as === 'unknown' &&
    call === undefined &&
    MAY_BE_COLUMN.test(text);
  const perhaps = said.filter(isPerhaps).map(({ text }) => text);
  return {
    kind,
    words: said.map(piece => ({
      text: piece.text,
      as: isPerhaps(piece) ? ('perhaps' as const) : piece.as,
      ...(piece.apis && { apis: piece.apis }),
    })),
    asks,
    ...(asked && {
      about: aboutOf(pieces, names),
      rows: pieces.flatMap(({ rows, text }) => (rows ? [text] : [])),
    }),
    ...(kind === 'group' && { group }),
    ...(kind === 'vague' && {
      vague: {
        apis: [
          ...new Set(
            all.flatMap(({ places }) =>
              places.flatMap(({ apis }) => (apis.length === 1 ? apis : []))
            )
          ),
        ],
        rows: all.flatMap(({ rows }) => rows),
        ...(new Set(all.map(({ who }) => who.name)).size === 1 &&
          all[0].who.kind === 'new' &&
          isPart(pieces) && {
            who: all[0].who.name,
            limit: all[0].limit,
            ...(all[0].also && { also: all[0].also }),
          }),
      },
    }),
    ...(kind === 'unknown' &&
      pieces.some(({ rows }) => rows) && { more: true as const }),
    unknown: said
      .filter(one => one.as === 'unknown' && !isPerhaps(one))
      .map(({ text }) => text),
    ...(perhaps.length && { perhaps }),
    ticket: pieces.find(({ as }) => as === 'ticket')?.text ?? null,
    web,
    connection: found?.parts ?? null,
  };
}

const linesOf = (text: string): string[] =>
  text
    .split(/\n+/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

/** Each line by itself, but for one that only says which rows are meant. */
function joined(lines: string[], names: Names, index: Index): ReadLine[] {
  const out: Array<{ line: string; read: ReadLine }> = [];
  for (const line of lines) {
    const read = readWith(line, names, index);
    const before = out.at(-1);
    // "Where region is 3" on a line of its own is no question.
    const goesOn = read.more || /^(where|whose)\b[^?]*$/i.test(line);
    if (goesOn && before?.read.kind === 'rule') {
      const both = `${before.line} ${line}`;
      const together = readWith(both, names, index);
      if (together.kind === 'rule') {
        out[out.length - 1] = { line: both, read: together };
        continue;
      }
    }
    out.push({ line, read });
  }
  return out.map(({ read }) => read);
}

/** Reads what somebody typed or pasted: a sentence, a ticket, several lines,
 *  a connection over several lines with a greeting around it. */
export function readText(text: string, names: Names): ReadLine[] {
  const index = new Index(names);
  const request = requestIn(text);
  if (request) {
    const { network, rest } = request;
    return [
      { ...EMPTY, kind: 'network', network },
      ...joined(linesOf(rest), names, index),
    ];
  }
  // Settings such as DB_HOST=... make sense only together.
  const whole = /\n/.test(text) ? readConnection(text, true) : null;
  if (!whole) return joined(linesOf(text), names, index);
  const besides = joined(linesOf(whole.rest), names, index).filter(
    ({ kind, asks }) =>
      ['web', 'refused'].includes(kind) ||
      (kind === 'rule' &&
        asks.some(({ places, like }) => places.length || like))
  );
  return [
    { ...EMPTY, kind: 'connection', connection: whole.parts },
    ...besides,
  ];
}
