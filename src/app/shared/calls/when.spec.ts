import { keptText, zoneText } from './when';

describe('what is said once about times', () => {
  it('names the zone', () => {
    expect(zoneText(new Date('2026-12-27T00:00:00Z'))).toMatch(
      /^Times in [A-Z][\w+:-]*\.$/
    );
  });

  it('says how long calls stay', () => {
    expect(keptText({ retentionDays: 90 })).toBe('Calls are kept for 90 days.');
    expect(keptText({ retentionDays: 0 })).toBe('Calls are kept for good.');
    // An older server does not say.
    expect(keptText({ retentionDays: null })).toBe('');
  });
});
