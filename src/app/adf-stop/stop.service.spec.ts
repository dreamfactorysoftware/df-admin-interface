import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, of, throwError } from 'rxjs';
import { DfKeyAgentsService } from '../adf-apps/key-control/df-key-agents.service';
import { DfCallersService } from '../shared/access/df-callers.service';
import { aCaller, aChange } from '../shared/calls/calls-testing';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { APP_SERVICE_TOKEN } from '../shared/constants/tokens';
import { DfKeyLinksService } from '../shared/key-link/df-key-links.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { UserSession } from '../shared/types/user';
import { DfPeopleService } from '../shared/rules/people.service';
import { DfStopService, KeyNow } from './stop.service';

describe('DfStopService', () => {
  const addresses = jest.fn();
  const summary = jest.fn();
  const changes = jest.fn();
  const calls = jest.fn();
  const list = jest.fn();

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        {
          provide: DfCallsService,
          useValue: { addresses, summary, changes, calls },
        },
        {
          provide: DfCallersService,
          useValue: { all: () => of([aCaller()]) },
        },
        { provide: DfPeopleService, useValue: { all: () => of([]) } },
        { provide: DfKeyLinksService, useValue: { known: () => true, list } },
        {
          provide: DfKeyAgentsService,
          useValue: { stopped: () => of([]), running: () => of([]) },
        },
        { provide: APP_SERVICE_TOKEN, useValue: {} },
      ],
    })
  );

  it('counts the calls of a week; tests stand beside them, not in them', () => {
    const row = (address: string, calls: number, tests: number) => ({
      address,
      calls,
      tests,
      refused: 0,
    });
    addresses.mockReturnValue(
      of([row('10.0.0.1', 45, 6), row('10.0.0.2', 6, 0), row('10.0.0.3', 0, 2)])
    );
    // Three calls came without an address.
    summary.mockReturnValue(
      of({
        rows: [{ ok: 50, refused: 4, limited: 0, failed: 0 }],
        truncated: false,
      })
    );
    const found = jest.fn();
    TestBed.inject(DfStopService).from(aCaller()).subscribe(found);
    expect(found).toHaveBeenCalledWith({
      calls: 54,
      placed: 51,
      addresses: ['10.0.0.1', '10.0.0.2'],
      shared: false,
    });
  });

  it('tells what could not be read from what has not happened', () => {
    const replaced = aChange({
      type: 'key',
      at: new Date(),
      changes: [{ field: 'api_key', old: null, new: '***' }],
    });
    changes.mockReturnValue(of({ rows: [replaced], before: null }));
    const look = (answer: Observable<unknown>, links = answer) => {
      calls.mockReturnValue(answer);
      list.mockReturnValue(links);
      let now: KeyNow | null | undefined;
      TestBed.inject(DfStopService)
        .look(4)
        .subscribe(known => (now = known));
      return [now?.called, now?.unread];
    };
    const refused = throwError(() => new Error('403'));
    expect(look(of({ rows: [], before: null }), of([]))).toEqual([null, []]);
    expect(look(refused)).toEqual([null, ['calls', 'links']]);
  });

  it('takes no log for none only from whoever may see all of it', () => {
    list.mockReturnValue(of([]));
    const unread = (isRootAdmin: boolean, log: Observable<unknown>) => {
      TestBed.inject(DfUserDataService).userData = {
        isSysAdmin: true,
        isRootAdmin,
        roleId: 5,
      } as UserSession;
      changes.mockReturnValue(log);
      let now: KeyNow | null | undefined;
      TestBed.inject(DfStopService)
        .look(4)
        .subscribe(known => (now = known));
      return now?.unread;
    };
    expect(unread(true, of(null))).toEqual([]);
    expect(unread(false, of(null))).toEqual(['calls']);
    const failed = throwError(() => new Error('500'));
    expect(unread(true, failed)).toEqual(['calls']);
  });
});
