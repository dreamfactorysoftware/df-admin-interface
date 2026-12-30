import { columnId, type RealValues } from 'src/app/shared/access/real-values';
import { firstNames } from 'src/app/shared/access/sharing';
import { toCheckIn } from 'src/app/shared/access/values-state';
import { MaskedColumn, Suggestion, Verdict } from './data-masking.types';

/** What the interface says about a column. `notChecked`: the scan could not
 *  look at it. `unchecked`: it looked and recognized nothing. Neither is the
 *  same as somebody saying "not personal". */
export type ColumnState = Verdict | 'notChecked' | 'unchecked';

export type UncheckedWhy = 'noValues' | 'fewValues' | 'key' | 'noMatch';

const REASONS = {
  key_column: 'key',
  no_values: 'noValues',
  few_values: 'fewValues',
} as const;

/** Why nobody can say yet what a column holds, or null when somebody can. */
export function uncheckedWhy(c: MaskedColumn): UncheckedWhy | null {
  if (c.verdict !== 'clear' || c.source === 'admin') return null;
  if (c.checked === false && c.uncheckedReason) {
    return REASONS[c.uncheckedReason];
  }
  const lines = c.evidence?.lines ?? [];
  // The sentences of a server that sends no reason of its own.
  for (const { text } of lines) {
    const sampled = /^Only (\d+) non-null values sampled/.exec(text);
    if (sampled) return +sampled[1] ? 'fewValues' : 'noValues';
    if (/values were not sampled/.test(text)) return 'noValues';
    if (/^Key column/.test(text)) return 'key';
  }
  const said = lines.some(l => l.points || !/matches no class$/.test(l.text));
  return said ? null : 'noMatch';
}

export function columnState(c: MaskedColumn): ColumnState {
  const why = uncheckedWhy(c);
  return why ? (why === 'noMatch' ? 'unchecked' : 'notChecked') : c.verdict;
}

/** Nobody decided it, and the scan has no answer. */
export function undecided(c: MaskedColumn): boolean {
  return uncheckedWhy(c) !== null;
}

/** The scan is sure about it, and something beside it says otherwise. */
export const isSuggested = ({ source, suggestions, verdict }: MaskedColumn) =>
  source !== 'admin' && verdict !== 'review' && !!suggestions?.length;

/** Somebody said it is not personal and not why, and a column of the same name
 *  is personal in another table. */
export const twinOf = (c: MaskedColumn): string | null =>
  c.verdict === 'clear' && c.source === 'admin' && !c.reason
    ? (c.suggestions?.find(({ code }) => code === 'same_name')?.text ?? null)
    : null;

/** "claims.member_id and claims_archive.member_id"; empty where the server
 *  only sends its sentence. */
export const namesIn = (hint: Suggestion | undefined): string =>
  firstNames(
    (hint?.columns ?? []).map(({ table, column }) => `${table}.${column}`),
    2
  );

/** Every column is in one of four groups: personal data, a person has to
 *  decide, nothing was found, or a person said that it is not personal. */
export type ColumnGroup = Verdict | 'none';
const STANDS = {
  personal: 'masked',
  decide: 'review',
  not_personal: 'clear',
  nothing_found: 'none',
} as const;
export function groupOf(c: MaskedColumn): ColumnGroup {
  if (c.stands) return STANDS[c.stands];
  // An older server leaves it to be worked out.
  if (c.verdict !== 'clear') return c.verdict;
  if (columnState(c) === 'notChecked' || isSuggested(c) || !!twinOf(c)) {
    return 'review';
  }
  return c.source === 'admin' ? 'clear' : 'none';
}

/** How many columns each group has: the same numbers on every page. */
export function groupCounts(
  columns: MaskedColumn[]
): Record<ColumnGroup, number> {
  const count = { masked: 0, review: 0, none: 0, clear: 0 };
  for (const c of columns) count[groupOf(c)]++;
  return count;
}

/** It waits for a decision and probably is personal. "2 to check" beside a key
 *  or an API counts these; the others of the group are only the ones that the
 *  scan could not judge, such as numbers of records. */
