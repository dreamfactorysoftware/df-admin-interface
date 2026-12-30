import type { Caller } from '../shared/access/access.types';

/** Text that is long enough to be a whole key. */
const WHOLE = /[0-9a-z_-]{32,}/gi;
/** Fewer characters begin many keys. */
const PART = 4;

export interface Found {
  /** `whole`: this very key. `part`: keys that begin like this. */
  by: 'whole' | 'part' | 'name' | 'none';
  keys: Caller[];
  /** It looks like a key, and none here is it. */
  unknown?: string;
}

/**
 * Whose key was pasted, alone or in the middle of a chat, a header or an
 * address. Compared here with the keys this page has: nothing is sent.
 */
export function findKey(text: string, keys: Caller[]): Found {
  const asked = text.trim();
  if (!asked) return { by: 'none', keys: [] };
  const whole = keys.filter(({ apiKey }) => apiKey && asked.includes(apiKey));
  if (whole.length) return { by: 'whole', keys: whole };
  const low = asked.replace(/(…|\.{3})$/, '').toLowerCase();
  const part =
    low.length >= PART
      ? keys.filter(({ apiKey }) => apiKey?.toLowerCase().startsWith(low))
      : [];
  if (part.length) return { by: 'part', keys: part };
  const named = keys.filter(({ name }) => name.toLowerCase().includes(low));
  if (named.length) return { by: 'name', keys: named };
  const unknown = asked
    .match(WHOLE)
    ?.sort((a, b) => b.length - a.length)
    .find(one => /\d/.test(one));
  return { by: 'none', keys: [], ...(unknown && { unknown }) };
}
