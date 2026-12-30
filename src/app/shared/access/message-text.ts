import { shareOrigin } from '../utilities/local-address';
import {
  ADDRESS_PLACE,
  DfServerAddressService,
} from './df-server-address.service';

/** Where the key belongs in a text that goes without it. */
export const KEY_PLACE = 'YOUR_API_KEY';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export interface MessageOptions {
  /** The key in the text; empty where there is none. */
  secret: string;
  /** The addresses the text may have been written with. */
  written?: string[];
}

/** That the key comes in another way. */
export const comesApart = (t: Translate): string =>
  t('giveAccess.texts.comesApart', { place: KEY_PLACE });

/**
 * A text with a key in it as a message for somebody else: without the key, and
 * with the address others use, or a gap where nobody has said it yet. The same
 * on every page that has one.
 */
export function messageFrom(
  text: string,
  { secret, written = [shareOrigin()] }: MessageOptions,
  server: Pick<DfServerAddressService, 'onlyHere' | 'address' | 'apply'>,
  t: Translate
): string {
  const addressed = server.onlyHere()
    ? // "Put it in place of" stays below the gap.
      written.reduce((out, from) => out.split(from).join(ADDRESS_PLACE), text)
    : withAddress(text, written, server, t);
  return secret ? withoutKey(addressed, secret, t) : addressed;
}

/** The same text with the address that was saved. */
export function withAddress(
  text: string,
  written: string[],
  server: Pick<DfServerAddressService, 'address' | 'apply'>,
  t: Translate
): string {
  if (!server.address()) return text;
  // The line that asks to replace the address has nothing left to say.
  const asks = [window.location.origin, ...written].map(origin =>
    t('giveAccess.developer.local', { origin })
  );
  const kept = text.split('\n').filter(line => !asks.includes(line));
  return server.apply(kept.join('\n'), written);
}

/** Says once that the key comes in another way, below its first place. */
function withoutKey(text: string, secret: string, t: Translate): string {
  const lines = text.split('\n');
  const first = lines.findIndex(line => line.includes(secret));
  if (first < 0) return text;
  lines.splice(first + 1, 0, comesApart(t));
  return lines.join('\n').split(secret).join(KEY_PLACE);
}
