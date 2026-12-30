/** What is remembered of an address: The page, without the state it keeps in its address. Only a table is a
 *  page of its own there. */
export function visitAddress(url: string): string {
  const [path, query] = url.split('#')[0].split('?');
  const params = new URLSearchParams(query);
  const [service, table] = [params.get('service'), params.get('table')];
  return path.endsWith('/data-explorer') && service && table
    ? `${path}?${new URLSearchParams({ service, table })}`
    : path;
}
