import { daySlots } from './calendar-date';
import { SERIES_COLORS, niceTicks, stackSeries } from './chart-series';

const slots = daySlots(['2026-11-03', '2026-11-04']);
const point = (key: string, value: number, date: unknown = '2026-11-03') => ({
  date,
  key,
  value,
});
const label = (key: string) => key.toUpperCase();

describe('stackSeries', () => {
  it('names the four largest members and sums the rest', () => {
    const series = stackSeries(
      slots,
      ['a', 'b', 'c', 'd', 'e', 'f'].map((k, i) => point(k, 10 - i)),
      label,
      new Map()
    );
    expect(series.map(s => s.label)).toEqual(['A', 'B', 'C', 'D', 'Other']);
    expect(series[4].values).toEqual([5 + 6, 0]);
  });

  it('keeps the colour of a member when others are filtered out', () => {
    const memory = new Map<string, string>();
    stackSeries(slots, [point('a', 2), point('b', 1)], label, memory);
    const [only] = stackSeries(slots, [point('b', 1)], label, memory);
    expect(only.color).toBe(SERIES_COLORS[1]);
  });

  it('gives every layer its own colour after the members changed', () => {
    const memory = new Map<string, string>();
    const show = (keys: string[]) =>
      stackSeries(
        slots,
        keys.map(k => point(k, 1)),
        label,
        memory
      );
    show(['a', 'b', 'c', 'd']);
    show(['e', 'f']);
    const colors = show(['a', 'e', 'b', 'f']).map(s => s.color);
    expect(new Set(colors).size).toBe(4);
  });

  it('drops undated points', () => {
    expect(stackSeries(slots, [point('a', 1, null)], label, new Map())).toEqual(
      []
    );
  });
});

describe('niceTicks', () => {
  it.each([
    [0.9, [0, 0.5, 1]],
    [4, [0, 1, 2, 3, 4]],
    [143, [0, 50, 100, 150]],
  ])('covers %s with round steps', (max, ticks) => {
    expect(niceTicks(max)).toEqual(ticks);
  });

  it('has only the baseline without data', () => {
    expect(niceTicks(0)).toEqual([0]);
  });
});
