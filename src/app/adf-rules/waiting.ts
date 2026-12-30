import type { NewsItem } from '../shared/news/news.types';
import type { StoppedKey } from '../adf-home/df-home-health/df-stopped-keys.service';
import type { RuleBook } from '../shared/rules/rule-book';
import type { Say } from '../shared/rules/say';
import { givesReal } from '../shared/rules/rule-values';
import { kindName, listed } from '../shared/rules/sentence';
import {
  Door,
  callerDoor,
  columnsDoor,
  reasonDoor,
  stopDoor,
} from '../shared/shell/doors';
import { ColumnRef, columnId } from '../shared/access/real-values';
import { namesOf } from '../shared/rules/rule-text';
import type { Decisions, Question } from './questions.service';

/** One line of what this person has to do. */
export interface Waiting {
  id: string;
  text: string;
  detail: string;
  /** Where it is done; or `apply`, a question to put live. */
  door: Door | null;
  action: string;
  apply?: number;
  /** Somebody is hit by it now: a key stopped today, or a caller that gets
   *  errors or is turned down. The first page can begin with it. */
  now?: 'stopped' | 'failing' | 'refused';
  /** Can be put away until something new of it happens. */
  news?: NewsItem;
}

export interface Known {
  book: RuleBook;
  decisions: Decisions | null;
  news: readonly NewsItem[];
  stopped: readonly StoppedKey[];
  /** The baseline to hold against, and how many of its checks of the highest
   *  level are open. */
  baseline?: { name: string; n: number } | null;
  /** "today 14:02" */
  when?: (at: Date) => string;
}

const BASELINE = '/api-security/compliance';
/** More callers than this are one line. */
const FEW_HELD = 3;
const REVIEW = '/api-security/data-masking';
const DAY = 86_400_000;

const URGENT: Array<Waiting['now']> = [
  'stopped',
  'failing',
  'refused',
  undefined,
];
const urgency = ({ now }: Waiting) => URGENT.indexOf(now);
const isToday = (by: StoppedKey['by']): boolean =>
  !!by && Date.now() - by.at.getTime() < DAY;

/** "real names and mail addresses" */
function askedFor({ items }: Question, say: Say): string {
  const kinds = [
    ...new Set(
      items.flatMap(({ kind, answer }) => (kind && answer ? kind : []))
    ),
  ];
  return listed(
    kinds.map(kind => kindName(kind, say)),
    say
  );
}

/**
 * What waits for the person who is signed in. What hits somebody now comes
 * first: keys stopped today, calls that go wrong, columns held back. Then
 * answers to put live, reasons whose day has come, columns nobody else decides
 * about, keys stopped before.
 */
