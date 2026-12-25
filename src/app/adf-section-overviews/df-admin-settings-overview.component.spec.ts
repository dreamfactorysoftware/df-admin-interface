import { Caller } from '../shared/access/access.types';
import { keyFact } from './df-admin-settings-overview.component';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const key = (over: Partial<Caller> = {}) =>
  ({ active: true, roleId: 1, lastDeniedAt: null, ...over }) as Caller;
const denied = (hoursAgo: number) => ({
  lastDeniedAt: new Date(NOW - hoursAgo * 3_600_000),
});

describe('keyFact', () => {
  it('has nothing to add when every key works', () => {
    expect(keyFact([key(), key(denied(30))], NOW)).toBeNull();
    expect(keyFact([key({ roleId: null, ...denied(1) })], NOW)).toBeNull();
  });

  it('names refused keys before stopped ones', () => {
    const stopped = key({ active: false });
    expect(keyFact([stopped, key()], NOW)).toEqual({ key: 'stopped', n: 1 });
    expect(keyFact([stopped, key(denied(2)), key(denied(3))], NOW)).toEqual({
      key: 'refused',
      n: 2,
    });
  });
});
