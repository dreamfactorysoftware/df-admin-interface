import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfImportCsvComponent, tableNameFrom } from './df-import-csv.component';

describe('tableNameFrom', () => {
  it('makes a table name of a file name', () => {
    expect(tableNameFrom('Loan tapes (May).csv')).toBe('loan_tapes_may');
    expect(tableNameFrom('2026 rates.csv')).toBe('t_2026_rates');
  });
});

describe('DfImportCsvComponent', () => {
  const close = jest.fn();
  let http: HttpTestingController;
  let page: DfImportCsvComponent;

  beforeEach(() => {
    close.mockClear();
    TestBed.configureTestingModule({
      imports: [
        DfImportCsvComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: { service: 'db', label: 'DB' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    page = TestBed.createComponent(DfImportCsvComponent).componentInstance;
    page.pick([new File(['a\n1'], 'My loans.csv')] as unknown as FileList);
  });

  it('sends the file and closes with the table once the server has it', () => {
    page.start();
    const request = http.expectOne(
      '/api/v2/system/import?service=db&resource=my_loans'
    );
    expect(request.request.body.get('file').name).toBe('My loans.csv');
    expect(close).not.toHaveBeenCalled();
    request.flush({});
    expect(close).toHaveBeenCalledWith('my_loans');
  });

  it('stays open when the table exists', () => {
    page.start();
    http
      .expectOne(() => true)
      .flush(
        {
          error: {
            code: 400,
            message:
              'Importing CSV data into existing DB table [my_loans] is not supported.',
          },
        },
        { status: 400, statusText: 'Bad Request' }
      );
    expect(page.exists).toBe(true);
    expect(page.busy).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });
});
