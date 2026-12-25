import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { caseInterceptor } from '../interceptors/case.interceptor';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { Caller } from './access.types';
import { DfAllowTableService } from './df-allow-table.service';
import { DfCallersService } from './df-callers.service';

const JSON_TYPE = { headers: { 'Content-Type': 'application/json' } };
const key = (keyId: number, name: string) =>
  ({ keyId, name, roleId: 30 }) as Caller;

describe('DfAllowTableService', () => {
  const open = jest.fn();
  let http: HttpTestingController;
  let done: boolean[];

  function allow(answer: boolean | undefined) {
    open.mockClear().mockReturnValue({ afterClosed: () => of(answer) });
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({ langs: { en: {} } })],
      providers: [
        provideHttpClient(withInterceptors([caseInterceptor])),
        provideHttpClientTesting(),
        { provide: MatDialog, useValue: { open } },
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
});
