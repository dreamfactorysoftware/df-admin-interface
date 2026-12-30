import { newsTime } from './news-time';

const now = new Date(2026, 11, 25, 15, 0);
const at = (day: number, hour = 9, month = 11) =>
  new Date(2026, month, day, hour, 5);

describe('news times', () => {
  it('gives the hour only as long as it helps', () => {
    expect(newsTime(at(25), now, 'en')).toBe('today 09:05');
    expect(newsTime(at(24, 23), now, 'en')).toBe('yesterday 23:05');
    expect(newsTime(at(21), now, 'en')).toBe('Monday');
    expect(newsTime(at(2), now, 'en')).toBe('December 2');
  });
});
