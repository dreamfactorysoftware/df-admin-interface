import { troublesOf } from '../adf-home/df-home-health/health-words';
import type { RuleBook } from '../shared/rules/rule-book';
import type { Api, Caller } from '../shared/rules/rules.types';
import type { Say } from '../shared/rules/say';
import {
  kindNames,
  listed,
  timeText,
  withoutReason,
} from '../shared/rules/sentence';
import type { Waiting } from './waiting';

/** An API that did not answer, with what came back. */
export interface Down {
  api: Api;
  error: string;
  since: string;
}

/** What is known at this moment; null while it is not. */
export interface Facts {
  book: RuleBook;
  /** Null until a check has come to its end. */
  check: {
    down: Down[];
    parts: Array<{ name: string; text: string }>;
    /** Others that answered. */
    answered: number;
    /** Not called: scripts, and what costs money. */
    skipped: string;
    time: string;
  } | null;
  /** The lines of what waits that hit somebody now, see `Waiting.now`. */
  now?: Waiting[];
}

export interface Headline {
  text: string;
  tone: 'no' | 'on' | null;
  /** What the mark says to somebody who cannot see it. */
  word: string;
  /** Can be asked again from here. */
  again: boolean;
  /** Below it: who is hit, and how the rest is. */
  then: string;
  /** What the headline says waits for somebody: its line is not below it. */
  lead?: Waiting;
}

/** Whoever works and is let in by an API. */
export function callersOf(book: RuleBook, api: Api): Caller[] {
  return book.seats.flatMap(({ who, callers }) => {
    const rule = book.rule(who, api);
    return rule?.verbs.length || rule?.span?.other
      ? callers.filter(({ works }) => works)
      : [];
  });
}

/** The first try of the last run that went otherwise than the rules say. */
export function wrongTry(
  book: RuleBook,
  result: 'not-refused' | 'broken'
): { who: string; what: string; more: number } | null {
  if (!book.facts.tries) return null;
  let first: { who: string; what: string } | null = null;
  let count = 0;
  const note = (who: string, what: string) => {
    first ??= { who, what };
    count++;
  };
  for (const api of book.apis) {
    if (result === 'not-refused' && book.withoutKey(api)?.result === result) {
      note('', api.label);
    }
    const tables = api.kind === 'whole' ? [null] : book.tables(api).names;
    for (const table of tables) {
      for (const { who, role, callers } of book.seats) {
        if (book.rule(who, api, table)?.proof?.result === result) {
          note(callers[0]?.name ?? role.name, table ?? api.label);
        }
      }
    }
  }
  return (
    first && { ...(first as { who: string; what: string }), more: count - 1 }
  );
}

const together = (
  parts: Array<string | number | false | null | undefined>
): string => parts.filter(Boolean).join(' ');

/** Who notices that these do not answer. */
function hit(book: RuleBook, down: Down[], say: Say): string {
  const one = down.length === 1 ? 'one' : 'many';
  const names = new Map(
    down.flatMap(({ api }) => callersOf(book, api)).map(c => [c.id, c.name])
  );
  return names.size
    ? say.text(
        `rules.page.hit.${one}`,
        { who: listed([...names.values()], say) },
        names.size
      )
    : say.text(`rules.page.nobodyHit.${one}`);
}

/** A line of what waits as the headline, with how the rest is behind it. */
function leading(lead: Waiting, rest: Headline, say: Say): Headline {
  const broken = lead.now === 'failing';
  return {
    text: lead.text.replace(/\.$/, ''),
    // Stopped on purpose, or turned down by a rule: nothing is broken.
    tone: broken ? 'no' : null,
    word: broken ? say.text('rules.mark.broken') : '',
    again: false,
    then: together([
      lead.detail,
      rest.tone === 'no' && `${rest.text}.`,
      rest.then,
    ]),
    lead,
  };
}

/**
 * What hits somebody comes first, in this order: somebody got in who may not,
 * a key was stopped today, an API that is called or the server is down, a try
 * got no answer, a caller gets errors or is turned down. Then whether everything holds; what is
 * broken and nobody uses is said below it. Never what others have to do.
 */
export function headlineOf(facts: Facts, say: Say): Headline {
  const { gotIn, down, noAnswer, calm } = headlines(facts, say);
  if (gotIn) return gotIn;
  const of = (now: Waiting['now']) =>
    facts.now?.find(waiting => waiting.now === now);
  const stopped = of('stopped');
  const hits = of('failing') ?? of('refused');
  const rest = down ?? noAnswer ?? calm;
  if (stopped) return leading(stopped, rest, say);
  return !down && !noAnswer && hits ? leading(hits, calm, say) : rest;
}

