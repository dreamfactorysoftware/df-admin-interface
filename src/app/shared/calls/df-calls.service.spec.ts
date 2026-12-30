import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfCallsService } from './df-calls.service';

describe('DfCallsService, Undo right after a press', () => {
  let http: HttpTestingController;
  const otherwise = jest.fn(() => of('written back'));
  const got = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const press = (actionId: string, types: string[], possible = true) => ({
    id: 40,
    at: '2026-12-01 10:00:00',
    actionId,
    undo: { possible },
    entries: types.map((type, i) => ({
      id: 40 - i,
      at: '2026-12-01 10:00:00',
      type,
      recordId: 'settings',
      name: 'Data masking',
      action: 'changed',
      changes: [],
    })),
  });
  const back = (id: string | undefined, rows: object[]) => {
    TestBed.inject(DfCallsService)
      .takeBack(id, ['masking'], otherwise)
      .subscribe(got);
    http
      .match(({ method }) => method === 'GET')
      .forEach(call => call.flush({ resource: rows, meta: {} }));
    return http.match(({ method }) => method === 'POST');
  };

  it('lets the history take the whole press back', () => {
    const [undo] = back('mine', [
      press('newer', ['masking']),
      press('mine', ['masking', 'masking']),
    ]);
    expect(undo.request.url).toContain('/change_log/40/undo');
    undo.flush({});
    expect(got).toHaveBeenCalledWith(null);
    expect(otherwise).not.toHaveBeenCalled();
  });

  it.each([
    ['of another kind is in it', 'mine', [press('mine', ['masking', 'key'])]],
    ['is too late', 'mine', [press('mine', ['masking'], false)]],
    ['is not there', 'mine', [press('other', ['masking'])]],
    ['has no id', undefined, []],
  ])('writes back what was where the press %s', (_, id, rows) => {
    expect(back(id, rows)).toEqual([]);
    expect(got).toHaveBeenCalledWith('written back');
  });
});

describe('DfCallsService.addresses', () => {
  function ask(reply: object) {
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const got = jest.fn();
    TestBed.inject(DfCallsService).addresses({ appId: 4 }).subscribe(got);
    const call = TestBed.inject(HttpTestingController).expectOne(({ url }) =>
      url.endsWith('request_log')
    );
    expect(call.request.params.get('view')).toBe('addresses');
    call.flush(reply);
    return got.mock.calls[0][0];
  }

  it('gives where calls came from, most first', () =>
    expect(
      ask({
        resource: [
          { address: '10.0.0.4', calls: 2, lastAt: null },
          { address: '10.0.0.9', calls: 7, tests: 1, lastAt: null },
        ],
        meta: { recorded: true },
      }).map((row: { address: string; tests: number }) => [
        row.address,
        row.tests,
      ])
    ).toEqual([
      ['10.0.0.9', 1],
      ['10.0.0.4', 0],
    ]));

  it('says that it is not known where the server answers with a list', () =>
    expect(ask({ resource: [{ id: 1 }], meta: {} })).toBeNull());
});
