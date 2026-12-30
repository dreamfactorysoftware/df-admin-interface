import { Viewer } from './live-data';

/** What someone looked at on the page of an API. */
export interface LastLook {
  table?: string;
  viewer?: Viewer;
}

const MOST_APIS = 50;
const keyOf = (user: number) => `liveData.${user}`;

function read(user: number): Array<[service: string, look: LastLook]> {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(user)) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

export function lastLook(user: number | undefined, service: string): LastLook {
  const found = user && read(user).find(([name]) => name === service);
  return { ...(found ? found[1] : {}) };
}

/** Kept in this browser, for this person. */
export function keepLook(
  user: number | undefined,
  service: string,
  look: LastLook
): void {
  if (!user) return;
  const others = read(user).filter(([name]) => name !== service);
  const now = { ...lastLook(user, service), ...look };
  try {
    localStorage.setItem(
      keyOf(user),
      JSON.stringify([[service, now], ...others].slice(0, MOST_APIS))
    );
  } catch {
    // Without storage it opens as for the first time.
  }
}
