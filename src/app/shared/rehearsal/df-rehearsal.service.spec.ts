import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfRehearsalService } from './df-rehearsal.service';
import { aRehearsal } from './rehearsal.fixture';

describe('DfRehearsalService', () => {
  let http: HttpTestingController;
  let service: DfRehearsalService;
  const overview = jest.fn();
  beforeEach(() => {
    overview.mockReturnValue(of({ features: ['rehearsal'] }));
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [{ provide: DfDataMaskingApiService, useValue: { overview } }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(DfRehearsalService);
  });
  afterEach(() => http.verify());

  it('sends the change, without what only this page needs', () => {
    const got = jest.fn();
    service
      .rehearse({
        callers: {
          changes: [{ kind: 'key', id: '4', values: 'masked' }],
          seenAll: true,
          version: '3',
        },
        stop: [4],
      })
      .subscribe(got);
    const call = http.expectOne(({ url }) => url.endsWith('/rehearsal'));
    expect(call.request.body).toEqual({
      callers: { changes: [{ kind: 'key', id: '4', values: 'masked' }] },
      stop: [4],
    });
    call.flush(aRehearsal());
    expect(got.mock.calls[0][0].callers).toHaveLength(1);
  });

  it('is absent on an older server and where nothing masks', () => {
    const got = jest.fn();
    overview.mockReturnValue(of({ features: ['callers'] }));
    service.rehearse({ stop: [4] }).subscribe(got);
    overview.mockReturnValue(throwError(() => new Error('404')));
    service.rehearse({ stop: [4] }).subscribe(got);
    expect(got.mock.calls).toEqual([[null], [null]]);
  });

  it('gives the answer of whoever opened the dialog once more', () => {
    const change = { stop: [4] };
    const post = () =>
      http.match(r => r.method === 'POST' && r.url.endsWith('/rehearsal'));
    const seen = jest.fn();
    service.rehearse(change, true).subscribe();
    post()[0].flush({ callers: [] });
    service.rehearse(change).subscribe(seen);
    expect(seen).toHaveBeenCalledWith({ callers: [] });
    expect(post()).toHaveLength(0);
    service.rehearse(change).subscribe();
    expect(post()).toHaveLength(1);
  });

  it('asks once when the dialog opens before the answer is there', () => {
    const change = { stop: [4] };
    const seen = jest.fn();
    service.rehearse(change, true).subscribe().unsubscribe();
    service.rehearse(change).subscribe(seen);
    http
      .expectOne(({ url }) => url.endsWith('/rehearsal'))
      .flush({ callers: [] });
    expect(seen).toHaveBeenCalledWith({ callers: [] });
  });

  it('goes by the clock of the server', () => {
    const at = new Date(Date.now() + 3_600_000).toISOString();
    service.rehearse({ stop: [4] }).subscribe();
    http
      .expectOne(({ url }) => url.endsWith('/rehearsal'))
      .flush(aRehearsal([], { callsUntil: at }));
    expect(Date.parse(service.now()) - Date.now()).toBeGreaterThan(3_500_000);
  });

  it('reads a table once, and gives no record that cannot be read', () => {
    const got = jest.fn();
    service.sample('crm', 'visits', ['a']).subscribe(got);
    service.sample('crm', 'visits', ['b']).subscribe(got);
    http
      .expectOne(({ url }) => url.endsWith('/crm/_table/visits'))
      .flush({
        resource: [
          { a: 1, b: null },
          { a: null, b: 2 },
        ],
      });
    expect(got.mock.calls.map(([found]) => found.row)).toEqual([
      { a: 1, b: null },
      { a: null, b: 2 },
    ]);
    service.sample('crm', 'other', ['a']).subscribe(got);
    http
      .expectOne(({ url }) => url.endsWith('/other'))
      .flush({}, { status: 500, statusText: 'no' });
    expect(got).toHaveBeenLastCalledWith(null);
  });
});
