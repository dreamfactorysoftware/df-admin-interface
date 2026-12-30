import { addressLines, knownFrom } from './df-key-addresses.component';

const now = new Date(2026, 11, 26, 12);
const at = (day: number, hour: number) =>
  new Date(2026, 11, day, hour).toISOString();
const row = (address: string | null, firstAt: string | null) => ({
  address,
  firstAt,
  lastAt: firstAt,
  calls: 1,
  refused: 0,
});
const resource = [
  row('10.0.0.1', at(20, 9)),
  row('10.0.0.2', at(26, 9)),
  row(null, at(20, 9)),
  // Only tried from these pages.
  row('10.0.0.3', null),
];
const marked = (known: Date | null) =>
  addressLines({ resource }, known, {}, now).map(l => [l.address, l.isNew]);

describe('the addresses of a key', () => {
  it('marks the ones that called today for the first time', () => {
    expect(marked(new Date(at(19, 9)))).toEqual([
      ['10.0.0.1', false],
      ['10.0.0.2', true],
    ]);
  });

  it('counts the same 7 days as the page', () => {
    const week = { resource: [{ ...resource[1], calls: 7, refused: 2 }] };
    expect(
      addressLines({ resource }, null, week, now).map(l => [l.calls, l.refused])
    ).toEqual([
      ['0', ''],
      ['7', '2'],
    ]);
  });

  it('knows them since the last call without one', () => {
    const log = new Date(at(19, 9));
    const meta = { withoutAddress: { calls: 3, lastAt: at(26, 8) } };
    expect(knownFrom({ meta }, log)).toEqual(new Date(at(26, 8)));
    expect(knownFrom({ meta: {} }, log)).toBe(log);
  });

  it('calls none new when the log began today or nobody knows', () => {
    for (const known of [new Date(at(26, 8)), null]) {
      expect(marked(known).some(([, isNew]) => isNew)).toBe(false);
    }
  });
});
