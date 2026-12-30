import { columnId } from 'src/app/shared/access/real-values';
import { HEALTH } from 'src/app/adf-data-masking/column-state';
import { givesReal } from 'src/app/shared/rules/rule-values';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import type { Decisions, Question } from 'src/app/adf-rules/questions.service';
import type { RuleBook } from 'src/app/shared/rules/rule-book';
import { namesOf } from 'src/app/shared/rules/rule-text';
import { adminsText } from 'src/app/shared/rules/admins';
import type { Api, Kind, Proof, Rule } from 'src/app/shared/rules/rules.types';
import type { Say } from 'src/app/shared/rules/say';
import {
  Tone,
  kindName,
  kindNames,
  listed,
  withoutReason,
} from 'src/app/shared/rules/sentence';
import type { BaselineControl } from '../compliance.types';

/** Which check of the baseline a line belongs to; its reference is printed. */
export type Topic = 'access' | 'values' | 'undecided' | 'record' | 'noKey';

export interface AuditLine {
  id: string;
  text: string;
  /** In the words of a person. */
  quote?: string;
  mark?: Tone;
  known: string;
  /** Below it: by whom, until when. */
  more?: string;
  topic: Topic | null;
  /** Nobody reads it, and it names people for life. */
  band?: boolean;
  /** Somebody was asked and has not answered. */
  question?: { id: number; who: string };
  /** It can be tried from here. */
  canTry?: boolean;
}

export interface Audit {
  headline: string;
  holds: AuditLine[];
  open: AuditLine[];
}

export interface AuditFacts {
  book: RuleBook;
  decisions: Decisions | null;
  /** Tables with personal data, by the name of their API. */
  personal: ReadonlyMap<string, readonly string[]>;
  /** AI agents that read a table with one of these keys, by name. Left out
   *  while that is not known. */
  agents?(api: string, table: string | null, keys: string[]): string[];
  /** The API the report is about; null: all of them. */
  service: string | null;
  /** When this was worked out. */
  at: string;
  /** Calls are written down since then. */
  since: string | null;
  /** What the check of the baseline says about that record. */
  record: Recorded;
  /** What a call without a key got; null: nobody tried. */
  withoutKey(api: Api): Proof | null;
  /** Whether a press can try it. */
  canTry(api: Api): boolean;
  /** Columns somebody marked as not personal without saying why. */
  unexplained: MaskedColumn[];
  /** Columns that are likely health data, and nobody has decided about them. */
  health: MaskedColumn[];
  /** "today 06:00", "December 25" */
  when(at: string | Date): string;
  day(day: string | Date): string;
}

/** `all`: every read. `calls`: only what comes in as a call. `gaps`: calls are
 *  missing. */
export type Recorded = 'all' | 'calls' | 'gaps';

/** The first page and the checks below it say the same, because both go by the
 *  check. */
export function recordedOf(controls: BaselineControl[]): Recorded {
  const { status, code } =
    controls.find(({ id }) => id === 'platform.audit') ?? {};
  if (code === 'request_log_stopped') return 'gaps';
  return status === 'pass' && code === 'logstash' ? 'all' : 'calls';
}

const STRICT = ['national_id', 'tax_id', 'passport_number', 'drivers_license'];
const FREE = 'free_text_pii';
/** More tables than this are counted: the report below has them all. */
const MOST_TABLES = 8;
const MOST_COLUMNS = 3;

/** Numbers for life first, then health data. */
const strictest = (kinds: Kind[]) =>
  kinds.some(kind => STRICT.includes(kind))
    ? 0
    : kinds.includes(HEALTH)
      ? 1
      : 2;

/** What holds, how that is known, and what does not or is not known. All of it
 *  comes from the rules; nothing is judged here. */
