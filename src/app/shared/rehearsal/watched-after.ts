import type { DfRehearsalService } from './df-rehearsal.service';
import { callerId } from './rehearsal.logic';
import type { Rehearsal, Watched } from './rehearsal.types';

/** Whose calls are worth watching once a change is made: everybody it was
 *  rehearsed for. Null where the server had no answer. */
export function watchedAfter(
  service: DfRehearsalService,
  answer: Rehearsal | null
): Watched | null {
  if (!answer?.callers.length) return null;
  return {
    at: service.now(),
    callers: answer.callers.map(caller => ({
      id: callerId(caller),
      name: caller.name,
    })),
  };
}
