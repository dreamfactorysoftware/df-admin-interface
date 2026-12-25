/** This server was opened at an address that means "this computer". */
export function isLocalAddress(host = window.location.hostname): boolean {
  return /^(localhost|127(\.\d+){3}|\[::1\])$/i.test(host);
}

const KEY = 'shareOrigin';

/**
 * The address to hand to others: this page's own, or the one somebody entered
 * while the page is open at an address that only works on this computer.
 */
export function shareOrigin(): string {
  const { origin } = window.location;
  return isLocalAddress() ? (localStorage.getItem(KEY) ?? origin) : origin;
}

/** Keeps "https://api.example.com" out of what was typed; false if there is
 *  no address in it. Empty forgets it. */
export function saveShareOrigin(text: string): boolean {
  const typed = text.trim();
  if (!typed) {
    localStorage.removeItem(KEY);
    return true;
  }
  try {
    const url = new URL(
      /^https?:\/\//i.test(typed) ? typed : `https://${typed}`
    );
    localStorage.setItem(KEY, url.origin);
    return true;
  } catch {
    return false;
  }
}
