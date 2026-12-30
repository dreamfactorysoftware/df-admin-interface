import { HttpHeaders } from '@angular/common/http';
import { readMaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import type { NoRows } from './calls.types';

/** One sentence, below `foundNothing` in the texts. */
export interface Because {
  key: 'filter' | 'filterAny' | 'compared' | 'link';
  fill: Record<string, string>;
}

/** Why a call found nothing, or less than it could have. Empty: nothing is
 *  known of it, which does not mean that no covered column was in it. */
export function becauseOf(found: NoRows | null | undefined): Because[] {
  const { filter = [], compared = [], link = [] } = found ?? {};
  const named = filter.filter(name => name !== '*');
  return [
    ...(named.length
      ? [{ key: 'filter' as const, fill: { columns: named.join(', ') } }]
      : filter.length
        ? [{ key: 'filterAny' as const, fill: {} }]
        : []),
    ...(compared.length
      ? [{ key: 'compared' as const, fill: { columns: compared.join(', ') } }]
      : []),
    ...link.map(({ related, column }) => ({
      key: 'link' as const,
      fill: { related, column },
    })),
  ];
}

/** Whether an answer of records has none. */
export function isEmptyAnswer(body: unknown): boolean {
  const records = (body as { resource?: unknown } | null)?.resource ?? body;
  return Array.isArray(records) && !records.length;
}

/** The same from the answer itself, for conditions that no record could meet.
 *  The other two reasons are only in the list of calls. */
export function saidByAnswer(
  headers: Pick<HttpHeaders, 'get'>,
  empty: boolean
): NoRows | null {
  const filter = empty
    ? readMaskingNotice(headers)?.dropped.find(({ kind }) => kind === 'filter')
    : undefined;
  if (!filter) return null;
  const columns = [...filter.columns, ...(filter.all ? ['*'] : [])];
  return columns.length ? { filter: columns } : null;
}
