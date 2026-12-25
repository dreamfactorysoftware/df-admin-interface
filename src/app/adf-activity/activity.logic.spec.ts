import { KeyUse } from '../shared/news/news.types';
import {
  matchesKey,
  needsLook,
  shortTime,
  sortKeys,
  toCsv,
} from './activity.logic';

const now = new Date(2026, 11, 25, 15, 0);
const key = (name: string, extra: Partial<KeyUse> = {}): KeyUse => ({
  id: 1,
  name,
  active: true,
  createdAt: null,
  builtIn: false,
  lastUsedAt: null,
  lastService: null,
  lastStatus: null,
  lastDeniedAt: null,
  calledWhileStopped: false,
  refusalOpen: false,
  calls: 0,
  services: [],
  ...extra,
  others: {
    lastUsedAt: extra.lastUsedAt ?? null,
    lastDeniedAt: extra.lastDeniedAt ?? null,
    calls: extra.calls ?? 0,
    ...extra.others,
  },
});

describe('activity', () => {
  it('writes a time the way people say it', () => {
    expect(shortTime(new Date(2026, 11, 25, 0, 5), now)).toBe('Today 00:05');
    expect(shortTime(new Date(2026, 11, 24, 23, 59), now)).toBe(
      'Yesterday 23:59'
    );
    expect(shortTime(new Date(2026, 11, 3, 9, 7), now)).toBe('Dec 3, 09:07');
    expect(shortTime(new Date(2025, 11, 3, 9, 7), now)).toBe(
      'Dec 3, 2025, 09:07'
    );
    expect(shortTime(null, now)).toBe('');
  });

  it('answers whether a key was used today', () => {
    const today = key('a', { lastUsedAt: new Date(2026, 11, 25, 0, 1) });
    const yesterday = key('b', { lastUsedAt: new Date(2026, 11, 24, 23, 59) });
    expect(matchesKey(today, 'today', now)).toBe(true);
    expect(matchesKey(yesterday, 'today', now)).toBe(false);
    expect(matchesKey(key('c'), 'unused', now)).toBe(true);
  });

  it('puts refused keys first and built-in ones last', () => {
    const refused = key('refused', {
      lastDeniedAt: new Date(2026, 11, 24),
      refusalOpen: true,
    });
    const used = key('used', { lastUsedAt: now });
    const builtIn = key('admin', { builtIn: true, lastUsedAt: now });
    expect(
      sortKeys([builtIn, key('idle'), used, refused], now).map(k => k.name)
    ).toEqual(['refused', 'used', 'idle', 'admin']);
    expect(needsLook({ ...refused, refusalOpen: false }, now)).toBe(false);
    expect(needsLook({ ...refused, active: false }, now)).toBe(false);
  });

  it('exports text that opens as text', () => {
    expect(toCsv([['a,b', 'say "x"', -3, '=1+1', null]])).toBe(
      `"a,b","say ""x""",-3,'=1+1,`
    );
  });
});
