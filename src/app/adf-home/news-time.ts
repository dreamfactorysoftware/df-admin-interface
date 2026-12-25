const DAY_MS = 86_400_000;

const midnight = (date: Date) => new Date(date).setHours(0, 0, 0, 0);
const daysAgo = (date: Date, now: Date) =>
  Math.round((midnight(now) - midnight(date)) / DAY_MS);

export interface SinceText {
  /** today = here earlier today, never = first visit. */
  when: 'today' | 'yesterday' | 'day' | 'never';
  /** "Tuesday", "3 December" when a weekday would be ambiguous, or "14:02". */
  day?: string;
}

export function sinceText(
  last: Date | null,
  now: Date,
  locale: string
): SinceText {
  if (!last) return { when: 'never' };
  const days = daysAgo(last, now);
  if (days <= 0) return { when: 'today', day: clock(last, locale) };
  return {
    when: days === 1 ? 'yesterday' : 'day',
    day: dayName(last, days, locale),
  };
}

function dayName(date: Date, days: number, locale: string): string {
  return date.toLocaleDateString(
    locale,
    days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }
  );
}

/** "today 14:02", "yesterday 09:12", "Monday", "3 December" */
export function newsTime(at: Date, now: Date, locale: string): string {
  const days = daysAgo(at, now);
  if (days > 1) return dayName(at, days, locale);
  const day = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
    -Math.max(0, days),
    'day'
  );
  return `${day} ${clock(at, locale)}`;
}

function clock(at: Date, locale: string): string {
  return at.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}
