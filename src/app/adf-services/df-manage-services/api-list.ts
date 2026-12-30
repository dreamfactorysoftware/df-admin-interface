import { parseDfDate } from 'src/app/shared/utilities/access-usage';

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** "Dec 24, 2026" of a server date, in the reader's own time zone. */
export function formatDay(value: string | null | undefined): string {
  const date = parseDfDate(value);
  return date ? DAY.format(date) : '';
}