export function waitingOf(
  { book, decisions, news, stopped, baseline, when }: Known,
  say: Say
): Waiting[] {
  const answers = (decisions?.questions ?? [])
    .filter(({ waitsFor }) => waitsFor === 'administrator')
    .map((question): Waiting => {
      const why = question.items.find(({ why }) => why)?.why;
      const who = [
        ...new Set(question.items.flatMap(({ role }) => role ?? [])),
      ];
      return {
        id: `answer-${question.id}`,
        text: say.text('rules.wait.answer', {
          by: question.answeredBy ?? question.contact.name ?? '',
          what: askedFor(question, say),
          who: listed(who, say),
        }),
        detail: why ? `“${why}”` : '',
        door: null,
        action: say.text('rules.wait.apply'),
        apply: question.id,
      };
    });
  const due = (decisions?.yes ?? [])
    .filter(yes => yes.due && givesReal(yes))
    .map(
      (yes): Waiting => ({
        id: `due-${yes.id}`,
        text: say.text('rules.wait.due', {
          who: book.seat(yes.who)?.role.name ?? yes.who,
          what: kindName(yes.kind, say),
        }),
        detail: say.text('rules.wait.dueBy', { by: yes.by }),
        door: reasonDoor({ caller: yes.who, api: yes.service }),
        action: say.text('rules.wait.answerIt'),
      })
    );
  const events = news
    .filter(({ tone }) => tone === 'needs')
    .map(
      (item): Waiting => ({
        id: item.id,
        text: item.text,
        detail: item.detail ?? '',
        door: item.link
          ? { path: item.link, ...(item.query && { query: item.query }) }
          : null,
        action: item.action || say.text('rules.wait.open'),
        ...(item.kind === 'failed' && { now: 'failing' as const }),
        ...(item.kind === 'refused' && { now: 'refused' as const }),
        ...(item.kind === 'stopped' &&
          stopped.some(
            ({ id, by }) => id === Number(item.query?.['key']) && isToday(by)
          ) && { now: 'stopped' as const }),
        news: item,
      })
    )
    .sort((a, b) => urgency(a) - urgency(b));
  // How many is said there, where what they are is seen as well.
  const checks: Waiting[] = baseline?.n
    ? [
        {
          id: 'baseline',
          text: say.text('rules.wait.baseline', baseline, baseline.n),
          detail: '',
          door: { path: BASELINE, query: { at: 'open' } },
          action: say.text('rules.wait.open'),
        },
      ]
    : [];
  const keys = stoppedKeys();
  return [
    ...keys.filter(({ now }) => now),
    ...events,
    ...heldBack(book, say),
    ...answers,
    ...due,
    ...undecided(book, say),
    ...keys.filter(({ now }) => !now),
    ...checks,
  ];

  function stoppedKeys(): Waiting[] {
    // A line of its own for each key; what is only told adds to it.
    const told = new Map(
      news.flatMap(({ kind, tone, text, query }) =>
        kind === 'stopped' && query?.['key']
          ? [[Number(query['key']), { tone, text }] as const]
          : []
      )
    );
    return stopped
      .filter(({ id }) => told.get(id)?.tone !== 'needs')
      .map(({ id, name, by }): Waiting => {
        const text = say.text('rules.wait.stopped', { name });
        const since = told.get(id)?.text;
        const today = isToday(by);
        const agents = (
          book.seats
            .flatMap(({ callers }) => callers)
            .find(caller => caller.id === `key:${id}`)?.through ?? []
        ).filter(agent => agent !== name);
        return {
          id: `stopped-${id}`,
          text,
          detail: [
            by &&
              when &&
              say.text(`rules.wait.stoppedBy.${by.key}`, {
                name: by.name ?? '',
                when: when(by.at),
              }),
            by?.note && `“${by.note}”`,
            agents.length &&
              say.text('rules.wait.stoppedThrough', {
                names: say.list(agents),
              }),
            since?.startsWith(`${text}. `) &&
              `${since.slice(text.length + 2)}.`,
          ]
            .filter(Boolean)
            .join(' '),
          door: today ? stopDoor(id) : callerDoor(`key:${id}`),
          action: say.text('rules.wait.open'),
          ...(today && { now: 'stopped' as const }),
        };
      });
  }
}

/** Columns that somebody has to say something about, and nobody was asked:
 *  whoever decides about the API is asked, else it is up to administrators. */
function undecided(book: RuleBook, say: Say): Waiting[] {
  const open = book.apis.flatMap(api => {
    const about = book.about(api);
    const n = book.toCheck(api).now.length;
    return about?.covered && n && !about.asked ? [{ api, about, n }] : [];
  });
  const own = open.filter(({ about }) => !about.deciders.length);
  const n = own.reduce((sum, one) => sum + one.n, 0);
  return [
    ...(own.length
      ? [
          {
            id: 'undecided',
            text: say.text(
              'rules.wait.undecided',
              {
                n,
                apis: listed(
                  own.map(({ api }) => api.label),
                  say
                ),
              },
              n
            ),
            detail: '',
            door: {
              path: REVIEW,
              query: {
                filter: 'check',
                ...(own.length === 1 && { service: own[0].api.name }),
              },
            } as Door,
            action: say.text('rules.wait.decide'),
          },
        ]
      : []),
    ...open
      .filter(({ about }) => about.deciders.length)
      .map(({ api, about, n: waits }) => ({
        id: `ask-${api.name}`,
        text: say.text(
          'rules.wait.undecided',
          { n: waits, apis: api.label },
          waits
        ),
        detail: say.text('rules.table.decides', {
          names: say.list(
            about.deciders.map(({ name }) => name),
            true
          ),
        }),
        door: reasonDoor({ api: api.name }),
        action: say.text('rules.wait.ask', { who: about.deciders[0].name }),
      })),
  ];
}

