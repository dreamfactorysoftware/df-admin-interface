import { URLS } from '../shared/constants/urls';
import { arrivedAs, barWidth } from '../shared/access/what-arrives';

/** A question as its link shows it. Keys as the server writes them: the page
 *  asks past the client of the other pages. */
export interface OpenQuestion {
  for: string;
  instead_of?: string | null;
  asked_by: string | null;
  server: string | null;
  api: string;
  what_for: string | null;
  asked_at: string;
  /** A day. */
  answer_by: string;
  items: Item[];
  /** A proposal, a day. */
  asked_again: string | null;
}

export interface Item {
  item: number;
  /** Null: what are these columns? */
  caller: string | null;
  callers: string[];
  more_callers?: number;
  kind: string | null;
  suggested?: string | null;
  columns: Array<{ table: string; column: string }>;
  /** One of the answers, or `part`, `held`, `undecided`. */
  today: string;
  ask: string | null;
  answers: Option[];
  calls_7_days: number | null;
}

export interface Option {
  /** real, covered, format:last4, kind:email, not_personal */
  answer: string;
  /** Made up. */
  example: string | null;
}

export interface Answer {
  item: number;
  answer: string;
  why?: string;
  until?: string;
}

export interface Written {
  applied: boolean;
  waits_for?: 'administrator' | null;
  items: Array<{ item: number; from: string; to: string; applied?: boolean }>;
  asked_again?: string | null;
}

/** Formats that leave a part to read and have a plain word. */
export const PARTS = ['last4', 'initial', 'year', 'year_month', 'year_iso'];

/** Why there is no question, or no answer; texts below `deciders.ask.wrong`. */
export interface NoQuestion {
  why:
    | 'none'
    | 'answered'
    | 'expired'
    | 'withdrawn'
    | 'changed'
    | 'answers'
    | 'wait'
    | 'lost'
    | 'server';
  by?: string | null;
  at?: string | null;
  seconds?: number;
}

const WAIT_SECONDS = 60;
const ENDED = ['answered', 'expired', 'withdrawn'] as const;

async function post<T>(what: string, body: unknown): Promise<T | NoQuestion> {
  try {
    const answer = await fetch(`${URLS.SYSTEM}/data_decision/${what}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (answer.ok) return (await answer.json()) as T;
    if (answer.status === 429) {
      const seconds = Number(answer.headers.get('Retry-After'));
      return { why: 'wait', seconds: seconds > 0 ? seconds : WAIT_SECONDS };
    }
    const { context } = (await answer.json().catch(() => null))?.error ?? {};
    const ended = ENDED.find(code => code === context?.code);
    if (ended) {
      return {
        why: ended,
        by: context.by ?? context.answered_by ?? context.asked_by,
        at: context.at ?? context.answered_at,
      };
    }
    if (answer.status === 409) return { why: 'changed' };
    if (answer.status === 404) return { why: 'none' };
    if (answer.status === 400) {
      return { why: what === 'open' ? 'none' : 'answers' };
    }
    return { why: 'server' };
  } catch {
    return { why: 'lost' };
  }
}

/** Looking does not use the link up. */
export const openQuestion = (token: string) =>
  post<OpenQuestion>('open', { token });

export const sendAnswers = (token: string, answers: Answer[]) =>
  post<Written>('answer', { token, answers });

/** How a value looks: a bar, or a text. */
export interface Look {
  bar: number;
  text: string;
}
export const lookOf = (example: string | null, row = 0): Look =>
  arrivedAs(example, true).as === 'covered'
    ? { bar: barWidth(row), text: '' }
    : { bar: 0, text: example ?? '' };

/** What is left of a value to read. */
const left = (example: string | null): string =>
  arrivedAs(example, true).as === 'part'
    ? `${example}`.replace(/[^\p{L}\p{N}]/gu, '')
    : '';

const isAll = ({ answer, example }: Option): boolean =>
  answer !== 'real' && !left(example);

/** What a covered value still shows; empty: nothing. */
export function restOf({ answers }: Item): '' | 'year' | 'last4' | 'part' {
  const example = answers.find(({ answer }) => answer === 'covered')?.example;
  const rest = left(example ?? null);
  if (!rest) return '';
  if (/^(19|20)\d\d$/.test(rest)) return 'year';
  return /\D\d{4}$/.test(`${example}`) && rest.length === 4 ? 'last4' : 'part';
}

/**
 * What the person can choose: the real value, a part of it, covered. Other
 * ways to cover all of it are a matter of the program and not asked.
 */
export function choicesOf({ kind, answers }: Item): Option[] {
  if (!kind) return answers;
  const real = answers.filter(({ answer }) => answer === 'real');
  const covered = answers.filter(({ answer }) => answer === 'covered');
  const seen = new Set(covered.map(({ example }) => left(example)));
  const parts = answers.filter(one => {
    if (!one.answer.startsWith('format:')) return false;
    const rest = left(one.example);
    if (!rest) {
      // Covered leaves a part of it: then one that leaves nothing is another.
      return (
        one.answer === 'format:redact' && !seen.has('') && covered.length > 0
      );
    }
    if (seen.has(rest)) return false;
    seen.add(rest);
    return true;
  });
  // The one that leaves nothing stands last.
  return [...real, ...parts, ...covered].sort(
    (a, b) => Number(isAll(a)) - Number(isAll(b))
  );
}

/** What it looks like now, as far as an example can say. */
export function todayOf({ today, answers }: Item): Option | null {
  return answers.find(({ answer }) => answer === today) ?? null;
}

/** A day of the server as a day here, whatever the zone. */
export const dayOf = (day: string): Date => {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
