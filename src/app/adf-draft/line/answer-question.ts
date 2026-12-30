import {
  agentsWithKeys,
  type AgentWithKeys,
} from 'src/app/shared/access/who-reads';
import type { WhoReads } from 'src/app/shared/access/who-reads.service';
import { adminsText } from 'src/app/shared/rules/admins';
import type { RuleBook } from 'src/app/shared/rules/rule-book';
import type { Api, Rule, Verb } from 'src/app/shared/rules/rules.types';
import { Say, textOf } from 'src/app/shared/rules/say';
import { listed, sentenceOf } from 'src/app/shared/rules/sentence';
import { rulesDoor, showDoor } from 'src/app/shared/shell/doors';
import type { PaletteEntry } from 'src/app/shared/shell/palette/palette-index';
import type { About, Place } from './read-text';

/** More places than so many are for the page of rules. */
const MOST = 3;

export interface Answering {
  book: RuleBook;
  say: Say;
  /** Whoever asks is an administrator without limits. */
  full: boolean;
  /** Whoever asks speaks of themselves or of administrators. */
  admins?: boolean;
}

interface Spot {
  api: Api;
  table: string | null;
}

const spotsOf = (places: readonly Place[], book: RuleBook): Spot[] =>
  places
    .flatMap(({ apis, table }) =>
      apis.flatMap(name => {
        const api = book.api(name);
        return api ? [{ api, table }] : [];
      })
    )
    .slice(0, MOST);

const without = (rule: Rule): Rule => ({ ...rule, values: null, limit: null });

/** The tables it reads by name, where the list is read. */
const readsOf = (
  id: string,
  api: Api,
  book: RuleBook
): readonly string[] | null => {
  const { state, names } = book.tables(api);
  return state === 'ready'
    ? names.filter(table => book.rule(id, api, table)?.verbs.includes('read'))
    : null;
};

/** Everything somebody gets, in the words of the rules. */
function allOf(id: string, who: string, { book, say }: Answering): string {
  const apis = book.apis.filter(api => book.rule(id, api)?.verbs.length);
  if (!apis.length) return say.text('draft.line.getsNothing', { who });
  const shown = apis.slice(0, MOST - 1);
  const more = apis.length - shown.length;
  const parts = shown.map((api, i) => {
    const rule = book.rule(id, api) as Rule;
    return sentenceOf(
      without(rule),
      {
        api,
        ...(!i && { who }),
        reads: rule.span?.names ?? readsOf(id, api, book),
        tables: book.tables(api).names,
        inApi: apis.length > 1,
      },
      say
    );
  });
  const text = textOf(
    parts.reduce((main, next) => say('rules.and', { main, next }))
  );
  return more ? say.text('draft.line.moreApis', { text, n: more }, more) : text;
}

function callerAnswers(
  id: string,
  { verbs, places }: About,
  asked: Answering
): PaletteEntry[] {
  const { book, say, full } = asked;
  const seat = book.seat(id);
  if (!seat) return [];
  const caller = seat.callers.find(one => one.id === id);
  const who = caller?.name ?? seat.role.name;
  const all = allOf(id, who, asked);
  const spots = spotsOf(places, book);
  const still = (text: string) =>
    caller && !caller.works
      ? say.text('draft.line.stopped', { who, text })
      : null;
  const answer = (
    label: string,
    { api, table }: Partial<Spot> = {}
  ): PaletteEntry => ({
    id: `line-answer-${id}-${api?.name ?? ''}-${table ?? ''}`,
    kind: 'answer',
    label,
    type: say.text('draft.line.toRule'),
    ...rulesDoor({ caller: id, api: api?.name, table }),
  });
  if (!spots.length) return [answer(still(all) ?? `${all}.`)];
  return spots.flatMap(({ api, table }) => {
    const rule = book.rule(id, api, table) as Rule;
    const has = rule.verbs;
    const sentence = has.length
      ? textOf(
          sentenceOf(
            rule,
            {
              api,
              who,
              reads: rule.span?.names ?? readsOf(id, api, book),
              tables: book.tables(api).names,
              inApi: book.apis.length > 1,
            },
            say
          )
        )
      : all;
    const yes = verbs.every(verb => has.includes(verb));
    return [
      answer(
        still(sentence) ??
          say.text(`draft.line.${yes ? 'yes' : 'no'}`, { text: sentence }),
        { api, table }
      ),
      ...(full && caller?.works && table !== null
        ? [
            {
              id: `line-try-${id}-${api.name}-${table}`,
              kind: 'answer' as const,
              label: say.text('draft.line.tryAs', { who }),
              ...showDoor({ caller: id, api: api.name, table }),
            },
          ]
        : []),
    ];
  });
}