/** Columns that callers who work get nothing of, or only a stand-in, until
 *  somebody has decided about them. One line for each caller; an API whose
 *  decider was asked waits for that person. */
function heldBack(book: RuleBook, say: Say): Waiting[] {
  const found = new Map<string, ColumnRef[]>();
  for (const api of book.apis) {
    if (book.about(api)?.asked) continue;
    // Those that reach somebody are counted already.
    const told = new Set(book.toCheck(api).now.map(columnId));
    for (const { who, column } of book.facts.values?.waits?.(api.name) ?? []) {
      if (told.has(columnId(column))) continue;
      if (!book.seat(who)?.role.callers.some(({ works }) => works)) continue;
      found.set(who, [...(found.get(who) ?? []), column]);
    }
  }
  const lines = [...found].map(([who, columns]) => {
    const { service, table } = columns[0];
    const seat = book.seat(who);
    return {
      name: namesOf(seat?.callers ?? [], seat?.role.name ?? who, say),
      n: columns.length,
      door: columnsDoor({
        caller: seat?.callers[0]?.id ?? who,
        api: service,
        table,
      }),
    };
  });
  const text = (names: string, n: number) =>
    say.text('rules.wait.held', { who: names, n }, n);
  const action = say.text('rules.wait.decide');
  if (lines.length > FEW_HELD) {
    const all = [...found.values()].flat().map(columnId);
    return [
      {
        id: 'held',
        text: text(say.list(lines.map(({ name }) => name)), new Set(all).size),
        detail: '',
        door: lines[0].door,
        action,
      },
    ];
  }
  return lines.map(({ name, n, door }) => ({
    id: `held-${door.query?.['caller'] ?? name}`,
    text: text(name, n),
    detail: '',
    door,
    action,
  }));
}

/** Who has a question without an answer, by person. */
export interface Others {
  text: string;
  questions: number[];
  /** Of one person, whose first name goes on the button. */
  name: string;
}

export function othersOf(
  decisions: Decisions | null,
  day: (at: string) => string,
  say: Say
): Others | null {
  const open = (decisions?.questions ?? []).filter(
    ({ state }) => state === 'open'
  );
  if (!open.length) return null;
  const people = new Map<number, Question[]>();
  for (const question of open) {
    const { contactId } = question.contact;
    people.set(contactId, [...(people.get(contactId) ?? []), question]);
  }
  const each = [...people.values()].map(asked => ({
    name: asked[0].contact.name ?? '',
    n: asked.length,
    // The oldest is the one that waits.
    since: asked.map(({ askedAt }) => askedAt).sort()[0],
  }));
  const shown = each
    .slice(0, 2)
    .map(({ name, n, since }) =>
      say.text('rules.others.asked', { who: name, n, since: day(since) }, n)
    );
  const more = each.length - shown.length;
  return {
    text: [
      ...shown,
      ...(more ? [say.text('rules.others.more', { n: more }, more)] : []),
    ].join(' '),
    questions: open.map(({ id }) => id),
    name: each.length === 1 ? each[0].name.split(' ')[0] : '',
  };
}

/** The line across an API: who was asked about it and when. */
export function askedText(
  api: string,
  decisions: Decisions | null,
  day: (at: string) => string,
  say: Say
): string {
  const open = (decisions?.questions ?? []).filter(
    ({ state, service }) => state === 'open' && service === api
  );
  if (!open.length) return '';
  const { contact, askedAt, items } = open[open.length - 1];
  const columns = items
    .filter(({ kind }) => !kind)
    .reduce((sum, item) => sum + item.columns.length, 0);
  const fill = { who: contact.name ?? '', since: day(askedAt) };
  return columns
    ? say.text('rules.others.askedColumns', { ...fill, n: columns }, columns)
    : say.text('rules.others.askedWhy', fill);
}
