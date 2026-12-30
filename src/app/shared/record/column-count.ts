import { Said } from './read-period';

/**
 * "5 personal columns, 7 to decide about", the same on every page that counts
 * them. Null when there are none. `personal` are those somebody or a scan is
 * sure of, `review` those that wait for a person.
 */
export function columnCount(personal: number, review: number): Said | null {
  if (!personal && !review) return null;
  const kind = !review
    ? personal === 1
      ? 'personalOne'
      : 'personal'
    : !personal
      ? review === 1
        ? 'reviewOne'
        : 'review'
      : personal === 1
        ? 'bothOne'
        : 'both';
  return {
    key: `columnCount.${kind}`,
    params: { all: personal + review, personal, review },
  };
}

/** What nobody could look at comes on top of those: "19 more not checked".
 *  Null when there is none. */
export const notCheckedToo = (count: number | null): Said | null =>
  count ? { key: 'columnCount.notChecked', params: { count } } : null;

/** Undecided columns that reach nobody: beside the number to check, never in
 *  it. Null when there is none. */
export const laterCount = (count: number): Said | null =>
  count > 0
    ? {
        key: `columnCount.later${count === 1 ? 'One' : ''}`,
        params: { count },
      }
    : null;