/** "Who can change claims": everybody with that right who can use it now.
 *  Who reads is answered with every way there is, by `PaletteAnswersService`. */
function whoCan(
  verbs: readonly Verb[],
  { api, table }: Spot,
  { book, say }: Answering
): PaletteEntry {
  const names = book.seats
    .filter(({ who }) => {
      const has = book.rule(who, api, table)?.verbs ?? [];
      return verbs.every(verb => has.includes(verb));
    })
    .flatMap(({ callers }) =>
      callers.filter(({ works }) => works).map(({ name }) => name)
    );
  const does = say.text(
    `rules.does.${verbs.join('_')}`,
    { what: table ?? api.label },
    2
  );
  return {
    id: `line-who-${api.name}-${table ?? ''}`,
    kind: 'answer',
    label: names.length
      ? say.text('draft.line.whoCan', {
          who: listed([...new Set(names)], say),
          does,
          api: api.label,
        })
      : say.text('draft.line.nobodyCan', { does, api: api.label }),
    type: say.text('draft.line.toRule'),
    ...rulesDoor({ api: api.name, table }),
  };
}

/** Questions about who gets what, from the rules as they stand. Empty where
 *  they do not say it. */
export function answersOf(about: About, asked: Answering): PaletteEntry[] {
  const { who, strangers, verbs, places } = about;
  if (who.length) {
    return who.flatMap(id => callerAnswers(id, about, asked));
  }
  const { book, say, full } = asked;
  const spots = spotsOf(places, book);
  if (strangers.length) {
    // Some callers may be hidden from an administrator with limits.
    return full
      ? spots.map(({ api, table }) => ({
          id: `line-stranger-${api.name}-${table ?? ''}`,
          kind: 'answer' as const,
          label: say.text('draft.line.nobodyCalled', { who: strangers[0] }),
          type: say.text('draft.line.whoThen', { what: table ?? api.label }),
          ...rulesDoor({ api: api.name, table }),
        }))
      : [];
  }
  if (asked.admins && full) {
    return spots.flatMap(({ api, table }) => {
      const text = adminsText(book, say, api, table ?? undefined);
      return text
        ? [
            {
              id: `line-admins-${api.name}-${table ?? ''}`,
              kind: 'answer' as const,
              label: `${text}.`,
              ...rulesDoor({ api: api.name, table }),
            },
          ]
        : [];
    });
  }
  return verbs.includes('read')
    ? []
    : spots.map(spot => whoCan(verbs, spot, asked));
}

/** "Can Data agent read members", for an agent that has no role of its own but
 *  comes in with keys. */
export function agentAnswer(
  name: string,
  readers: WhoReads,
  api: string,
  say: Say
): PaletteEntry {
  const agent = readers.agents?.find(one => one.name === name);
  const [withKeys]: AgentWithKeys[] = agentsWithKeys({
    agents: agent ? [agent] : [],
  });
  const key = !readers.agents
    ? 'agentUnknown'
    : withKeys
      ? 'agentReads'
      : agent
        ? 'agentAdmin'
        : 'agentNot';
  return {
    id: `line-agent-${readers.service}-${readers.table}`,
    kind: 'answer',
    label: say.text(
      `draft.line.${key}`,
      {
        who: name,
        table: readers.table,
        api,
        keys: listed(withKeys?.keys ?? [], say),
      },
      withKeys?.keys.length
    ),
    type: say.text('draft.line.toRule'),
    ...rulesDoor({ api: readers.service, table: readers.table }),
  };
}
