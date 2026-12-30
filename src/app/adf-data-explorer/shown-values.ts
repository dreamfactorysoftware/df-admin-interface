/** Tables whose personal data someone asked to see, until the page is left. */
const shown = new Set<string>();

const nameOf = (service: string, table: string) => `${service}/${table}`;

/** Whether someone asked to see the personal data of this table. */
export const wasShown = (service: string, table: string): boolean =>
  shown.has(nameOf(service, table));

export function rememberShown(
  service: string,
  table: string,
  is: boolean
): void {
  if (is) shown.add(nameOf(service, table));
  else shown.delete(nameOf(service, table));
}

/** Everything is covered again. */
export const forgetShown = (): void => shown.clear();
