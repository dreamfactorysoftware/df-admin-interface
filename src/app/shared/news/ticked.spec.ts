import { NewsItem } from './news.types';
import { isTicked, tickedIn, withTick } from './ticked';

const news = (over: Partial<NewsItem> = {}): NewsItem => ({
  id: 'refused|4|claims',
  kind: 'refused',
  tone: 'needs',
  text: 'Portal was refused 3 times',
  at: new Date('2026-12-26T10:00:00Z'),
  ...over,
});

describe('a notice that was dealt with', () => {
  it('comes back when something newer of it happens', () => {
    const ticked = withTick([], news());
    expect(isTicked(ticked, news())).toBe(true);
    expect(isTicked(ticked, news({ id: 'other' }))).toBe(false);
    const later = news({ at: new Date('2026-12-26T10:01:00Z') });
    expect(isTicked(ticked, later)).toBe(false);
    expect(isTicked(withTick(ticked, later), later)).toBe(true);
    expect(withTick(ticked, later)).toHaveLength(1);
  });

  it('goes by its words where it has no time', () => {
    const ticked = withTick([], news({ at: null }));
    expect(isTicked(ticked, news({ at: null }))).toBe(true);
    expect(isTicked(ticked, news({ at: null, text: 'Else' }))).toBe(false);
  });

  it('reads only what it wrote', () => {
    expect(tickedIn([['a', 'b'], ['c'], 7])).toEqual([['a', 'b']]);
    expect(tickedIn({ a: 1 })).toEqual([]);
  });
});
