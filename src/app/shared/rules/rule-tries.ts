import type { Tries } from './rule-book';
import type { Proof } from './rules.types';

/** `GET system/rule_try`, after the interface renamed its keys. */
export interface TryAnswer {
  day: string;
  state: string;
  startedAt: string;
  endedAt: string | null;
  callers: number;
  allowedOk: number;
  refusalsOk: number;
  wrong: number;
  notTried: number;
  results: Array<{
    caller: string;
    rights?: string;
    service: string;
    table: string | null;
    want: 'answer' | 'refusal';
    status: number;
    result: 'as_it_should' | 'broken' | 'not_refused' | 'refused' | 'limited';
    at: string;
  }>;
}

const RESULTS: Record<string, Proof['result'] | undefined> = {
  as_it_should: 'as-said',
  broken: 'broken',
  refused: 'broken',
  not_refused: 'not-refused',
  // `limited` says nothing about rights.
};

/** One run. A try counts as long as the rights are the ones it was made with. */
export function triesFrom(answer: TryAnswer): Tries {
  const id = (caller: string, api: string, table: string | null) =>
    `${caller}\n${api}\n${table ?? ''}`;
  const found = new Map<string, { result: Proof['result']; rights?: string }>();
  for (const { caller, rights, service, table, result } of answer.results) {
    const said = RESULTS[result];
    if (!said) continue;
    found.set(id(caller, service, table), { result: said, rights });
    // One call without a key stands for the whole API.
    if (caller === 'nokey')
      found.set(id(caller, service, null), { result: said });
  }
  return {
    at: answer.endedAt ?? answer.startedAt,
    of(caller, rights, api, table) {
      const one = found.get(id(caller, api, table));
      if (!one) return null;
      return one.rights && rights && one.rights !== rights ? null : one.result;
    },
  };
}
