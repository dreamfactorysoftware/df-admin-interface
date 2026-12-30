import { realValues, valuesCaller } from '../access/real-values.fixture';
import { Scanned, leaving, onceMasked } from './leaving';

const scan: Scanned[] = [
  {
    table: 'members',
    column: 'ssn',
    verdict: 'masked',
    tier: 'restricted',
    class: 'national_id',
  },
];
const values = realValues([valuesCaller('key', 7, { values: 'masked' })]);

describe('what goes out once somebody may read a table', () => {
  it('is what the server says of the caller', () => {
    const of = (who: { key: number } | { role: number }) =>
      leaving('claims', 'members', who, scan, values, null);
    expect(of({ key: 7 })).toMatchObject({ clear: [], masked: ['ssn'] });
    expect(of({ role: 8 }).clear).toEqual(['ssn']);
    expect(of({ key: 8 }).unsure).toEqual(['ssn']);
  });

  it('promises a mask only for what a scan saw', () => {
    const who = { role: 8 };
    const seen = leaving('claims', 'members', who, scan, values, null);
    expect(onceMasked(seen)).toMatchObject({ clear: [], masked: ['ssn'] });
    const named = leaving('claims', 'members', who, null, values, ['ssn']);
    expect(onceMasked(named).clear).toEqual(['ssn']);
  });
});
