import { daySlots, slotLabel, slotOf, slotUnit } from './calendar-date';

// Run with TZ=America/Denver as well: west of UTC, a day read as midnight UTC
// would show as the day before.
describe('day slots', () => {
  it('keeps quiet days of the window on the axis', () => {
    const slots = daySlots(
      ['2026-11-03', '2026-11-05'],
      '2026-11-01T12:00:00+00:00',
      '7d'
    );
    expect(slots.count).toBe(8);
    expect(slotLabel(slots, 0)).toBe('Nov 1');
    expect(slotLabel(slots, 7)).toBe('Nov 8');
    expect(slotOf(slots, '2026-11-05')).toBe(4);
  });

  it('starts "All" at the first day with traffic', () => {
    const slots = daySlots(
      ['2026-11-03', '2026-11-05'],
      '2016-11-01T00:00:00+00:00',
      '3650d'
    );
    expect(slots.count).toBe(3);
    expect(slotLabel(slots, 0)).toBe('Nov 3');
  });

  it('groups long ranges into weeks', () => {
    const slots = daySlots(['2026-01-01', '2026-12-31']);
    expect(slots.step).toBe(7);
    expect(slotUnit(slots)).toBe('week');
    expect(slotOf(slots, '2026-12-31')).toBe(slots.count - 1);
    expect(slotLabel(slots, 0, true)).toBe('Jan 1, 2026 – Jan 7, 2026');
  });

  it('has no slot for rows without a date', () => {
    const slots = daySlots(['2026-11-03', undefined]);
    expect(slots.count).toBe(1);
    expect(slotOf(slots, undefined)).toBe(-1);
    expect(daySlots([undefined]).count).toBe(0);
  });
});
