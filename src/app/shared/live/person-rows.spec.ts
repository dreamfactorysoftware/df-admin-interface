import { HttpClient } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { withPersonRows } from './person-rows';
import { Tried, asSaid } from './tries';

describe('rows that only a person gets', () => {
  let http: HttpTestingController;
  let out: Tried[] = [];

  const tried = (table: string, status: number, allowed = true): Tried => ({
    api: 'plant',
    table,
    allowed,
    status,
    answer: null,
  });
  const mark = (...all: Tried[]) =>
    withPersonRows(TestBed.inject(HttpClient), 4, all, () => 9).subscribe(
      marked => (out = marked)
    );
  const line = (table: string, value: string, serviceId = 9) => ({
    serviceId,
    component: `_table/${table}/*`,
    filters: [{ name: 'plant_id', operator: '=', value }],
  });
  const answer = (...lines: object[]) =>
    http
      .expectOne(({ url }) => url.endsWith('/system/role/4'))
      .flush({ roleServiceAccessByRoleId: lines });

  beforeEach(() => {
    out = [];
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it.each(['{user.email}', '{plant}', '{strtolower(user.email)}'])(
    'takes an error for a table by %s as it should be',
    value => {
      mark(tried('reading', 400), tried('stock', 200));
      answer(line('reading', value));
      expect(out.map(({ needsPerson }) => !!needsPerson)).toEqual([
        true,
        false,
      ]);
      expect(out.every(asSaid)).toBe(true);
    }
  );

  it.each(['1', '{app.id}', '{role.name}'])(
    'leaves an error for a table by %s what it is',
    value => {
      mark(tried('reading', 400));
      answer(line('reading', value), line('stock', '{plant}'));
      expect(out.some(asSaid)).toBe(false);
    }
  );

  it('does not take the rule of another API for it', () => {
    mark(tried('reading', 500));
    answer(line('reading', '{plant}', 8));
    expect(out.some(asSaid)).toBe(false);
  });

  it('asks nothing where every answer is clear', () => {
    mark(tried('reading', 200), tried('stock', 403), tried('part', 403, false));
    expect(out).toHaveLength(3);
  });

  it('leaves the answers as they came where the role cannot be read', () => {
    mark(tried('reading', 400));
    http
      .expectOne(({ url }) => url.endsWith('/system/role/4'))
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(out[0].needsPerson).toBeUndefined();
  });
});
