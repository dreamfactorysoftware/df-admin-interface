import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { aCaller } from '../shared/calls/calls-testing';
import { DfCallsService } from '../shared/calls/df-calls.service';
import { APP_SERVICE_TOKEN } from '../shared/constants/tokens';
import { DfStopService } from './stop.service';

describe('DfStopService', () => {
  const addresses = jest.fn();
  const summary = jest.fn();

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
        { provide: DfCallsService, useValue: { addresses, summary } },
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
});
