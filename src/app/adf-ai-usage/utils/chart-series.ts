import { DaySlots, slotOf } from './calendar-date';

/** One layer of a stacked column chart. `values` has one entry per slot. */
export interface ChartSeries {
  key: string;
  label: string;
  /** A CSS colour. Always a token, so the theme switch repaints the chart. */
  color: string;
  values: number[];
}

export interface SeriesPoint {
  date: unknown;
  key: string;
  value: number;
}

export const OTHER_KEY = '__other__';
export const OTHER_COLOR = 'var(--df-border-strong)';

/**
 * Series colours in stacking order. The order is chosen so that neighbours
 * stay apart in light and dark, also with red-green colour blindness. Four
 * is the most this muted palette can tell apart: the rest is "Other".
 */
export const SERIES_COLORS = [
  'var(--df-text)',
  'var(--df-tint-build-fg)',
  'var(--df-tint-system-fg)',
  'var(--df-tint-docs-fg)',
];

/** Sum dated points into one value per slot. Undated points are dropped. */
export function sumBySlot(
  slots: DaySlots,
  points: { date: unknown; value: number }[]
): number[] {
  const out = new Array<number>(slots.count).fill(0);
  for (const p of points) {
    const i = slotOf(slots, p.date);
    if (i >= 0) {
      out[i] += p.value;
    }
  }
  return out;
}

/**
 * The largest members as their own layer, everyone else as "Other".
 * `memory` keeps the colour a member had, so filtering others out or back in
 * does not repaint it.
 */
export function stackSeries(
  slots: DaySlots,
  points: SeriesPoint[],
  labelOf: (key: string) => string,
  memory: Map<string, string>
): ChartSeries[] {
  const totals = new Map<string, number>();
  for (const p of points) {
    if (slotOf(slots, p.date) >= 0) {
      totals.set(p.key, (totals.get(p.key) ?? 0) + p.value);
    }
  }
  const top = [...totals]
    .filter(([key, total]) => key !== OTHER_KEY && total > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, SERIES_COLORS.length)
    .map(([key]) => key);

  const used = new Map<string, string>();
  for (const key of top) {
    const color = memory.get(key);
    if (color && !used.has(color)) {
      used.set(color, key);
    }
  }
  const settled = new Set(used.values());
  for (const key of top.filter(k => !settled.has(k))) {
    const color = SERIES_COLORS.find(c => !used.has(c)) as string;
    used.set(color, key);
    memory.set(key, color);
  }

  const series = SERIES_COLORS.filter(color => used.has(color)).map(color => {
    const key = used.get(color) as string;
    return {
      key,
      label: labelOf(key),
      color,
      values: sumBySlot(
        slots,
        points.filter(p => p.key === key)
      ),
    };
  });
  const rest = sumBySlot(
    slots,
    points.filter(p => !top.includes(p.key))
  );
  return rest.some(v => v > 0)
    ? [
        ...series,
        { key: OTHER_KEY, label: 'Other', color: OTHER_COLOR, values: rest },
      ]
    : series;
}

/** Round axis values from 0 up to at least `max`, three to five of them. */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) {
    return [0];
  }
  const rough = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = ([1, 2, 5, 10].find(m => m * pow >= rough) ?? 10) * pow;
  const count = Math.ceil(max / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
