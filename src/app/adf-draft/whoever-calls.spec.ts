import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DfPaidReadsService } from '../shared/live/paid-reads.service';
import {
  Share,
  USER_EMAIL,
  WhoeverCallsService,
  filterFor,
  fromCaller,
  lookupNames,
  valuesOf,
} from './whoever-calls';

const one = { id: 7, name: 'One', email: 'one@example.com' };
const own = [{ name: 'owner_mail', operator: '=', value: USER_EMAIL }];

describe('whoever calls', () => {
  it('knows a value of the caller from text in braces', () => {
    expect(fromCaller('{user.email}')).toBe('user.email');
    expect(fromCaller('{region}')).toBe('region');
    expect(fromCaller('north')).toBeNull();
    expect(fromCaller('{6F9619FF-8B86-D011-B42D-00C04FC964FF}')).toBeNull();
  });

  it('offers no lookup key that is private for anybody', () => {
    expect(
      lookupNames([
        { name: 'region' },
        { name: 'secret', private: false },
        { name: 'secret', private: true },
        { name: 'region' },
        { name: 'area' },
      ])
    ).toEqual(['area', 'region']);
  });

  it('puts the values of one person into the conditions', () => {
    const values = valuesOf(one, [{ name: 'region', value: "O'Hara" }]);
    expect(filterFor(own, values)).toBe("(owner_mail = 'one@example.com')");
    expect(
      filterFor(
        [
          { name: 'region', operator: 'starts with', value: '{region}' },
          { name: 'closed', operator: 'is null', value: '' },
        ],
        values,
        'OR'
      )
    ).toBe("(region like 'O''Hara%') OR (closed is null)");
  });

  it('has no filter where the value is missing', () => {
    const area = [{ name: 'area', operator: '!=', value: '{area}' }];
    expect(filterFor(area, valuesOf(one))).toBeNull();
    expect(
      filterFor(area, valuesOf(one, [{ name: 'area', value: ' ' }]))
    ).toBeNull();
  });

  describe('for one person', () => {
    let http: HttpTestingController;
    let got: Share | null;
    const ask = () => {
      got = null;
      TestBed.inject(WhoeverCallsService)
        .share('shop', 'orders', own, 'AND', 'One@example.com')
        .subscribe(share => (got = share));
    };

    beforeEach(() => {
      TestBed.configureTestingModule({
        imports: [HttpClientTestingModule],
        providers: [
          { provide: DfPaidReadsService, useValue: { ask: () => of(true) } },
        ],
      });
      http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => http.verify());

    const people = (resource: object[]) =>
      http.expectOne(({ url }) => url.endsWith('/user')).flush({ resource });

    it('counts the rows and reads none', () => {
      ask();
      people([one]);
      const first = http.expectOne(({ url }) =>
        url.endsWith('/shop/_table/orders')
      );
      expect(first.request.params.get('count_only')).toBe('true');
      expect(first.request.params.get('filter')).toContain('one@example.com');
      first.flush(20);
      const all = http.expectOne(({ url }) =>
        url.endsWith('/shop/_table/orders')
      );
      expect(all.request.params.get('count_only')).toBe('true');
      expect(all.request.params.has('filter')).toBe(false);
      all.flush(40);
      expect(got).toEqual({ state: 'rows', rows: 20, of: 40 });
    });

    it('says so when nobody has the address', () => {
      ask();
      people([]);
      expect(got).toEqual({ state: 'nobody' });
    });
  });
});
