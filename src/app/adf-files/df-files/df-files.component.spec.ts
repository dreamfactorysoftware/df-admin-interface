import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfFilesComponent } from './df-files.component';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from '../../../transloco-loader';
import { ActivatedRoute } from '@angular/router';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { of, throwError } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
} from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';

describe('DfFilesComponent', () => {
  let component: DfFilesComponent;
  let fixture: ComponentFixture<DfFilesComponent>;
  let mockDialog: MatDialog;

  beforeEach(() => {
    mockDialog = {
      open: jest.fn().mockReturnValue({
        afterClosed: () => of({ refreshData: true }),
      }),
    } as any;

    TestBed.configureTestingModule({
      imports: [
        DfFilesComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatDialogModule,
        MatSnackBarModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
            paramMap: of({
              get: (key: string) => {
                if (key === 'entity') {
                  return 'testFolder';
                }
                return null;
              },
            }),
            snapshot: {
              url: 'test-url',
            },
          },
        },
        { provide: MatDialog, useValue: mockDialog },
        { provide: MAT_DIALOG_DATA, useValue: { route: 'test-url' } },
      ],
    });
    fixture = TestBed.createComponent(DfFilesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should upload a file', () => {
    const crudServiceSpy = jest.spyOn(
      DfBaseCrudService.prototype,
      'uploadFile'
    );

    const file = new File(['content'], 'filename.txt', { type: 'text/plain' });
    const files = { target: { files: [file] } } as unknown as Event;

    component.uploadFile(files);

    expect(crudServiceSpy).toHaveBeenCalled();
  });

  it('sends one request per file', () => {
    const upload = jest
      .spyOn(DfBaseCrudService.prototype, 'uploadFile')
      .mockReturnValue(of({}));
    const files = [new File(['a'], 'a.txt'), new File(['b'], 'b.txt')];

    component.uploadFile({ target: { files } } as unknown as Event);

    expect(upload.mock.calls.map(call => call[1])).toEqual([
      [files[0]],
      [files[1]],
    ]);
  });

  it('names a file that did not arrive and still sends the others', () => {
    jest
      .spyOn(DfBaseCrudService.prototype, 'uploadFile')
      .mockReturnValueOnce(throwError(() => new Error('signature')))
      .mockReturnValueOnce(of({}));
    const openError = jest.spyOn(
      TestBed.inject(DfSnackbarService),
      'openError'
    );
    const t = jest
      .spyOn(TestBed.inject(TranslocoService), 'translate')
      .mockImplementation(((key: string, params?: object) =>
        params ? `${key} ${JSON.stringify(params)}` : key) as never);
    const files = [new File(['{}'], 'a.json'), new File(['b'], 'b.txt')];

    component.uploadFile({ target: { files } } as unknown as Event);

    expect(openError.mock.calls[0][0].message).toBe(
      'files.alerts.uploadPartial {"done":1,"total":2}. ' +
        'files.alerts.uploadFailed {"names":"a.json","reason":"files.alerts.refused"}'
    );
    t.mockRestore();
  });

  it('goes to Upload when the last file is deleted', () => {
    jest.useFakeTimers();
    const page: HTMLElement = fixture.nativeElement;
    document.body.appendChild(page);
    const get = jest.spyOn(DfBaseCrudService.prototype, 'get');
    const load = (names: string[]) => {
      get.mockReturnValue(
        of({
          resource: names.map(name => ({ name, path: name, type: 'file' })),
        })
      );
      component.filesTable.refreshTable();
      fixture.detectChanges();
    };
    load(['a.txt']);
    page.querySelector<HTMLElement>('.df-row-actions button')?.focus();
    load([]);
    jest.advanceTimersByTime(1);
    expect(document.activeElement).toBe(
      page.querySelector('.top-action-bar button')
    );
    page.remove();
    jest.useRealTimers();
  });
});
