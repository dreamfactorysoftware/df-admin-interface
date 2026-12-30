import { HttpHeaders } from '@angular/common/http';
import { becauseOf, isEmptyAnswer, saidByAnswer } from './found-nothing';

describe('why a call found nothing', () => {
  it('names the columns of each reason', () => {
    expect(
      becauseOf({
        filter: ['score', 'email'],
        compared: ['id'],
        link: [{ related: 'orders_by_customer_id', column: 'customer_id' }],
      })
    ).toEqual([
      { key: 'filter', fill: { columns: 'score, email' } },
      { key: 'compared', fill: { columns: 'id' } },
      {
        key: 'link',
        fill: { related: 'orders_by_customer_id', column: 'customer_id' },
      },
    ]);
  });

  it('says so of a filter that could not be read', () => {
    expect(becauseOf({ filter: ['*'] })).toEqual([
      { key: 'filterAny', fill: {} },
    ]);
  });

  it('claims nothing where nothing is known', () => {
    expect(becauseOf(null)).toEqual([]);
    expect(becauseOf(undefined)).toEqual([]);
    expect(becauseOf({ filter: [], compared: [], link: [] })).toEqual([]);
  });

  it('reads it from an answer without records, and from no other', () => {
    const headers = new HttpHeaders({
      'X-DreamFactory-Masking-Rewrites': 'filter:last%20name, order:score',
    });
    expect(saidByAnswer(headers, true)).toEqual({ filter: ['last name'] });
    expect(saidByAnswer(headers, false)).toBeNull();
    expect(saidByAnswer(new HttpHeaders(), true)).toBeNull();
    expect(isEmptyAnswer({ resource: [] })).toBe(true);
    expect(isEmptyAnswer({ resource: [{ id: 1 }] })).toBe(false);
    expect(isEmptyAnswer({ id: 1 })).toBe(false);
    expect(isEmptyAnswer(null)).toBe(false);
  });
});
