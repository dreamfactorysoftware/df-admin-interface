import type { Outcome } from '../shared/calls/calls.types';
import type { Say, Word } from '../shared/rules/say';
import { inText } from '../shared/calls/when';

export interface TitleFacts {
  view: 'calls' | 'changes';
  /** A moment that a link asked for. */
  from: { at: Date; until?: Date } | null;
  /** Where the chosen period begins. */
  since?: Date;
  /** Empty: everybody. */
  who: string;
  api: string;
  table: string;
  number: string;
  what: Array<
    Outcome | 'calls' | 'changes' | 'tests' | 'pages' | 'real' | 'slow'
  >;
  /** As it is shown, "1,204" or "7+". Null: not known, or not yet. */
  count: string | null;
  /** Calls to tools of agents beside those to APIs. */
  tools?: { n: number; text: string };
}

const DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});
const DAY_MS = 86_400_000;

/** "yesterday 09:12" within two days, then the date alone. */
export function sinceText(at: Date, now = new Date()): string {
  return +now - +at < 2 * DAY_MS ? inText(at, now) : DAY.format(at);
}

/** What the page shows, as one sentence. A word that can be chosen has a slot:
 *  `rows` the time, `what` the place, `who` the caller. */
export function titleOf(facts: TitleFacts, say: Say, now = new Date()): Word[] {
  const { from, since, number, count, what, who, api, table } = facts;
  if (number) return say('stop.title.number');
  // A chosen word stays a word also where nothing was called.
  const none = count === '0';
  const n = count === null ? undefined : count === '1' ? 1 : none ? 0 : 2;
  const kind =
    n === undefined
      ? say.list(what.map(one => say.text(`stop.title.${one}.all`)))
      : none
        ? say.text(`stop.title.${what[0]}.none`)
        : say.text(`stop.title.${what[0]}`, { n: count as string }, n);
  const both = facts.tools
    ? say.text(
        'stop.title.tools',
        {
          n: facts.tools.text,
          calls: say.text('stop.title.apiCalls', { n: count ?? '0' }, n ?? 0),
        },
        facts.tools.n
      )
    : kind;
  const place = [table, api].filter(Boolean);
  const to: Word[] = place.length
    ? say('stop.title.to', {
        what: both,
        place: [
          { text: place.join(` ${say.text('stop.title.in')} `), slot: 'what' },
        ],
      })
    : [{ text: both }];
  const by: Word[] = [
    {
      text: who || say.text(`stop.title.${none ? 'anybody' : 'everybody'}`),
      slot: 'who',
    },
  ];
  const at = from?.at ?? since;
  const time: Word[] = at
    ? from?.until
      ? say('stop.title.range', {
          from: [{ text: inText(from.at, now), slot: 'rows' }],
          until: inText(from.until, now),
        })
      : say('stop.title.since', {
          at: [{ text: sinceText(at, now), slot: 'rows' }],
        })
    : [];
  return say('stop.title.whole', { time, what: to, who: by });
}