function headlines(
  { book, check }: Facts,
  say: Say
): {
  gotIn?: Headline;
  down?: Headline;
  noAnswer?: Headline;
  calm: Headline;
} {
  const { tries } = book.facts;
  const bad = (text: string, then: string, again: boolean): Headline => ({
    text,
    tone: 'no',
    word: say.text('rules.mark.broken'),
    again,
    then,
  });
  const skipped = check?.skipped ?? '';
  const rest =
    check &&
    (check.answered && !skipped
      ? say.text('rules.page.restAnswers')
      : check.answered
        ? say.text(
            'rules.page.othersAnswer',
            { n: check.answered },
            check.answered
          )
        : '');
  const down = check?.down ?? [];
  const parts = check?.parts ?? [];
  // Who is hit, first where somebody is.
  const missed = down.filter(({ api }) => callersOf(book, api).length > 0);
  const idle = down.filter(one => !missed.includes(one));
  const named = (some: Down[]) => some.map(({ api }) => api.label);
  const both = missed.length > 0 && idle.length > 0;
  const hits = [missed, idle]
    .filter(({ length }) => length > 0)
    .map(some =>
      together([both && `${listed(named(some), say)}:`, hit(book, some, say)])
    );
  const [worst, ...others] = troublesOf(
    named([...missed, ...idle]),
    parts,
    say
  );
  const also = others.map(text => `${text}.`);
  // Down, and nobody calls it, while others are called and answer.
  const unused =
    idle.length > 0 &&
    !missed.length &&
    !parts.length &&
    book.apis.some(
      api =>
        !idle.some(one => one.api.id === api.id) &&
        callersOf(book, api).length > 0
    );

  const got = wrongTry(book, 'not-refused');
  const gotIn =
    got &&
    bad(
      got.who
        ? say.text('rules.page.gotIn', { who: got.who, what: got.what })
        : say.text('rules.page.gotInNobody', { what: got.what }),
      together([
        say.text('rules.page.gotInThen', {
          at: timeText(tries?.at ?? ''),
        }),
        got.more && say.text('rules.page.more', { n: got.more }, got.more),
        worst && `${worst}.`,
        ...also,
      ]),
      false
    );
  const isDown =
    worst &&
    !unused &&
    bad(
      worst,
      together([
        ...hits,
        ...also,
        down.length ? rest : rest && say.text('rules.page.apisAnswer'),
        skipped,
      ]),
      true
    );
  const broken = wrongTry(book, 'broken');
  const noAnswer =
    broken &&
    bad(
      say.text('rules.page.noAnswer', { who: broken.who, what: broken.what }),
      together([
        say.text('rules.page.noAnswerThen', { at: timeText(tries?.at ?? '') }),
        broken.more &&
          say.text('rules.page.more', { n: broken.more }, broken.more),
        unused && `${worst}.`,
        ...(unused ? hits : []),
      ]),
      false
    );
  return {
    ...(gotIn && { gotIn }),
    ...(isDown && { down: isDown }),
    ...(noAnswer && { noAnswer }),
    calm: whole(),
  };

  function whole(): Headline {
    const quiet = {
      tone: null,
      word: '',
      again: false,
    } as const;
    if (!check) {
      return {
        ...quiet,
        text: say.text('rules.page.title'),
        then: say.text('rules.page.checking'),
      };
    }
    if (unused) {
      return {
        ...quiet,
        again: true,
        // "In use" only where nothing was left out.
        text: skipped
          ? say.text('rules.page.some', { n: check.answered }, check.answered)
          : say.text('rules.page.inUse'),
        then: together([`${worst}.`, ...hits, !skipped && rest, skipped]),
      };
    }
    if (!check.answered) {
      return {
        ...quiet,
        text: say.text('rules.page.title'),
        then: together([say.text('rules.page.nothingToAsk'), skipped]),
      };
    }
    return {
      ...quiet,
      tone: 'on',
      word: say.text('rules.page.checked', { time: check.time }),
      // "Everything" only where nothing was left out.
      text: skipped
        ? say.text('rules.page.some', { n: check.answered }, check.answered)
        : say.text(tries ? 'rules.page.holds' : 'rules.page.answers'),
      then: together([
        skipped
          ? say.text('rules.page.asked', { time: check.time })
          : say.text(
              'rules.page.answered',
              { n: check.answered, time: check.time },
              check.answered
            ),
        tries && say.text('rules.page.tried', { at: timeText(tries.at) }),
        skipped,
      ]),
    };
  }
}

interface Found {
  text: string;
  /** Somebody gets real values and nobody has said why. */
  open: boolean;
}

/** "10 callers read members, 2 of them with real names." */
export function foundText(
  book: RuleBook,
  api: Api,
  table: string,
  say: Say
): Found {
  const readers = book.seats.flatMap(({ who, callers }) => {
    const rule = book.rule(who, api, table);
    return rule?.verbs.includes('read')
      ? callers.filter(({ works }) => works).map(caller => ({ caller, rule }))
      : [];
  });
  if (!readers.length) {
    return {
      text: say.text('rules.page.noneReads', { what: table }),
      open: false,
    };
  }
  const real = readers.filter(({ rule }) => rule.values?.real.length);
  const kinds = [...new Set(real.flatMap(({ rule }) => rule.values!.real))];
  const main =
    readers.length === 1
      ? say.text('rules.page.oneReads', {
          who: readers[0].caller.name,
          what: table,
        })
      : say.text(
          'rules.page.manyRead',
          { n: readers.length, what: table },
          readers.length
        );
  if (!real.length) return { text: main, open: false };
  const open = readers.some(({ rule }) => !!withoutReason(rule).length);
  const fill = { main, n: real.length, kinds: kindNames(kinds, say) };
  return {
    text:
      real.length === readers.length
        ? say.text('rules.page.allReal', fill)
        : say.text('rules.page.someReal', fill, real.length),
    open,
  };
}
