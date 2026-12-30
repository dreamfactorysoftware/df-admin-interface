import { Observable, from, map, of } from 'rxjs';
import { environment } from '../../../../environments/environment';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from '../constants/http-headers';
import { URLS } from '../constants/urls';

/**
 * Tests made in the admin interface are recognised by a mark the server
 * issues. It comes with an answer to a request that goes out anyway (see
 * `consoleMarkInterceptor`) and is renewed in the same way before it ends.
 *
 * It says "test" and nothing else. It stays in this module: never store it,
 * show it, or put it into something that people copy.
 */
export const CONSOLE_HEADER = 'X-DreamFactory-Console';
const ENDS_IN = 'X-DreamFactory-Console-Expires-In';
export const ASK = 'ask';

/** What a server that issues no marks goes by. */
const PLAIN = '1';
/** How long to go by that before asking again. */
const PLAIN_MS = 60 * 60_000;
/** Renewed when less than this is left. */
const SOON_MS = 60 * 60_000;
/** A call on its way has to arrive before the mark ends. */
const SPARE_MS = 60_000;

let session = '';
let known: { value: string; ends: number; renew: number } | null = null;
let asking: Promise<void> | null = null;
/** A request under way brings one; the others go as they are. */
let coming = false;

type Marked = Readonly<Record<string, string>>;

/** Another person, or nobody, is signed in: what was issued is dropped. */
export function markFor(token: string | null): void {
  if (token === session) return;
  session = token ?? '';
  known = null;
  asking = null;
  coming = false;
}

/** Whether this request should bring one; says when it is through. */
export function askWith(): (() => void) | null {
  if (!session || coming || (known && Date.now() < known.renew)) return null;
  coming = true;
  const token = session;
  return () => {
    if (token === session) coming = false;
  };
}

/** Reads it from an answer to a request that asked with this session. */
export function keepMark(
  token: string,
  header: (name: string) => string | null
): void {
  if (token !== session) return;
  const value = header(CONSOLE_HEADER);
  const lasts = Number(header(ENDS_IN)) * 1000;
  const now = Date.now();
  known =
    value && value !== ASK && lasts > 0
      ? {
          value,
          ends: now + lasts,
          renew: now + lasts - Math.min(SOON_MS, lasts / 2),
        }
      : { value: PLAIN, ends: Infinity, renew: now + PLAIN_MS };
}

/** The header of a test. Without a request of its own, unless the mark ended
 *  while the tab slept or nothing was read before the first test. */
export function consoleMark(): Observable<Marked> {
  if (!session || current()) return of(header());
  asking ??= ask(session);
  return from(asking).pipe(map(header));
}

const current = (): string | null =>
  known && Date.now() < known.ends - SPARE_MS ? known.value : null;

/** Whether the server knows the tests made now: they are then no use of a key. */
export const knowsTests = (): boolean => (current() ?? PLAIN) !== PLAIN;

const header = (): Marked => ({ [CONSOLE_HEADER]: current() ?? PLAIN });

async function ask(token: string): Promise<void> {
  try {
    const { ok, headers } = await fetch(URLS.ADMIN_SESSION, {
      headers: {
        [API_KEY_HEADER]: environment.dfAdminApiKey,
        [SESSION_TOKEN_HEADER]: token,
        [CONSOLE_HEADER]: ASK,
      },
      credentials: 'omit',
      cache: 'no-store',
    });
    // A server that fails or refuses says nothing about marks.
    if (ok) keepMark(token, name => headers.get(name));
  } catch {
    // The test itself will say that nothing answers.
  } finally {
    if (token === session) asking = null;
  }
}
