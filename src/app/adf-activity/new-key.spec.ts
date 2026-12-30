import { isNewKey, keyOfPage } from './new-key';

describe('the key somebody comes from', () => {
  it('is the one the page was about', () => {
    expect(keyOfPage('/home/live/12?change=ab')).toBe(12);
    expect(keyOfPage('/home/stop/12')).toBe(12);
    expect(keyOfPage('/api-connections/api-keys/12')).toBe(12);
    expect(keyOfPage('/home?caller=key:12&api=shop')).toBe(12);
    expect(keyOfPage('/home/show?caller=key%3A12')).toBe(12);
  });

  it('is none where a page is about several, or about something else', () => {
    expect(keyOfPage('/home/live/12?also=13.14')).toBeNull();
    expect(keyOfPage('/home?caller=role:12')).toBeNull();
    expect(keyOfPage('/api-connections/api-keys/create')).toBeNull();
    expect(keyOfPage('/api-connections/role-based-access/12')).toBeNull();
    expect(keyOfPage('/home')).toBeNull();
  });

  it('is new for an hour, also where two clocks differ a little', () => {
    const now = Date.UTC(2026, 11, 29, 12);
    const made = (minutes: number) => ({
      createdAt: new Date(now - minutes * 60_000),
    });
    expect(isNewKey(made(5), now)).toBe(true);
    expect(isNewKey(made(-2), now)).toBe(true);
    expect(isNewKey(made(90), now)).toBe(false);
    expect(isNewKey({ createdAt: null }, now)).toBe(false);
  });
});
