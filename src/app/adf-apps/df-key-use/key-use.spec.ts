import { Call } from 'src/app/shared/calls/calls.types';
import { addressUse, couldRead, personalUse, tablesRead } from './key-use';

const call = (extra: Partial<Call>): Call =>
  ({ outcome: 'ok', maskedFields: [], realFields: [], ...extra }) as Call;

describe('what a key was used for', () => {
  it('names personal data once, and as real where it was so once', () => {
    expect(
      personalUse([
        call({ realFields: ['name', 'ssn'] }),
        call({ maskedFields: ['ssn', 'email'] }),
        call({ realFields: null, maskedFields: null }),
        call({ outcome: 'refused', realFields: null }),
      ])
    ).toEqual({
      real: ['name', 'ssn'],
      masked: ['email'],
      nothing: [],
      unknown: 1,
      of: 3,
    });
  });

  it('says per table what was read, and what could have been', () => {
    const get = { verb: 'GET', service: 'lending' } as const;
    const read = tablesRead([
      call({ ...get, table: 'loan', rows: 30 }),
      call({ ...get, table: 'loan', rows: 10 }),
      call({ ...get, table: 'borrower', rows: 2, realFields: ['name'] }),
      call({ ...get, verb: 'POST', table: 'note', rows: 1 }),
    ]);
    expect(read).toMatchObject([
      { table: 'borrower', rows: 2, real: ['name'] },
      { table: 'loan', rows: 40, real: [], masked: [], unknown: 0 },
    ]);
    const access = [
      {
        service: 'lending',
        component: '_table/borrower/*',
        verbMask: 1,
        requestorMask: 1,
      },
    ];
    const personal = new Map([
      [
        'lending',
        new Map([
          ['borrower', ['name', 'tax_id']],
          ['staff', ['salary']],
        ]),
      ],
    ]);
    expect(couldRead(access, personal, read)).toEqual([
      { table: 'borrower', columns: ['tax_id'] },
    ]);
  });

  it('says none only of what is known', () => {
    expect(personalUse([call({})])).toMatchObject({ unknown: 0, of: 1 });
    expect(personalUse([])).toMatchObject({ unknown: 0, of: 0 });
    // A server that does not write it down.
    expect(
      personalUse([call({ realFields: undefined, maskedFields: undefined })])
    ).toBeNull();
  });

  it('counts the addresses that called', () => {
    const row = (address: string | null, calls: number) => ({
      address,
      calls,
      refused: 0,
      firstAt: null,
      lastAt: null,
    });
    const meta = { recorded: true, withoutAddress: { calls: 3, lastAt: null } };
    const resource = [row('10.0.0.1', 2), row('10.0.0.2', 0), row(null, 3)];
    expect(addressUse({ resource, meta })).toEqual({
      count: '1',
      names: '10.0.0.1',
      without: 3,
    });
    expect(addressUse({ resource, meta: { truncated: true } })).toMatchObject({
      count: '1+',
      names: '',
    });
    expect(addressUse(null)).toBeNull();
  });
});
