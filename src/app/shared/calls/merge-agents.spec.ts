import type { Call, Page, Summary, Used } from './calls.types';
import { mergePages, mergeSums } from './df-calls.service';

const page = (ids: number[], before: number | null = null): Page<Call> => ({
  rows: ids.map(id => ({ id }) as Call),
  before,
});

describe('calls of agents, from several lists', () => {
  it('come once, newest first', () => {
    const merged = mergePages(page([9, 5]), [page([7, 5, 3])]);
    expect(merged.rows.map(({ id }) => id)).toEqual([9, 7, 5, 3]);
    expect(merged.before).toBeNull();
  });

  it('leave out what one list has not reached yet', () => {
    const merged = mergePages(page([9, 8], 8), [page([7, 2]), page([6], 6)]);
    expect(merged.rows.map(({ id }) => id)).toEqual([9, 8]);
    expect(merged.before).toBe(8);
  });

  it('count a key once, with what it did through a tool', () => {
    const sum = (appId: number | null, ok: number) => ({ appId, ok }) as Used;
    const all = { rows: [sum(1, 2), sum(4, 1), sum(null, 3)] } as Summary;
    const own = { rows: [sum(4, 6)], truncated: true } as Summary;
    const { rows, truncated } = mergeSums(all, [own], [4]);
    expect(rows.map(({ appId, ok }) => [appId, ok])).toEqual([
      [1, 2],
      [null, 3],
      [4, 6],
    ]);
    expect(truncated).toBe(true);
  });
});
