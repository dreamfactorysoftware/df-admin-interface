import { MaskedColumn, Verdict } from './data-masking.types';

/** What the interface says about a column. A scan that recognized nothing is
 *  not the same as somebody saying "not sensitive". */
export type ColumnState = Verdict | 'unchecked';

export type UncheckedWhy = 'noValues' | 'fewValues' | 'key' | 'noMatch';

/** Why nobody can say yet what a column holds, or null when somebody can. */
export function uncheckedWhy(c: MaskedColumn): UncheckedWhy | null {
  if (c.verdict !== 'clear' || c.source === 'admin') return null;
  const lines = c.evidence?.lines ?? [];
  // The scanner's own sentences: its answer carries no code for them.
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
  return uncheckedWhy(c) ? 'unchecked' : c.verdict;
}
