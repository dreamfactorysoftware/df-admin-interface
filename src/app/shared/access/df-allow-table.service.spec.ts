import { NO_HISTORY } from 'src/app/shared/calls/calls-testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, map, of, throwError } from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import { DfCallContextService } from '../calls/df-call-context.service';
import type { Leaving } from '../calls/leaving';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { Caller } from './access.types';
import { DfAllowTableService } from './df-allow-table.service';
import { DfCallersService } from './df-callers.service';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import type { AllowAnswer } from './df-allow-dialog.component';
import type { Values, ValuesChange } from './real-values';
import {
  provideRealValues,
  reads,
  realValues,
  valuesCaller,
} from './real-values.fixture';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };
const key = (keyId: number, name: string) =>
  ({ keyId, name, roleId: 30 }) as Caller;

describe('DfAllowTableService', () => {
  const open = jest.fn();
  let http: HttpTestingController;
  let done: boolean[];
  const nothing: Leaving = {
    clear: [],
    masked: [],
    unsure: [],
    source: 'scan',
  };
  const leaving = jest.fn(() => of(nothing));

  let scan: Array<Partial<MaskedColumn>> = [];
  const steps: string[] = [];
  const step = (name: string) => () => {
    steps.push(name);
    return of([]) as Observable<unknown>;
  };
  const values = {
    set: jest.fn(([change]: ValuesChange[]) =>
      step(change.values ?? 'columns')().pipe(
        map(() => ({ previous: { roles: [] } }))
      )
    ),
    takeBack: jest.fn(step('restore')),
    read: jest.fn(),
  };
  const batch = valuesCaller('key', 1, {
    name: 'Batch',
    reads: [reads('claims', 'claims', { ssn: 'real' })],
  });
  beforeEach(() => {
    steps.length = 0;
    scan = [];
    values.read.mockReturnValue(of(realValues([batch])));
    leaving.mockReturnValue(of(nothing));
  });

  function allow(answer: boolean | string | undefined) {
    const closed =
      typeof answer === 'string'
        ? ({ values: answer as Values, picks: new Map() } as AllowAnswer)
        : answer;
    open.mockClear().mockReturnValue({ afterClosed: () => of(closed) });
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [
        NO_HISTORY,
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        { provide: MatDialog, useValue: { open } },
        { provide: DfCallContextService, useValue: { leaving } },
        provideRealValues(null, values),
        {
          provide: DfDataMaskingApiService,
          useValue: { columns: () => of(scan) },
        },
        {
          provide: DfPersonalColumnsService,
          useValue: { scan: step('scan') },
        },
        { provide: DfSnackbarService, useValue: { openSnackBar: jest.fn() } },
        {
          provide: DfCallersService,
          useValue: { all: () => of([key(1, 'Batch'), key(2, 'Portal')]) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    done = [];
    TestBed.inject(DfAllowTableService)
      .allowRead(key(1, 'Batch'), 'claims', 'plan_rates')
      .subscribe(result => done.push(result));
  }

  function role(rows: object[]) {
    http
      .expectOne(r => r.url.endsWith('/system/service'))
      .flush({ resource: [{ id: 7 }] }, JSON_TYPE);
    http
      .expectOne(r => r.method === 'GET' && r.url.endsWith('/role/30'))
      .flush({ id: 30, role_service_access_by_role_id: rows }, JSON_TYPE);
    return http.expectOne(r => r.method === 'PATCH');
  }

  it('adds one row and leaves the others alone', () => {
    allow(true);
    const patch = role([
      { id: 5, service_id: 7, component: '_table/claims/*', verb_mask: 15 },
    ]);
    expect(patch.request.body.role_service_access_by_role_id).toEqual([
      expect.objectContaining({
        service_id: 7,
        component: '_table/plan_rates/*',
        verb_mask: 1,
      }),
    ]);
    patch.flush({ id: 30 }, JSON_TYPE);
    expect(done).toEqual([true]);
  });

  it('keeps what a row for the table already allows', () => {
    allow(true);
    const patch = role([
      { id: 6, service_id: 7, component: '_table/plan_rates/*', verb_mask: 2 },
    ]);
    expect(patch.request.body.role_service_access_by_role_id).toEqual([
      { id: 6, verb_mask: 3 },
    ]);
  });

  it('gives an agent the columns too', () => {
    allow(true);
    const patch = role([
      { id: 7, service_id: 7, component: '_spec', verb_mask: 1 },
    ]);
    expect(
      patch.request.body.role_service_access_by_role_id.map(
        (r: { component: string }) => r.component
      )
    ).toEqual(['_table/plan_rates/*', '_schema/plan_rates/*']);
  });

  it('names the other keys of the role, and does nothing without a yes', () => {
    allow(undefined);
    expect(open.mock.calls[0][1].data.message).toMatch(/shared/);
    http.expectNone(() => true);
    expect(done).toEqual([]);
  });

  it('takes back what it changed and leaves what was there', () => {
    allow(undefined);
    let undo: (() => { subscribe(): unknown }) | undefined;
    TestBed.inject(DfAllowTableService)
      .allow(30, 'claims', 'plan_rates', 'POST')
      .subscribe(back => (undo = back));
    const before = { id: 5, service_id: 7, component: '_table/claims/*' };
    const patch = role([{ ...before, verb_mask: 15 }]);
    const [added] = patch.request.body.role_service_access_by_role_id;
    expect(added).toMatchObject({
      component: '_table/plan_rates/*',
      verb_mask: 2,
    });
    patch.flush(
      {
        id: 30,
        role_service_access_by_role_id: [
          // Changed by somebody else in the meantime.
          { ...before, verb_mask: 31 },
          { ...added, id: 9 },
        ],
      },
      JSON_TYPE
    );
    undo?.().subscribe();
    const back = http.expectOne(r => r.method === 'PATCH');
    expect(back.request.body.role_service_access_by_role_id).toEqual([
      { id: 9, role_id: null },
    ]);
  });

  describe('a table with personal data', () => {
    const ssn: Leaving = { ...nothing, clear: ['ssn'] };

    it('asks how it goes out, and masks before the table is added', () => {
      leaving.mockReturnValue(of(ssn));
      allow('masked');
      expect(open.mock.calls[0][1].data.choice).toMatchObject({
        columns: ['ssn'],
        needsScan: false,
        alsoMasked: ['claims'],
        masked: false,
      });
      expect(steps).toEqual(['masked']);
      role([]).flush({ id: 30 }, JSON_TYPE);
      expect(done).toEqual([true]);
    });

    it('changes nothing about masking for real values', () => {
      leaving.mockReturnValue(of(ssn));
      allow('real');
      role([]).flush({ id: 30 }, JSON_TYPE);
      expect(steps).toEqual([]);
      expect(done).toEqual([true]);
    });

    it('names who changes with it, and starts from what they get', () => {
      leaving.mockReturnValue(of(ssn));
      const portal = valuesCaller('key', 2, { name: 'Portal' });
      const shared = { ...batch, sharedWith: ['Portal'] };
      values.read.mockReturnValue(of(realValues([shared, portal])));
      allow(undefined);
      expect(open.mock.calls[0][1].data.choice).toMatchObject({
        others: ['Portal'],
        start: 'real',
      });
    });

    it('offers nothing when nobody can tell', () => {
      leaving.mockReturnValue(of(ssn));
      values.read.mockReturnValue(of(null));
      allow(undefined);
      expect(open.mock.calls[0][1].data.choice).toBeUndefined();
    });

    it('sets the columns of this table and nothing else of the key', () => {
      leaving.mockReturnValue(of(ssn));
      const portal = { ...batch, sharedWith: ['Portal'] };
      values.read.mockReturnValue(of(realValues([portal], { byColumn: true })));
      const column = { service: 'claims', verdict: 'masked' as const };
      scan = [
        { ...column, table: 'plan_rates', column: 'ssn' },
        {
          ...column,
          table: 'plan_rates',
          column: 'claim_id',
          verdict: 'clear',
          key: { kind: 'foreign', ref: 'claims.claim_id' },
        },
      ];
      allow('masked');
      expect(open.mock.calls[0][1].data.choice).toMatchObject({
        alsoMasked: [],
        others: ['Portal'],
        start: 'masked',
        single: { general: 'real', own: [{ name: 'ssn' }], follow: [] },
      });
      expect(values.set).toHaveBeenLastCalledWith([
        {
          kind: 'key',
          id: '1',
          columns: [
            {
              service: 'claims',
              table: 'plan_rates',
              column: 'ssn',
              values: 'masked',
            },
          ],
        },
      ]);
      role([]).flush({ id: 30 }, JSON_TYPE);
      expect(done).toEqual([true]);
    });

    it('stops when the scan does not find what would be masked', () => {
      leaving
        .mockReturnValueOnce(of({ ...ssn, source: 'names' }))
        .mockReturnValueOnce(of(nothing));
      allow('masked');
      expect(steps).toEqual(['scan']);
      http.expectNone(() => true);
      expect(done).toEqual([false]);
    });

    it('goes back when the table is refused, not when nobody knows', () => {
      for (const [status, then] of [
        [403, ['masked', 'restore']],
        [500, ['masked']],
      ] as const) {
        TestBed.resetTestingModule();
        steps.length = 0;
        leaving.mockReturnValue(of(ssn));
        allow('masked');
        role([]).flush(null, { status, statusText: 'Error' });
        expect(steps).toEqual(then);
        expect(done).toEqual([false]);
      }
    });

    it('adds no table when the mask was not set', () => {
      leaving.mockReturnValue(of(ssn));
      values.set.mockReturnValueOnce(throwError(() => new Error('no')));
      allow('masked');
      http.expectNone(() => true);
      expect(done).toEqual([false]);
    });
  });
});
