import { Subject, of, throwError } from 'rxjs';
import { systemWrites$ } from '../utilities/system-writes';
import { STATE_KINDS, changesOf, movedBy } from './changes';
import { Kept } from './kept';

const APP = '/api/v2/system/app';

describe('what a write changes', () => {
  it('a role changes the keys with it, and who gets real values', () => {
    expect(movedBy('/api/v2/system/role/4')).toEqual(
      expect.arrayContaining(['roles', 'keys', 'limits', 'agents', 'values'])
    );
    expect(movedBy(APP)).toContain('keys');
    expect(movedBy(`${APP}?ids=4`)).toContain('keys');
  });

  it('a key that is replaced is another key', () => {
    expect(movedBy('/api/v2/system/key_replace')).toEqual(['keys', 'agents']);
  });

  it('is not misled by an address that only starts the same', () => {
    expect(movedBy('/api/v2/system/service_type')).toEqual([]);
    expect(movedBy('/api/v2/system/custom')).toEqual([]);
    expect(movedBy('/api/v2/system/limit_cache/4')).toEqual([]);
  });

  it('a change taken back can be of any kind', () => {
    expect(movedBy('/api/v2/system/change_log/7/undo')).toEqual(STATE_KINDS);
    expect(movedBy('/api/v2/system/data_masking/activity/7/undo')).toEqual([
      'values',
    ]);
  });

  it('tells those who asked for that kind', () => {
    const told = jest.fn();
    const sub = changesOf('limits').subscribe(told);
    systemWrites$.next(APP);
    expect(told).not.toHaveBeenCalled();
    systemWrites$.next('/api/v2/system/limit/2');
    expect(told).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });
});

describe('Kept', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('asks once for everybody, and again after a change', () => {
    let n = 0;
    const kept = new Kept(() => of(++n), 1000, 'keys');
    const seen: Array<number | null> = [];
    const other: Array<number | null> = [];
    kept.live$.subscribe(v => seen.push(v));
    kept.live$.subscribe(v => other.push(v));
    systemWrites$.next(`${APP}/4`);
    systemWrites$.next(`${APP}/5`);
    jest.advanceTimersByTime(200);
    expect(seen).toEqual([1, 2]);
    expect(other).toEqual([1, 2]);
  });

  it('does not trust a read that a change overtook', () => {
    const answers = [new Subject<string>(), new Subject<string>()];
    let n = 0;
    const kept = new Kept(() => answers[n++], 1000, 'keys');
    const seen: string[] = [];
    kept.get().subscribe(v => seen.push(v));
    systemWrites$.next(APP);
    answers[0].next('before');
    answers[1].next('after');
    expect(seen).toEqual(['after']);
  });

  it('asks again after a failure, and lives on', () => {
    let n = 0;
    const kept = new Kept(
      () => (n++ ? of('there') : throwError(() => new Error('no'))),
      1000,
      'keys'
    );
    const seen: Array<string | null> = [];
    kept.live$.subscribe(v => seen.push(v));
    systemWrites$.next(APP);
    jest.advanceTimersByTime(200);
    expect(seen).toEqual([null, 'there']);
  });

  it('is read again when it is too old', () => {
    let n = 0;
    const kept = new Kept(() => of(++n), 1000, 'keys');
    kept.get().subscribe();
    kept.get().subscribe();
    expect(n).toBe(1);
    jest.advanceTimersByTime(1001);
    kept.get().subscribe();
    expect(n).toBe(2);
  });
});
