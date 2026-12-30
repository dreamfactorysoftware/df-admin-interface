import type { Caller } from '../shared/access/access.types';

/** So long a key is one that was just made. */
const NEW_MS = 3_600_000;
/** The clocks of the server and of this computer can differ. */
const CLOCKS_MS = 300_000;

/** The one key that an address is about; null for none, or for several. */
export function keyOfPage(url: string): number | null {
  const [path, search] = url.split('#')[0].split('?');
  const query = new URLSearchParams(search);
  // Several were made live in one press.
  if (query.get('also')) return null;
  const id =
    /\/(?:live|stop|api-keys)\/(\d+)$/.exec(path)?.[1] ??
    /^key:(\d+)$/.exec(query.get('caller') ?? query.get('try') ?? '')?.[1];
  return id ? Number(id) : null;
}

export function isNewKey(
  { createdAt }: Pick<Caller, 'createdAt'>,
  now = Date.now()
): boolean {
  if (!createdAt) return false;
  const age = now - createdAt.getTime();
  return age > -CLOCKS_MS && age < NEW_MS;
}
