import { MaskingMode, MaskingOverview } from '../data-masking.types';
import { MaskingImpact } from '../masking-impact';
import { dmStatus } from './dm-status';

const overview = (
  mode: MaskingMode,
  counts = { masked: 3, review: 0, clear: 9 },
  finishedAt: string | null = '2026-10-01T00:00:00Z'
): MaskingOverview => ({
  mode,
  scan: { status: 'idle', columns: 12, finishedAt },
  counts,
  you: { canGrant: true, seesRealValues: false },
});
const impact = (callers: unknown[] | null) =>
  ({ callers, columns: [{}] }) as unknown as MaskingImpact;
const reads = { real: [], masked: [{}] };
const none = { masked: 0, review: 0, clear: 0 };

describe('masking status', () => {
  it('asks for attention only when a key can read them unmasked', () => {
    const now = dmStatus(overview('preview'), [], impact([reads]))!;
    expect([now.light, now.title, now.who, now.next]).toEqual([
      'open',
      'holds',
      'read',
      'turnOn',
    ]);
    expect(now.detail).toBe('preview');
    const some = { real: [], masked: [] };
    expect(dmStatus(overview('off'), [], impact([some]))!.who).toBe('readSome');
    expect(dmStatus(overview('off'), [], impact([]))!.light).toBe('warn');
  });

  it('never says nobody while that is not known', () => {
    expect(dmStatus(overview('off'), [], null)!.who).toBeUndefined();
    expect(dmStatus(overview('off'), [], impact(null))!.who).toBe('unknown');
  });

  it('is green only while masking is on', () => {
    const on = dmStatus(overview('on'), [], impact([{ real: [{}] }]))!;
    expect([on.light, on.title, on.who, on.callers]).toEqual([
      'ok',
      'masked',
      'keep',
      1,
    ]);
    for (const mode of ['off', 'preview'] as const) {
      expect(dmStatus(overview(mode), [], impact([]))!.light).not.toBe('ok');
    }
  });

  it('leads through the first steps', () => {
    const never = dmStatus(overview('off', none, null), [], null)!;
    expect([never.title, never.next]).toEqual(['neverScanned', 'scan']);
    const empty = dmStatus(overview('off', none), [], null)!;
    expect([empty.title, empty.next]).toEqual(['nothingRead', 'database']);
    const other = { service: 'db', label: 'DB', tables: [], scannedAt: null };
    expect(dmStatus(overview('off', none), [other], null)!.title).toBe(
      'neverScanned'
    );
    const queue = overview('preview', { masked: 1, review: 2, clear: 0 });
    expect(dmStatus(queue, [], impact([reads]))!.next).toBe('review');
    const clean = overview('preview', { masked: 0, review: 0, clear: 5 });
    expect(dmStatus(clean, [], null)!.title).toBe('noneFound');
  });

  it('says nothing when the scan history cannot be read', () => {
    const o = overview('off');
    o.scan.unknown = true;
    expect(dmStatus(o, [], null)).toBeNull();
  });
});
