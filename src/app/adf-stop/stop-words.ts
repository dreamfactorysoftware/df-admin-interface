import type { Say } from '../shared/rules/say';
import { inText, shortTime } from '../shared/calls/when';
import { parseDfDate } from '../shared/utilities/access-usage';
import type { ReachLines } from './reach-lines';
import type { KeyLink } from '../shared/key-link/df-key-links.service';
import { Before, HISTORY_MS, KeyNow, Replacement, Turn } from './stop.service';

/** Replaced, and nothing has called with the new key. After two weeks it is no
 *  longer waited for: the page of the key begins from the front. */
export function isWaiting(
  { key, replaced, called }: KeyNow,
  now = Date.now()
): boolean {
  return key.active && !!replaced && !called && now - +replaced.at < HISTORY_MS;
}

/** One line of what happened, or of what has not yet. */
export interface Step {
  /** Key of its text, with `params`. */
  key: string;
  params?: Record<string, string | number>;
  at: Date | null;
  /** `un`: has not happened. */
  mark?: 'on' | 'un';
}

/** What happened to the key, in order. Only what somebody wrote down or this
 *  page saw. A line that was there stays: a pending one becomes the one that it
 *  was waiting for. */
export function stepsOf(
  {
    turns,
    stop,
    replaced,
    links,
    called,
    owner,
    proofs,
    answered,
    key,
    unread = [],
  }: KeyNow,
  here: {
    made: Replacement | null;
    mailed: string[];
    refused: { at: Date; status: number } | null;
    /** What a call with the new key got. */
    fresh?: { at: Date; status: number | null } | null;
  },
  now = new Date()
): Step[] {
  const steps: Step[] = turns.map(({ what, at }) => ({ key: what, at }));
  // It may have been stopped longer ago than what is listed.
  if (stop && !turns.some(({ what }) => what === 'stopped')) {
    steps.push({ key: 'stopped', at: stop.at });
  }
  const newAt = replaced?.at ?? (here.made ? now : null);
  // The log may be a moment behind the press.
  if (newAt && !turns.some(({ what }) => what === 'newKey')) {
    steps.push({ key: 'newKey', at: newAt });
  }
  // What this page saw stands in until the log has it.
  const since = steps.length ? steps[steps.length - 1].at : null;
  const logged = proofs.some(({ at }) => !since || at >= since);
  for (const { status, at } of [
    ...proofs,
    ...(here.refused && !logged ? [here.refused] : []),
  ]) {
    steps.push({ key: 'refused', params: { status }, at, mark: 'on' });
  }
  if (!newAt) return inOrder(steps);
  const tried = answered ?? here.fresh;
  if (tried) {
    const { at, status } = tried;
    const ok = status !== null && status < 400;
    steps.push({
      key: ok ? 'newAnswered' : status === null ? 'newSilent' : 'newRefused',
      params: { status: status ?? '' },
      at,
      ...(ok && { mark: 'on' as const }),
    });
  }
  for (const name of here.mailed) {
    steps.push({ key: 'mailed', params: { name }, at: newAt });
  }
  const pending: Step[] = [];
  const fresh = links.filter(({ madeAt }) => {
    const at = parseDfDate(madeAt);
    return !replaced || !at || +at >= +replaced.at - 5000;
  });
  for (const link of fresh) {
    const opened = parseDfDate(link.openedAt);
    if (opened) steps.push({ key: 'fetched', at: opened, mark: 'on' });
    else if (link.state === 'open') {
      pending.push({ key: 'notOpened', at: null, mark: 'un' });
    } else {
      steps.push({
        key: 'linkOver',
        at: overAt(link, turns, now),
      });
    }
  }
  const anyOpened = fresh.some(({ openedAt }) => openedAt);
  if (fresh.length) {
    if (!anyOpened && !pending.length) {
      pending.push({ key: 'notFetched', at: null, mark: 'un' });
    }
  } else if (here.made?.link) {
    pending.push({ key: 'notOpened', at: null, mark: 'un' });
  } else if (unread.includes('links')) {
    pending.push({ key: 'linksNotKnown', at: null });
  } else {
    pending.push({
      key: owner ? 'notSentTo' : 'notSent',
      params: { name: owner?.name ?? '' },
      at: null,
      mark: 'un',
    });
  }
  if (called) steps.push({ key: 'called', at: called, mark: 'on' });
  else if (unread.includes('calls')) {
    pending.push({ key: 'callsNotKnown', at: null });
  } else pending.push({ key: 'notCalled', at: null, mark: 'un' });
  // Nothing is waited for with a key that was stopped again.
  const again = !key.active && turns[turns.length - 1]?.what === 'stopped';
  return [...inOrder(steps), ...(again ? [] : pending)];
}

/** A link ends with its key, too. */
function overAt(
  { endedAt, expiresAt }: KeyLink,
  turns: Turn[],
  now: Date
): Date | null {
  const at = parseDfDate(endedAt ?? expiresAt);
  if (!at || at <= now) return at;
  return (
    [...turns].reverse().find(({ what }) => what !== 'started')?.at ?? null
  );
}

/** Two of the same moment stay as they were said. */
const inOrder = (steps: Step[]): Step[] =>
  steps.sort((a, b) => +(a.at ?? 0) - +(b.at ?? 0));

/** The same as a text for whoever was asleep. */
export function reportOf({
  name,
  steps,
  reach,
  rest,
  from,
  others,
  before,
  say,
}: {
  name: string;
  steps: Step[];
  reach: ReachLines | null;
  /** What it could as well and is not known here, as a sentence. */
  rest: string;
  from: string;
  others: string;
  /** How it was used until it was stopped. */
  before: Before | null;
  say: Say;
}): string {
  const lines = steps.map(({ key, params, at }) =>
    [at && shortTime(at), say.text(`stop.steps.${key}`, params)]
      .filter(Boolean)
      .join('  ')
  );
  const could = [
    ...(reach?.reads.map(what => say.text('stop.report.read', { what })) ?? []),
    ...(reach?.writes.map(what => say.text('stop.report.write', { what })) ??
      []),
    ...(reach?.calls.map(what => say.text('stop.report.call', { what })) ?? []),
  ];
  const { day, last } = before ?? {};
  const used = [
    day &&
      say.text(`stop.report.day${day.atLeast ? 'AtLeast' : ''}`, {
        n: day.calls,
      }),
    last
      ? say.text('stop.report.last', { at: inText(last) })
      : day && say.text('stop.report.noLast'),
  ].filter((line): line is string => !!line);
  const replaced = steps.some(({ key }) => key === 'newKey');
  return [
    say.text(`stop.report.${replaced ? 'title' : 'titleStopped'}`, { name }),
    lines.join('\n'),
    ...(could.length
      ? [[say.text('stop.report.could'), ...could].join('\n')]
      : []),
    rest,
    [...used, from, others].filter(Boolean).join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}
