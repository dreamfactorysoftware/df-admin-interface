const KEY = 'df-shown-values';

function read(): string[] {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

const nameOf = (service: string, table: string) => `${service}/${table}`;

/** Whether someone asked to see the personal data of this table. Signing out
 *  empties the session storage. */
export function wasShown(service: string, table: string): boolean {
  return read().includes(nameOf(service, table));
}

export function rememberShown(
  service: string,
  table: string,
  shown: boolean
): void {
  const name = nameOf(service, table);
  const rest = read().filter(entry => entry !== name);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(shown ? [...rest, name] : rest));
  } catch {
    // Without storage the choice lasts as long as the page.
  }
}
