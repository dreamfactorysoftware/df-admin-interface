import { Recorded } from './calls.types';

const TIME = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const EXACT = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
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

/** "Today 14:02", "Yesterday 09:12", "Dec 3, 18:40", "Dec 3, 2025, 18:40";
 *  `seconds` where calls follow each other closely. */
export function shortTime(
  date: Date | null,
  now = new Date(),
  seconds = false
): string {
  if (!date) return '';
  const time = (seconds ? EXACT : TIME).format(date);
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

/** For paper, which is read on another day: "Dec 3, 2025, 18:40". */
export const paperTime = (date: Date): string =>
  `${YEAR.format(date)}, ${TIME.format(date)}`;

/** The same inside a sentence: "today 14:02". */
export function inText(date: Date, now = new Date()): string {
  return shortTime(date, now).replace(/^(Today|Yesterday)/, day =>
    day.toLowerCase()
  );
}

/** "Times in GMT+1.": once on a page with times of the server's log. */
export const zoneText = (date = new Date()): string =>
  `Times in ${
    new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
      .formatToParts(date)
      .find(({ type }) => type === 'timeZoneName')?.value ?? 'local time'
  }.`;

/** How long the calls stay. Empty where the server does not say. */
export function keptText({ retentionDays: days }: Recorded) {
  if (days === null || days === undefined) return '';
  return days ? `Calls are kept for ${days} days.` : 'Calls are kept for good.';
}
