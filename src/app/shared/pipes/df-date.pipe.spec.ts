import { DfDatePipe, formatDate } from './df-date.pipe';

describe('dfDate', () => {
  // Local parts, so the tests hold in every time zone.
  const moment = new Date(2026, 11, 24, 23, 32, 57);

  it('shows date and time with 24 hours, seconds on request', () => {
    const pipe = new DfDatePipe();
    expect(pipe.transform(moment)).toBe('Dec 24, 2026, 23:32');
    expect(pipe.transform(moment.toISOString(), 'seconds')).toBe(
      'Dec 24, 2026, 23:32:57'
    );
    expect(formatDate(new Date(2026, 11, 24, 0, 5))).toBe(
      'Dec 24, 2026, 00:05'
    );
  });

  it('reads a server date without a zone as UTC', () => {
    const server = moment.toISOString().replace('T', ' ').slice(0, 19);
    expect(formatDate(server)).toBe('Dec 24, 2026, 23:32');
  });

  it('leaves out what is missing and keeps what is no date', () => {
    expect(formatDate(null)).toBe('');
    expect(formatDate('')).toBe('');
    expect(formatDate('soon')).toBe('soon');
  });
});
