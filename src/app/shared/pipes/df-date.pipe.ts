import { Pipe, PipeTransform } from '@angular/core';
import { parseDfDate } from '../utilities/access-usage';

const format = (timeStyle: 'short' | 'medium') =>
  new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle,
    hourCycle: 'h23',
  });
const MINUTES = format('short');
const SECONDS = format('medium');

/**
 * A moment in local time: "Dec 24, 2026, 23:32", with 'seconds'
 * "Dec 24, 2026, 23:32:57". A server date without a zone is UTC. Text that is
 * no date stays as it is, and nothing gives ''.
 */
export function formatDate(
  value: string | number | Date | null | undefined,
  precision: 'minutes' | 'seconds' = 'minutes'
): string {
  if (value == null || value === '') return '';
  const date = typeof value === 'string' ? parseDfDate(value) : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return String(value);
  return (precision === 'seconds' ? SECONDS : MINUTES).format(date);
}

/** {{ row.createdDate | dfDate }} or {{ entry.time | dfDate: 'seconds' }} */
@Pipe({ name: 'dfDate', standalone: true })
export class DfDatePipe implements PipeTransform {
  transform = formatDate;
}