export function auditOf(facts: AuditFacts, say: Say): Audit {
  const { book, decisions, service, at, since, when, day } = facts;
  const t = (key: string, fill?: Record<string, string | number>, n?: number) =>
    say.text(`compliance.audit.${key}`, fill, n);
  const holds: AuditLine[] = [];
  const open: AuditLine[] = [];
  const worked = t('known.worked', { at: when(at) });
  const tried = ({ at: then }: Proof) => t('known.tried', { at: when(then) });

  const apis = book.apis.filter(
    api => api.on && (service ? api.name === service : true)
  );
  /** With the AI agents that come in through one of the keys. */
  const namesIn = (rule: Rule, api: Api): string[] => {
    const keys = rule.callers.map(c => c.name);
    return [
      ...new Set([
        ...keys,
        ...(book.seat(rule.who)?.callers.flatMap(c => c.through) ?? []),
        ...(facts.agents?.(api.name, rule.table, keys) ?? []),
      ]),
    ];
  };
  const who = (rule: Rule, api: Api) =>
    namesOf(
      namesIn(rule, api).map(name => ({ name })),
      book.seat(rule.who)?.role.name ?? '',
      say
    );

  // Tables with personal data: nobody's first, then by how strict they are.
  const places = apis.flatMap(api =>
    [...new Set(facts.personal.get(api.name) ?? [])].map(table => ({
      api,
      table,
      kinds: book.kinds(api, table),
      closed: book.closed(api, table),
    }))
  );
  const closed = places
    .filter(place => place.closed)
    .sort((a, b) => strictest(a.kinds) - strictest(b.kinds));
  for (const { api, table, kinds } of closed) {
    const proof = book.closedProof(api, table);
    if (proof?.result === 'not-refused') {
      open.push({
        id: `in-${api.name}-${table}`,
        text: t('letIn', { table }),
        mark: 'no',
        known: tried(proof),
        topic: 'access',
      });
      continue;
    }
    holds.push({
      id: `closed-${api.name}-${table}`,
      text: [
        t('closed', { table }),
        adminsText(book, say, api, table).replace(/.$/, '$&.'),
      ]
        .filter(Boolean)
        .join(' '),
      ...(proof && { mark: 'on' as const }),
      known: proof ? tried(proof) : worked,
      topic: 'access',
      band: strictest(kinds) === 0,
    });
  }

  /** "treatment", or how many where they are more than a line holds. */
  const columnsIn = (columns: Array<{ column: string }>): string =>
    columns.length > MOST_COLUMNS
      ? t('columns', { n: columns.length }, columns.length)
      : say.list(columns.map(({ column }) => column));
  const readers = (api: Api, table: string) =>
    book.seats.flatMap(({ who: seat, callers }) => {
      const rule = book.rule(seat, api, table);
      return rule?.verbs.includes('read') && callers.some(({ works }) => works)
        ? [rule]
        : [];
    });
  const read = places
    .filter(place => !place.closed)
    .map(place => ({ ...place, rules: readers(place.api, place.table) }))
    .filter(({ rules }) => rules.length)
    .sort(
      (a, b) =>
        strictest(a.rules.flatMap(({ values }) => values?.real ?? [])) -
          strictest(b.rules.flatMap(({ values }) => values?.real ?? [])) ||
        strictest(a.kinds) - strictest(b.kinds)
    );
  for (const { api, table, rules } of read.slice(0, MOST_TABLES)) {
    const parts = rules.map(rule => {
      const { real = [], covered = [], open: waits = [] } = rule.values ?? {};
      return t(
        real.length
          ? 'by.real'
          : covered.length
            ? waits.length
              ? 'by.coveredOpen'
              : 'by.covered'
            : waits.length
              ? 'by.undecided'
              : 'by.plain',
        {
          who: who(rule, api),
          kinds: kindNames(real, say),
          columns: columnsIn(waits),
        }
      );
    });
    const proofs = rules.map(({ proof }) => proof);
    const bad = proofs.find(proof => proof && proof.result !== 'as-said');
    const good = proofs.every(proof => proof?.result === 'as-said')
      ? proofs[0]
      : null;
    holds.push({
      id: `read-${api.name}-${table}`,
      text: t('readBy', { table, who: say.list(parts) }),
      ...(good && { mark: 'on' as const }),
      known: good ? tried(good) : worked,
      topic: 'access',
    });
    if (bad) {
      open.push({
        id: `broken-${api.name}-${table}`,
        text: t(bad.result === 'broken' ? 'noAnswer' : 'letIn', { table }),
        mark: 'no',
        known: tried(bad),
        topic: 'access',
      });
    }
  }
  if (read.length > MOST_TABLES) {
    const n = read.length - MOST_TABLES;
    holds.push({
      id: 'read-more',
      text: t('readMore', { n }, n),
      known: worked,
      topic: 'access',
    });
  }

  // Likely health data is not among the tables above before somebody decides.
  const likely = apis.flatMap(api => {
    const here = facts.health.filter(({ service }) => service === api.name);
    return [...new Set(here.map(({ table }) => table))].map(table => {
      const columns = here.filter(one => one.table === table);
      const names = book.seats
        .filter(({ callers }) => callers.some(({ works }) => works))
        .flatMap(({ who: seat }) => {
          const got = book.canRead(seat, api, table);
          return got &&
            columns.some(({ column }) =>
              [...got.open, ...got.real].includes(column)
            )
            ? [who(got.rule, api)]
            : [];
        });
      return { api, table, columns, names };
    });
  });
  for (const { api, table, columns, names } of likely.filter(
    ({ names }) => names.length
  )) {
    holds.push({
      id: `health-${api.name}-${table}`,
      text: t('health', {
        table,
        columns: columnsIn(columns),
        who: say.list(names),
      }),
      known: worked,
      more: t('known.undecided'),
      topic: 'undecided',
    });
  }
  const unread = likely.filter(({ names }) => !names.length);
  if (unread.length) {
    holds.push({
      id: 'health-nobody',
      text: t('healthNobody', {
        tables: listed(
          unread.map(({ table }) => table),
          say,
          true
        ),
      }),
      known: worked,
      more: t('known.undecided'),
      topic: 'undecided',
    });
  }

  // Reasons that somebody gave for real values.
  const names = new Set(apis.map(({ name }) => name));
  for (const yes of decisions?.yes ?? []) {
    if (!names.has(yes.service) || !yes.stillSo || !givesReal(yes)) continue;
    const { why, saidOn } = yes as { why?: string; saidOn?: string };
    holds.push({
      id: `yes-${yes.id}`,
      text: t('reason', {
        who: book.seat(yes.who)?.role.name ?? yes.who,
        kind: kindName(yes.kind, say),
        api: book.api(yes.service)?.label ?? yes.service,
      }),
      ...(why && { quote: why }),
      known: saidOn
        ? t('known.yesOn', { by: yes.by, on: day(saidOn) })
        : t('known.yes', { by: yes.by }),
      ...(yes.until && { more: t('known.again', { on: day(yes.until) }) }),
      topic: 'values',
    });
  }

  // A call without a key, where it was tried.
  const without = apis.map(api => ({ api, proof: facts.withoutKey(api) }));
  const named = (some: typeof without) =>
    listed(
      some.map(({ api }) => api.label),
      say
    );
  const got = without.filter(({ proof }) => proof?.result === 'not-refused');
  const refused = without.filter(({ proof }) => proof?.result === 'as-said');
  const untried = without.filter(({ proof }) => !proof);
  if (got.length) {
    open.push({
      id: 'no-key-got',
      text: t('noKeyGot', { apis: named(got) }),
      mark: 'no',
      known: tried(got[0].proof as Proof),
      topic: 'noKey',
    });
  }
  if (refused.length) {
    holds.push({
      id: 'no-key-refused',
      text:
        refused.length === apis.length
          ? t('noKey')
          : t('noKeyFrom', { apis: named(refused) }),
      mark: 'on',
      known: tried(refused[0].proof as Proof),
      topic: 'noKey',
    });
  }
  if (untried.length) {
    open.push({
      id: 'no-key',
      text:
        untried.length === apis.length
          ? t('noKeyUnknown')
          : t('noKeyUnknownFrom', { apis: named(untried) }),
      known: t('known.notTried'),
      topic: 'noKey',
      ...(untried.some(({ api }) => facts.canTry(api)) && { canTry: true }),
    });
  }
  if (since) {
    const { record } = facts;
    const known = t('known.since', { on: day(since) });
    if (record === 'gaps') {
      open.push({
        id: 'record',
        text: t('recordGaps'),
        known,
        topic: 'record',
      });
    } else {
      holds.push({
        id: 'record',
        text: t(record === 'all' ? 'record' : 'recordCalls'),
        known,
        topic: 'record',
      });
    }
    if (record === 'gaps') {
      open.push({
        id: 'record-inside',
        text: t('recordInside'),
        known: t('known.notWritten'),
        topic: 'record',
      });
    }
  }

  // ---- open ----

  const asked = (fits: (question: Question) => boolean) => {
    const found = decisions?.questions.find(
      one => one.state === 'open' && fits(one)
    );
    return found
      ? {
          known: t('known.asked', {
            who: found.contact.name ?? '',
            at: when(found.askedAt),
          }),
          question: { id: found.id, who: found.contact.name ?? '' },
        }
      : null;
  };
  for (const api of apis) {
    for (const { who: seat, callers } of book.seats) {
      const rule = book.rule(seat, api);
      const missing =
        rule && callers.some(({ works }) => works) ? withoutReason(rule) : [];
      if (!rule || !missing.length) continue;
      open.push({
        id: `why-${seat}-${api.name}`,
        text: t(rule.callers.length > 1 ? 'whyMany' : 'why', {
          who: who(rule, api),
          kinds: kindNames(missing, say),
          api: api.label,
        }),
        mark: 'un',
        topic: 'values',
        ...(asked(
          ({ service: at_, items }) =>
            at_ === api.name && items.some(item => item.who === seat)
        ) ?? { known: t('known.noReason') }),
      });
    }
    // Marked without a reason is decided, and still a question.
    const why = facts.unexplained.filter(
      ({ service: at_ }) => at_ === api.name
    );
    const ids = new Set(why.map(columnId));
    const waiting = book
      .toCheck(api)
      .now.filter(column => !ids.has(columnId(column))).length;
    for (const column of why.slice(0, MOST_COLUMNS)) {
      open.push({
        id: `marked-${column.id}`,
        text: t('whyNot', { column: `${column.table}.${column.column}` }),
        mark: 'un',
        topic: 'undecided',
        known: column.decidedBy
          ? t('known.markedBy', {
              by: column.decidedBy,
              on: column.decidedAt ? when(column.decidedAt) : '',
            })
          : t('known.marked'),
      });
    }
    if (why.length > MOST_COLUMNS) {
      const n = why.length - MOST_COLUMNS;
      open.push({
        id: `marked-more-${api.name}`,
        text: t('whyNotMore', { n, api: api.label }, n),
        mark: 'un',
        topic: 'undecided',
        known: t('known.marked'),
      });
    }
    if (waiting) {
      open.push({
        id: `undecided-${api.name}`,
        text: t('undecided', { n: waiting, api: api.label }, waiting),
        mark: 'un',
        topic: 'undecided',
        ...(asked(
          ({ service: at_, items }) =>
            at_ === api.name && items.some(({ who, kind }) => !who && !kind)
        ) ?? { known: t('known.undecided') }),
      });
    }
  }
  const typed = places.filter(({ kinds }) => kinds.includes(FREE));
  if (typed.length) {
    open.push({
      id: 'typed',
      text: t('typed', {
        tables: listed(
          typed.map(({ table }) => table),
          say
        ),
      }),
      known: t('known.never'),
      topic: null,
    });
  }
  open.push({
    id: 'outside',
    text: t(since ? 'outsideSince' : 'outside', {
      on: since ? day(since) : '',
    }),
    known: t('known.never'),
    topic: null,
  });

  return {
    headline: t('headline.scope', {
      scope: service
        ? (book.api(service)?.label ?? service)
        : t('headline.allApis'),
      text: headline(),
    }),
    holds,
    open,
  };

  /** The strictest that nobody reads, and who gets real values. */
  function headline(): string {
    const strict = closed.filter(({ kinds }) => strictest(kinds) === 0);
    const first = holds.some(({ band }) => band)
      ? t('headline.closed', {
          tables: listed(
            strict
              .filter(({ api, table }) =>
                holds.some(({ id }) => id === `closed-${api.name}-${table}`)
              )
              .map(({ table }) => table),
            say,
            true
          ),
        })
      : '';
    const real = new Map<string, { api: Api; rule: Rule; kinds: Set<Kind> }>();
    let known = false;
    const waits = new Set<string>();
    for (const { api, rules } of read) {
      for (const rule of rules) {
        known ||= !!rule.values;
        rule.values?.open.forEach(({ table, column }) =>
          waits.add(`${table}.${column}`)
        );
        if (!rule.values?.real.length) continue;
        const one = real.get(rule.who) ?? {
          api,
          rule,
          kinds: new Set<Kind>(),
        };
        rule.values.real.forEach(kind => one.kinds.add(kind));
        real.set(rule.who, one);
      }
    }
    const kinds = [
      ...new Set([...real.values()].flatMap(one => [...one.kinds])),
    ].sort((a, b) => strictest([a]) - strictest([b]));
    // As everywhere: an AI agent counts beside the key it comes in with.
    const callers = [
      ...new Set(
        [...real.values()].flatMap(({ api, rule }) => namesIn(rule, api))
      ),
    ];
    const second = real.size
      ? t(
          'headline.sees',
          {
            who:
              callers.length === 1
                ? callers[0]
                : t('headline.callers', { n: callers.length }, callers.length),
            // "or", where nobody reads all of these.
            kinds: listed(
              kinds.map(kind => kindName(kind, say)),
              say,
              ![...real.values()].some(one => one.kinds.size === kinds.length)
            ),
          },
          callers.length || 1
        )
      : known
        ? waits.size
          ? t('headline.noRealOpen', { n: waits.size }, waits.size)
          : t('headline.noReal')
        : '';
    return (
      [first, second].filter(Boolean).join(' ') ||
      t(places.length ? 'headline.plain' : 'headline.nothing')
    );
  }
}

/** "45 CFR" for "45 CFR 164.502(b)" and "45 CFR 164.312(b)": said once, above
 *  them. Empty where they have nothing in common. */
export function commonStart(refs: string[]): string {
  const [first = '', ...rest] = [...new Set(refs)].map(ref => ref.split(' '));
  const words: string[] = [];
  for (const [i, word] of [...first].entries()) {
    if (i === first.length - 1 || !rest.every(ref => ref[i] === word)) break;
    words.push(word);
  }
  return words.join(' ');
}
