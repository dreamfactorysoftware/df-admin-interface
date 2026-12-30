import {
  reads,
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import { MaskingOverview } from '../data-masking.types';
import { dmStatus } from './dm-status';

const overview = (
  counts = { masked: 3, review: 0, clear: 9 },
  finishedAt: string | null = '2026-10-01T00:00:00Z'
): MaskingOverview => ({
  mode: 'off',
  scan: { status: 'idle', columns: 12, finishedAt },
  counts,
  you: { canGrant: true, seesRealValues: false },
});
const key = (gets: 'real' | 'masked') =>
  valuesCaller('key', 1, {
    name: 'Portal',
    values: gets,
    reads: [reads('crm', 'users', { ssn: gets })],
  });
const admins = valuesCaller('admins', 'admins', {
  reads: [reads('crm', 'users', { ssn: 'real' })],
});
const none = { masked: 0, review: 0, clear: 0 };
const masked = { newKeys: 'masked' } as const;

describe('masking status', () => {
  const light = (...args: Partial<Parameters<typeof dmStatus>>) =>
    dmStatus(args[0] ?? overview(), [], args[2], args[3], args[4], args[5])!
      .light;

  it('is open while a key gets real values nobody chose', () => {
    const values = realValues([key('real'), admins], masked);
    expect(dmStatus(overview(), [], values)).toEqual({
      light: 'open',
      title: 'holds',
      review: 0,
      next: undefined,
    });
    // Another API has nothing to do with it.
    expect(light(overview(), [], values, undefined, 'shop')).toBe('ok');
  });

  it('is green when only administrators get real values', () => {
    expect(
      light(overview(), [], realValues([key('masked'), admins], masked))
    ).toBe('ok');
  });

  it('is not finished while new keys get real values or a column waits', () => {
    const now = [key('masked')];
    expect(light(overview(), [], realValues(now))).toBe('idle');
    const waits = overview({ masked: 1, review: 2, clear: 0 });
    expect(light(waits, [], realValues(now, masked))).toBe('idle');
    expect(
      light(overview(), [], realValues(now, masked), undefined, undefined, 4)
    ).toBe('idle');
    expect(light(overview(), [], null)).toBe('idle');
  });

  it('is neither open nor green where real values were given on purpose', () => {
    const given = (columns: string[]) =>
      light(overview(), [], realValues([key('real')], masked), {
        opened: [
          { who: 'key:1', name: 'Portal', columns, by: 1, byName: 'Dora' },
        ],
        unlimited: [],
      });
    expect(given(['crm.users.ssn'])).toBe('idle');
    expect(given(['crm.users.email'])).toBe('open');
  });

  it('leads through the first steps', () => {
    const of = (o: MaskingOverview, services: object[] = []) => {
      const { title, next } = dmStatus(o, services as never, null)!;
      return [title, next];
    };
    expect(of(overview(none, null))).toEqual(['neverScanned', 'scan']);
    expect(of(overview(none))).toEqual(['nothingRead', 'database']);
    const other = { service: 'db', label: 'DB', tables: [], scannedAt: null };
    expect(of(overview(none), [other])).toEqual(['neverScanned', 'scan']);
    expect(of(overview({ masked: 1, review: 2, clear: 0 }))[1]).toBe('review');
    expect(of(overview({ masked: 0, review: 0, clear: 5 }))[0]).toBe(
      'noneFound'
    );
  });

  it('says nothing when the scan history cannot be read', () => {
    const o = overview();
    o.scan.unknown = true;
    expect(dmStatus(o, [], null)).toBeNull();
  });
});
