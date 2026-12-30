import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import { KeyAccess, outsiderOf, rankTables } from './tables';

describe('rankTables', () => {
  const values = realValues([
    valuesCaller('admins', 'admins', {
      reads: [
        reads('crm', 'big', { a: 'real', b: 'real', c: 'real' }),
        reads('crm', 'people', { name: 'real' }),
        reads('shop', 'orders', { email: 'real' }),
      ],
    }),
    valuesCaller('key', 1, {
      reads: [reads('crm', 'people', { name: 'masked' })],
    }),
    valuesCaller('key', 2, {
      active: false,
      reads: [reads('crm', 'big', { a: 'masked' })],
    }),
  ]);

  it('begins where one gets masked what another gets real', () => {
    expect(rankTables(values, 'crm')).toEqual([
      { service: 'crm', table: 'people', differs: true, difference: 1 },
      { service: 'crm', table: 'big', differs: false, difference: 0 },
    ]);
  });

  it('knows nothing where nobody says who gets what', () => {
    expect(rankTables(null)).toEqual([]);
  });

  const key = (id: number, ...tables: ReturnType<typeof reads>[]) =>
    valuesCaller('key', id, { reads: tables });
  const names = (...args: Parameters<typeof rankTables>) =>
    rankTables(...args).map(({ table }) => table);

  it('sees no difference where every key gets the same', () => {
    const same = reads('crm', 'people', { name: 'real', mail: 'real' });
    expect(rankTables(realValues([key(1, same), key(2, same)]))).toEqual([
      { service: 'crm', table: 'people', differs: false, difference: 0 },
    ]);
  });

  it('counts a table that one reads and another is refused', () => {
    const people = reads('crm', 'people', { name: 'real', mail: 'real' });
    const visits = reads('crm', 'visits', { note: 'real' });
    const [first, second] = rankTables(
      realValues([key(1, people, visits), key(2, people)])
    );
    expect(first).toMatchObject({ table: 'visits', differs: true });
    expect(second).toMatchObject({ table: 'people', differs: false });
  });

  it('puts covered, as stored and refused before two of them, then counts columns', () => {
    const wide = (gets: 'real' | 'masked') =>
      reads('crm', 'wide', { a: gets, b: gets, c: gets });
    const narrow = (gets: 'real' | 'masked') =>
      reads('crm', 'narrow', { a: gets });
    const three = (gets: 'real' | 'masked') =>
      reads('crm', 'three', { a: gets });
    expect(
      names(
        realValues([
          key(1, narrow('real'), wide('real'), three('real')),
          key(2, narrow('masked'), wide('masked'), three('masked')),
          key(3, narrow('real'), wide('real')),
        ])
      )
    ).toEqual(['three', 'wide', 'narrow']);
  });

  describe('with what the roles of the keys allow', () => {
    const row = (service: string, component: string, verbMask = 1) => ({
      service,
      component,
      verbMask,
      requestorMask: 3,
    });
    const access = (id: number, ...rows: KeyAccess['rows']): KeyAccess => ({
      id,
      rows,
    });

    it('finds the difference without masking', () => {
      const keys = [
        access(1, row('crm', '_table/visits'), row('crm', '_table/plans/*')),
        access(2, row('crm', '_table/visits'), row('crm', '_table/notes', 2)),
      ];
      expect(rankTables(null, undefined, keys)).toEqual([
        { service: 'crm', table: 'plans', differs: true, difference: 2000 },
        { service: 'crm', table: 'visits', differs: false, difference: 0 },
      ]);
    });

    it('takes a table as one whatever case it is written in', () => {
      const values = realValues([
        key(1, reads('crm', 'People', { name: 'real' })),
      ]);
      expect(
        names(values, 'crm', [
          access(1, row('crm', '_table/people')),
          access(2, row('shop', '*')),
        ])
      ).toEqual(['People']);
    });

    it('knows a key that reads nothing of an API', () => {
      const inside = access(1, row('crm', '_table/visits'));
      const outside = access(2, row('shop', '*'));
      expect(outsiderOf([inside, access(3), outside], 'crm')).toBe(outside);
      expect(outsiderOf([inside, access(3)], 'crm')).toBeNull();
    });
  });
});
