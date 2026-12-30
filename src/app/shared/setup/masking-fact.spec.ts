import { of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { ServiceTables } from 'src/app/adf-data-masking/data-masking.types';
import { column } from 'src/app/adf-data-masking/dm-testing';
import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import { columnsToCount, maskingFact } from './masking-fact';

const services = (columns: number): ServiceTables[] => [
  {
    service: 'crm',
    label: 'CRM',
    scannedAt: '2026-12-25T16:17:06Z',
    tables: [
      {
        name: 'users',
        columns: { masked: 1, review: 1, clear: columns - 2 },
        strip: [
          { column: 'ssn', mark: 'restricted' },
          { column: 'note', mark: 'review' },
          ...Array(columns - 2).fill({ column: 'x', mark: 'clear' }),
        ],
      },
    ],
  },
];
const values = realValues([
  valuesCaller('key', 1, {
    reads: [
      reads('crm', 'users', { ssn: 'masked', note: 'real', plan: 'real' }),
    ],
  }),
]);
const columns = [
  column(),
  column({ id: 'crm.users.note', column: 'note', verdict: 'review' }),
  // The scan could not judge it: in "To check", and in no number beside a key.
  column({
    id: 'crm.users.id',
    column: 'id',
    verdict: 'clear',
    checked: false,
    uncheckedReason: 'key_column',
  }),
];

describe('maskingFact', () => {
  it('leaves out who gets what is not personal, not what waits for a decision', () => {
    const fact = maskingFact(services(3), values, columns);
    expect(fact.values.callers[0].reads[0].columns).toMatchObject([
      { name: 'ssn' },
      { name: 'note' },
    ]);
    expect(fact.services['crm']).toEqual({
      scanned: true,
      masked: 1,
      review: 1,
    });
  });

  it('says that its number is not all of them without the columns', () => {
    expect(maskingFact(services(3), values, null).services['crm']).toEqual({
      scanned: true,
      masked: 1,
      review: 1,
      reviewCut: true,
    });
  });

  it('does not read thousands of columns for a number', () => {
    const read = jest.fn(() => of(columns));
    const api = { columns: read } as unknown as DfDataMaskingApiService;
    const got: unknown[] = [];
    columnsToCount(services(3), api).subscribe(all => got.push(all));
    columnsToCount(services(4000), api).subscribe(all => got.push(all));
    expect(got).toEqual([columns, null]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
