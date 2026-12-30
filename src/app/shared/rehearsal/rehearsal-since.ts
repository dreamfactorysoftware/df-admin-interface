import type { Said } from './rehearsal.logic';
import type { CallsSince } from './rehearsal.types';

export interface Outcome {
  id: string;
  light: 'idle' | 'ok' | 'bad';
  said: Said;
}

const number = (n: number) => n.toLocaleString('en-US');

/** "Claims dashboard has called 4 times since, all answered." Null where its
 *  calls cannot be told apart, so that nothing is claimed. */
export function outcomeOf(caller: CallsSince): Outcome | null {
  const { kind, id, name, known, calls, ok = 0 } = caller;
  if (!known || calls === null || !name) return null;
  const is = { id: `${kind}|${id}` };
  if (!calls) {
    return {
      ...is,
      light: 'idle',
      said: { key: 'since.none', params: { name } },
    };
  }
  const params = { name, calls: number(calls) };
  if (ok === calls) {
    return {
      ...is,
      light: 'ok',
      said: { key: `since.all${calls === 1 ? 'One' : ''}`, params },
    };
  }
  const refused = (caller.refused ?? 0) + (caller.limited ?? 0);
  return {
    ...is,
    light: 'bad',
    said: {
      key: `since.${refused ? 'refused' : 'failed'}${calls === 1 ? 'One' : ''}`,
      params: { ...params, ok: number(ok), n: number(refused || calls - ok) },
    },
  };
}
