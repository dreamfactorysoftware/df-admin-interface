import { Change, KeyUse } from '../shared/news/news.types';
import { RECORDS } from '../shared/news/news.logic';

export type KeyFilter = 'all' | 'today' | 'refused' | 'unused';

const RECENT = 7 * 86_400_000;

const TIME = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});
const YEAR = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** "Today 14:02", "Yesterday 09:12", "Dec 3, 18:40", "Dec 3, 2025, 18:40" */
export function shortTime(date: Date | null, now = new Date()): string {
  if (!date) return '';
  const time = TIME.format(date);
  const day = (offset: number) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offset
    ).toDateString();
  if (date.toDateString() === day(0)) return `Today ${time}`;
  if (date.toDateString() === day(1)) return `Yesterday ${time}`;
  const format = date.getFullYear() === now.getFullYear() ? DAY : YEAR;
  return `${format.format(date)}, ${time}`;
}

export function matchesKey(key: KeyUse, filter: KeyFilter, now: Date): boolean {
  switch (filter) {
    case 'today':
      return key.lastUsedAt?.toDateString() === now.toDateString();
    case 'refused':
      return !!key.lastDeniedAt;
    case 'unused':
      return !key.lastUsedAt;
    default:
      return true;
  }
}

/** Refused in the last days, and nothing was done about it since. */
export function needsLook(key: KeyUse, now: Date): boolean {
  return (
    !key.builtIn &&
    !!key.others.lastDeniedAt &&
    now.getTime() - key.others.lastDeniedAt.getTime() < RECENT &&
    (key.calledWhileStopped || (key.active && key.refusalOpen))
  );
}

/** Those that need a look, then the latest call. */
export function sortKeys(keys: KeyUse[], now: Date): KeyUse[] {
  const rank = (k: KeyUse) => (needsLook(k, now) ? 0 : k.builtIn ? 2 : 1);
  const time = (k: KeyUse) => k.lastUsedAt?.getTime() ?? 0;
  return [...keys].sort(
    (a, b) =>
      rank(a) - rank(b) || time(b) - time(a) || a.name.localeCompare(b.name)
  );
}

export function changeWords(c: Change): string {
  if (c.said) return c.said;
  return `${c.action[0].toUpperCase()}${c.action.slice(1)} ${
    RECORDS[c.type].one
  }`;
}

/** Rows for a spreadsheet. Cells are always written as text. */
export function toCsv(rows: Array<Array<string | number | null>>): string {
  return rows
    .map(row =>
      row
        .map(cell => {
          const text = String(cell ?? '');
          const safe =
            typeof cell === 'string' && /^[=+\-@\t\r]/.test(text)
              ? `'${text}`
              : text;
          return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(',')
    )
    .join('\r\n');
}
