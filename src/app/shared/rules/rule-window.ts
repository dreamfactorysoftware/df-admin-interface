/** Up to so many rows stand in the page whole. */
export const ALL_ROWS = 200;
const SPARE = 20;

export interface Part {
  from: number;
  /** Not included. */
  to: number;
}

/** The rows in sight and some on each side, for rows of one height. `top`: how
 *  far the first row is above the upper edge. */
export function windowOf(
  count: number,
  rowHeight: number,
  top: number,
  height: number
): Part {
  if (count <= ALL_ROWS) return { from: 0, to: count };
  const first = Math.floor(top / rowHeight) - SPARE;
  const last = Math.ceil((top + height) / rowHeight) + SPARE;
  const from = Math.min(Math.max(0, first), Math.max(0, count - 2 * SPARE));
  return { from, to: Math.max(from, Math.min(count, last)) };
}
