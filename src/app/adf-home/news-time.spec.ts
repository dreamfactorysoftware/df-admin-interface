import { newsTime, sinceText } from './news-time';

const now = new Date(2026, 11, 25, 15, 0);
const at = (day: number, hour = 9, month = 11) =>
  new Date(2026, month, day, hour, 5);

describe('news times', () => {
  it('names the last visit the way people say it', () => {
    expect(sinceText(null, now, 'en')).toEqual({ when: 'never' });
    expect(sinceText(at(25), now, 'en')).toEqual({
      when: 'today',
      day: '09:05',
    });
    expect(sinceText(at(24, 23), now, 'en').when).toBe('yesterday');
    expect(sinceText(at(22), now, 'en')).toEqual({
      when: 'day',
      day: 'Tuesday',
    });
    // A week ago it was a Friday too.
    expect(sinceText(at(18), now, 'en').day).toBe('December 18');
  });

  it('gives the hour only as long as it helps', () => {
    expect(newsTime(at(25), now, 'en')).toBe('today 09:05');
    expect(newsTime(at(24, 23), now, 'en')).toBe('yesterday 23:05');
    expect(newsTime(at(21), now, 'en')).toBe('Monday');
    expect(newsTime(at(2), now, 'en')).toBe('December 2');
  });
});
