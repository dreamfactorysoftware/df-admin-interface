import { Call, Used } from 'src/app/shared/calls/calls.types';
import { isPrivate } from 'src/app/shared/utilities/local-address';
import { KeyDays, tooLittle, verdictOf } from './key-verdict';

const start = new Date(2026, 11, 26);
/** Hours after the last day began; negative on the days before. */
const at = (hours: number) => new Date(start.getTime() + hours * 3_600_000);
const used = (over: Partial<Used>): Used => ({
  appId: 4,
  caller: 'Portal',
  roleId: 1,
  service: 'lending',
  table: 'loan',
  verb: 'GET',
  ok: 60,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 600,
  firstAt: at(-140),
  lastAt: at(10),
  ...over,
});
const call = (hours: number) => ({ at: at(hours) }) as Call;
const from = (address: string, first: number, last = 9) => ({
  address,
  firstAt: at(first).toISOString(),
  lastAt: at(last).toISOString(),
  calls: 1,
  refused: 0,
});
const days = (over: Partial<KeyDays> = {}): KeyDays => ({
  since: at(-144),
  start,
  week: [used({})],
  today: [used({ ok: 10, rows: 100 })],
  addresses: { resource: [from('192.0.2.1', -100)], meta: {} },
  // Newest first.
  calls: [call(10), call(-13), call(-38)],
  ...over,
});

describe('the calls of today beside those of the days before', () => {
  it('are usual, and it says what was compared', () => {
    expect(verdictOf(days())).toEqual({
      odd: [],
      compared: ['addresses', 'tables', 'amount', 'time'],
    });
  });

  it('are not judged by too little', () => {
    expect(verdictOf(days({ today: [] }))).toBeNull();
    expect(verdictOf(days({ since: at(-40) }))).toBeNull();
    expect(verdictOf(days({ week: [used({ ok: 25 })] }))).toBeNull();
  });

  it('says why it cannot tell', () => {
    expect(tooLittle(days({ since: at(-40) }))?.key).toBe('days');
    expect(tooLittle(days({ week: [used({ ok: 25 })] }))).toEqual({
      key: 'few',
      n: 15,
    });
    expect(tooLittle(days({ today: [] }))).toBeNull();
    expect(tooLittle(days())).toBeNull();
  });

  it('names what is new', () => {
    const verdict = verdictOf(
      days({
        week: [
          used({ ok: 260, rows: 4600 }),
          used({ table: 'borrower', ok: 0, refused: 2, firstAt: at(3) }),
          used({ verb: 'POST', ok: 1, firstAt: at(3) }),
          // Known from before with another method.
          used({ verb: 'PATCH', table: 'branch', ok: 1, firstAt: null }),
        ],
        today: [used({ ok: 200, rows: 4000 })],
        addresses: { resource: [from('192.0.2.1', -9), from('192.0.2.9', 3)] },
        calls: [call(10), call(3), call(-13)],
      })
    );
    expect(verdict?.odd).toEqual([
      { key: 'address', params: { names: '192.0.2.9' } },
      { key: 'read', params: { names: 'borrower' } },
      { key: 'change', params: { names: 'loan' } },
      { key: 'calls', params: { n: '200', average: '11' } },
      { key: 'rows', params: { n: '4,000', average: '400' } },
      { key: 'time', params: { at: '03:00' } },
    ]);
  });

  it('leaves out what nobody can tell', () => {
    const compared = (over: Partial<KeyDays>) =>
      verdictOf(days(over))?.compared;
    expect(compared({ calls: null })).not.toContain('time');
    expect(compared({ addresses: null })).not.toContain('addresses');
    expect(compared({ shared: '192.0.2.1' })).not.toContain('addresses');
    const meta = { withoutAddress: { calls: 2, lastAt: null } };
    expect(
      compared({ addresses: { resource: [from('192.0.2.1', 3)], meta } })
    ).not.toContain('addresses');
  });
});

it('knows an address of a private network', () => {
  const [yes, no] = [
    ['10.0.0.1', '192.168.32.1', '172.20.1.1', '::1', 'fd00::1'],
    ['192.0.2.1', '172.40.0.1', '2001:db8::1'],
  ];
  expect(yes.every(isPrivate)).toBe(true);
  expect(no.some(isPrivate)).toBe(false);
});
