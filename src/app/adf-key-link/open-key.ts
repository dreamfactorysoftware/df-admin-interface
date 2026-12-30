import { URLS } from '../shared/constants/urls';
import { SESSION_TOKEN_HEADER } from '../shared/constants/http-headers';
import { OpenedKey } from './opened-key';

/** Why there is no key, below `keyPage.wrong`. */
export interface NoKey {
  why:
    | 'empty'
    | 'none'
    | 'opened'
    | 'expired'
    | 'ended'
    | 'replaced'
    | 'deleted'
    | 'off'
    | 'wait'
    | 'lost'
    | 'server';
  at?: string | null;
  by?: string | null;
  seconds?: number;
}

const GONE = ['opened', 'expired', 'ended'] as const;
const CHANGED = ['replaced', 'deleted', 'off'] as const;
const WAIT_SECONDS = 60;

const ask = (token: string, session: string | null) =>
  fetch(`${URLS.KEY_LINK}/open`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(session && { [SESSION_TOKEN_HEADER]: session }),
    },
    body: JSON.stringify({ token }),
    cache: 'no-store',
    credentials: 'same-origin',
    referrerPolicy: 'no-referrer',
  });

/**
 * Asks for the key, which uses the link up. Not through the client of the
 * other pages: what goes wrong is said here, and nobody is asked to sign in.
 */
export async function openKey(
  token: string,
  session: string | null
): Promise<OpenedKey | NoKey> {
  try {
    let answer = await ask(token, session);
    // The session has ended; the link is still open, and needs none.
    if (answer.status === 401 && session) answer = await ask(token, null);
    if (answer.ok) return (await answer.json()) as OpenedKey;
    if (answer.status === 429) {
      const seconds = Number(answer.headers.get('Retry-After'));
      return { why: 'wait', seconds: seconds > 0 ? seconds : WAIT_SECONDS };
    }
    if (answer.status === 400 || answer.status === 404) return { why: 'none' };
    const context = (await answer.json().catch(() => null))?.error?.context;
    const why =
      GONE.find(code => code === context?.code) ??
      CHANGED.find(change => change === context?.key);
    return why
      ? { why, at: context.at, by: context.made_by }
      : { why: 'server' };
  } catch {
    return { why: 'lost' };
  }
}