export const isLikely = (c: MaskedColumn): boolean =>
  groupOf(c) === 'review' && (c.verdict !== 'clear' || !!c.suggestions?.length);

/** The columns of a list that wait for a decision: `now` reach somebody, and
 *  are the number of every page; `later` reach nobody yet. Where it is not
 *  known who gets what, those that are probably personal come first. */
export function toCheckAmong(
  columns: MaskedColumn[],
  values: RealValues | null | undefined,
  service?: string
): { now: MaskedColumn[]; later: MaskedColumn[] } {
  const open = columns.filter(
    c => groupOf(c) === 'review' && (!service || c.service === service)
  );
  const now = values?.callers.length
    ? new Set(toCheckIn(values, [], service).now.map(columnId))
    : null;
  const isNow = (c: MaskedColumn) => (now ? now.has(columnId(c)) : isLikely(c));
  return { now: open.filter(isNow), later: open.filter(c => !isNow(c)) };
}

/** The class that choosing a form decides for: whoever says how a waiting
 *  column comes covered has said that it is personal. */
export const decidedBy = (
  c: MaskedColumn,
  format: string | null
): string | null =>
  format && c.verdict === 'review' && c.source !== 'admin' ? c.class : null;

/** The words of a decision: what was decided, and by whom. */
export const decidedKey = (c: MaskedColumn): string =>
  `decided.${c.verdict === 'clear' ? 'clear' : 'personal'}${
    c.madeBy ? 'Sample' : c.decidedBy ? '' : 'You'
  }`;

/** Marked not personal, and the compliance check still asks why. */
export function reasonMissing(c: MaskedColumn): boolean {
  return (
    c.verdict === 'clear' &&
    c.source === 'admin' &&
    (!!c.reasonNeeded || !!twinOf(c)) &&
    !c.reason
  );
}

/** ", 24 not checked, nothing found in 38": what follows the number of columns
 *  with personal data, in the same words on every page. */
export function restWords(
  t: (key: string, params?: Record<string, unknown>) => string,
  unchecked: number | null,
  notChecked: number | null = 0
): string {
  const nothing = (unchecked ?? 0) - (notChecked ?? 0);
  return (
    (notChecked ? t('status.notChecked', { count: notChecked }) : '') +
    (nothing > 0 ? t('status.nothingFound', { count: nothing }) : '')
  );
}

export const HEALTH = 'special_category';

/** "api.table" of the tables with health data. */
export const healthTables = (columns: MaskedColumn[]): Set<string> =>
  new Set(
    columns
      .filter(c => c.class === HEALTH && c.verdict !== 'clear')
      .map(c => `${c.service}.${c.table}`)
  );

/** The kind that one press on "Personal" says: what the scan takes it for, or
 *  the kind of the columns it goes by. Null: nothing tells it. */
export const kindFor = (c: MaskedColumn): string | null =>
  c.class ??
  c.alike?.class ??
  c.suggestions
    ?.filter(({ code }) => code !== 'with_person')
    .flatMap(({ columns = [] }) => columns.map(one => one.class))
    .find(Boolean) ??
  null;

/** Why a person has to decide: what hints at it, or why nobody can tell. As a
 *  text of the server, or as a key under `dataMasking` with its values. */
export function openBecause(
  c: MaskedColumn
): Array<{ text?: string; key?: string; params?: { names: string } }> {
  if (groupOf(c) !== 'review') return [];
  if (c.verdict !== 'clear') return c.why ? [{ text: c.why.text }] : [];
  const hints = (c.suggestions ?? []).map(hint => {
    const names = namesIn(hint);
    return names && hint.code !== 'with_person'
      ? {
          key: `columns.${hint.code === 'linked' ? 'sameRecord' : 'sameName'}`,
          params: { names },
        }
      : { text: hint.text };
  });
  if (hints.length) return hints;
  if (c.alike?.with.length) {
    const names = c.alike.with.map(id => id.replace(/^[^.]+\./, ''));
    return [
      { key: 'columns.sameRecord', params: { names: firstNames(names, 2) } },
    ];
  }
  const why = uncheckedWhy(c);
  return why ? [{ key: `unchecked.${why}` }] : [];
}
