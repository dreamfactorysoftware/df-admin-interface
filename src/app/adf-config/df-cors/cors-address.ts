import { ValidatorFn } from '@angular/forms';

const LOCAL = /^(localhost|127\.|\[::1\])/;

/** The address a browser sends for a page: "https://app.example.com/orders"
 *  comes from https://app.example.com. Null when it is none. */
function originOf(text: string): string | null {
  if (text === '*') return text;
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text
    : `${LOCAL.test(text) ? 'http' : 'https'}://${text}`;
  try {
    const { protocol, host } = new URL(full);
    return host ? `${protocol}//${host}` : null;
  } catch {
    return null;
  }
}

export const addressesIn = (text: string | null): string[] =>
  (text ?? '').split(/[\s,]+/).filter(Boolean);

/** As the server compares them: origins without spaces between them. What is
 *  not an address stays, for its author to correct. */
export function toOrigins(text: string | null): string {
  const origins = addressesIn(text).map(part => originOf(part) ?? part);
  return [...new Set(origins)].join(',');
}

/** What a page has besides the address that counts: "/orders". */
export const pathsIn = (text: string | null): string[] =>
  addressesIn(text).filter(part => {
    const origin = originOf(part);
    const rest = part.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    return !!origin && /[/?#]./.test(rest);
  });

export const isAddress: ValidatorFn = control =>
  addressesIn(control.value).every(part => originOf(part) !== null)
    ? null
    : { address: true };
