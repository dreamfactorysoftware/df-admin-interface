/** What one page hands to the API builder, to be saved as an endpoint. It goes
 *  with the navigation, so a reload keeps it. */
export interface EndpointDraft {
  service: string;
  table: string;
  fields: string[];
  /** "/visits" */
  path: string;
  limit: number;
  /** "day DESC" */
  order?: string;
  /** As the address has it. */
  filter?: string;
  related: Array<{ name: string; fields: string[] }>;
}

/** A path from the name of a table: "Appeal Letters" is "/appeal-letters". */
export function endpointPath(table: string): string {
  const name = table
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `/${name || 'rows'}`;
}

const isDraft = (one: unknown): one is EndpointDraft => {
  const { service, table, fields, related } = (one ??
    {}) as Partial<EndpointDraft>;
  return (
    !!service && !!table && Array.isArray(fields) && Array.isArray(related)
  );
};

export function draftIn(state: unknown): EndpointDraft | null {
  const one = (state as { endpoint?: unknown } | null)?.endpoint;
  return isDraft(one) ? one : null;
}
