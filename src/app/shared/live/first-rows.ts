/** Connecting a database is a press that asks for its rows: its page shows
 *  them once, right after. Kept in memory only, so a reload asks again. */
let connected: string | null = null;

export function showFirstRows(api: string): void {
  connected = api;
}

/** Whether this API was connected just now; true once. */
export function takeFirstRows(api: string): boolean {
  const now = connected === api;
  if (now) connected = null;
  return now;
}
