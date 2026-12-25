/**
 * Calendar days for the usage charts.
 *
 * The backend buckets usage by day and serves each day as `YYYY-MM-DD`.
 * That string names a calendar day, not an instant. `new Date('2026-11-03')`
 * is midnight UTC, which is still November 2 everywhere west of UTC, so the
 * local getters return the day before. Read the parts of the string instead.
 */
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

/** Parse `YYYY-MM-DD`. Null for anything else, timestamps included. */
export function parseCalendarDate(
  value: string | null | undefined
): CalendarDate | null {
  const m = typeof value === 'string' ? CALENDAR_DATE.exec(value) : null;
  if (!m) {
    return null;
  }
  const [year, month, day] = [+m[1], +m[2], +m[3]];
  return month >= 1 && month <= 12 && day >= 1 && day <= 31
    ? { year, month, day }
    : null;
}

/** Day number of a served date (its first ten characters). NaN when undated. */
function dayMs(value: unknown): number {
  const d =
    typeof value === 'string' ? parseCalendarDate(value.slice(0, 10)) : null;
  return d ? Date.UTC(d.year, d.month - 1, d.day) : NaN;
}

/** An unbroken run of days. Long ranges are grouped: `step` days per slot. */
export interface DaySlots {
  first: number;
  step: number;
  count: number;
}

/**
 * The time axis for a set of buckets. The backend only returns days that had
 * traffic, so the window (`since` + `period`) sets the axis and quiet days
 * keep their place on it.
 */
export function daySlots(
  dates: unknown[],
  since?: string,
  period?: string
): DaySlots {
  const days = dates.map(dayMs).filter(ms => !Number.isNaN(ms));
  if (days.length === 0) {
    return { first: 0, step: 1, count: 0 };
  }
  let first = Math.min(...days);
  let last = Math.max(...days);
  const from = dayMs(since);
  const window = /^(\d+)([dh])$/.exec(period ?? '');
  if (window && !Number.isNaN(from)) {
    const span = window[2] === 'd' ? +window[1] : Math.ceil(+window[1] / 24);
    // "All" is sent as ten years: start at the first day with traffic.
    if (span <= 92) {
      first = Math.min(first, from);
      last = Math.max(last, from + span * DAY_MS);
    }
  }
  const total = Math.round((last - first) / DAY_MS) + 1;
  const step = total <= 120 ? 1 : total <= 840 ? 7 : 28;
  return { first, step, count: Math.ceil(total / step) };
}

/** Slot a served date falls in, -1 when it has no usable date. */
export function slotOf(slots: DaySlots, date: unknown): number {
  const ms = dayMs(date);
  if (Number.isNaN(ms)) {
    return -1;
  }
  const i = Math.floor((ms - slots.first) / DAY_MS / slots.step);
  return i >= 0 && i < slots.count ? i : -1;
}

const DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const DAY_YEAR = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "Nov 3" for a slot, "Nov 3 – Nov 9" with `range` when it spans days. */
export function slotLabel(slots: DaySlots, i: number, range = false): string {
  const format = slots.count * slots.step > 330 ? DAY_YEAR : DAY;
  const start = slots.first + i * slots.step * DAY_MS;
  return range && slots.step > 1
    ? `${format.format(start)} – ${format.format(start + (slots.step - 1) * DAY_MS)}`
    : format.format(start);
}

/** What one column stands for: "day", "week" or "4 weeks". */
export function slotUnit(slots: DaySlots): string {
  return slots.step === 1 ? 'day' : slots.step === 7 ? 'week' : '4 weeks';
}
