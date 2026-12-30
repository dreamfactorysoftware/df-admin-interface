import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, of } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { DfCallsService } from '../calls/df-calls.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { CallerColumnsService, Looked, Place } from './caller-columns.service';
import { DfRulesService } from './df-rules.service';

const PLACE: Place = {
  role: 4,
  service: 'shop',
  table: 'claims',
  callers: ['key:9'],
  ai: false,
};

describe('CallerColumnsService', () => {
  let service: CallerColumnsService;
  let http: HttpTestingController;
  const book = signal<object | null>(null);
  const takeBack = jest.fn(() => of(null));

  beforeEach(() => {
    book.set({ facts: { values: { decides: true } } });
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: DfRulesService, useValue: { book } },
        { provide: DfCallsService, useValue: { takeBack } },
        {
          provide: DfDataMaskingApiService,
          useValue: { columns: () => of([]) },
        },
        {
          provide: DfSystemConfigDataService,
          useValue: {
            environment$: new BehaviorSubject({
              platform: { rules: { draft: true } },
            }),
          },
        },
      ],
    });
    service = TestBed.inject(CallerColumnsService);
    http = TestBed.inject(HttpTestingController);
  });

  it('is there only where the server keeps an answer for one caller', () => {
    expect(service.there()).toBe(true);
    book.set({ facts: { values: { decides: false } } });
    expect(service.there()).toBe(false);
    book.set({ facts: { values: null } });
    expect(service.there()).toBe(false);
  });

  it('looks without changing the role', () => {
    let looked: Looked | undefined;
    service
      .look(PLACE, [{ column: 'born', gets: 'held' }])
      .subscribe(one => (looked = one));
    const { request, flush } = (() => {
      const one = http.expectOne(({ url }) => url.endsWith('rule_draft/check'));
      return { request: one.request, flush: one.flush.bind(one) };
    })();
    expect(request.body).toEqual({
      roles: [{ ref: 'r1', id: 4 }],
      look: [{ role: 'r1', service: 'shop', table: 'claims' }],
      data: [
        {
          role: 'r1',
          service: 'shop',
          table: 'claims',
          column: 'born',
          gets: 'held',
        },
      ],
      for: ['key:9'],
    });
    flush({ seen: 'abc', data: { columns: [], blocks: [] } });
    // A server that does not know who else is hit is not taken for a no.
    expect(looked).toMatchObject({ seen: 'abc', others: null, blocked: null });
    // Nor is one that does not say what becomes of later columns.
    expect(looked?.later).toBeNull();
  });

  it('hands on what becomes of later columns', () => {
    let looked: Looked | undefined;
    service.look(PLACE).subscribe(one => (looked = one));
    const later = { role: 'r1', gets: 'covered', like: null };
    http
      .expectOne(({ url }) => url.endsWith('rule_draft/check'))
      .flush({ seen: 'abc', data: { later: [later] } });
    expect(looked?.later).toEqual(later);
  });

  it('saves what was looked at, for AI sessions of the role as well', () => {
    const done = jest.fn();
    service
      .save({ ...PLACE, ai: true }, [{ column: 'born', gets: 'real' }], 'abc')
      .subscribe(done);
    const { request } = http.expectOne(({ url }) =>
      url.endsWith('rule_draft/apply')
    );
    expect(request.body).toMatchObject({ seen: 'abc', data: [{ ai: true }] });
  });
});
