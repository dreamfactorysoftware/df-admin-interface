import { aCaller } from '../calls/calls-testing';
import { previewOf } from './link-preview';

describe('What a link would show', () => {
  const row = (component: string, verbMask: number, requestorMask = 1) => ({
    ...aCaller().rows[0],
    service: 'claims',
    component,
    verbMask,
    requestorMask,
  });

  it('has the tables and no key', () => {
    const shown = previewOf(
      aCaller({
        apiKey: 'secret',
        rows: [
          row('_table/a/*', 1),
          row('_table/b/*', 13),
          row('_table/c/*', 1),
          row('_table/d/*', 1),
          // Only for scripts.
          row('_table/e/*', 1, 2),
        ],
      }),
      'https://api.test/api/v2'
    );
    expect(JSON.stringify(shown)).not.toContain('secret');
    expect(shown.tables?.map(({ table, can }) => [table, can])).toEqual([
      ['a', 'r'],
      ['b', 'ru'],
      ['c', 'r'],
    ]);
    expect(shown.more_tables).toBe(1);
    expect(shown.tables?.[0].address).toBe(
      'https://api.test/api/v2/claims/_table/a'
    );
  });
});
