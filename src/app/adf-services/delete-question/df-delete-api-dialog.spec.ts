import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Observable, of, throwError } from 'rxjs';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfDeleteApiService } from './df-delete-api-dialog.component';
import { KeyLeft, KeyRef, KeysLeftService } from './keys-left.service';

describe('the question before an API goes', () => {
  const stopped: KeyRef[][] = [];
  /** Other keys than the usual two. */
  const keys: KeyLeft[] = [];
  const openSnackBar = jest.fn();
  let done: jest.Mock;

  beforeEach(() => {
    stopped.length = 0;
    keys.length = 0;
    openSnackBar.mockClear();
    done = jest.fn();
    TestBed.configureTestingModule({
      imports: [
        MatDialogModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: DfSnackbarService, useValue: { openSnackBar } },
        {
          provide: KeysLeftService,
          useValue: {
            servers: () => of([{ name: 'agent', label: 'Agent', empty: true }]),
            limits: () => of(['claims_limit']),
            pages: () => of(['https://app.example.com']),
            of: () =>
              of(
                keys.length
                  ? keys
                  : [
                      { id: 1, name: 'Portal', opens: ['Lending'], all: false },
                      { id: 2, name: 'Web', opens: [], all: false },
                    ]
              ),
            stop: (keys: KeyRef[]) => {
              stopped.push(keys);
              return of(keys.map(key => key.name));
            },
          },
        },
      ],
    });
  });

  const ask = (
    end: () => Observable<unknown>,
    more: { stop?: boolean } = {}
  ) => {
    TestBed.inject(DfDeleteApiService)
      .ask(
        { id: 3, name: 'claims', message: 'deleteNote.service', ...more },
        end
      )
      .subscribe({ next: done, error: () => undefined });
    TestBed.inject(
      MatDialog
    ).openDialogs[0].componentRef?.changeDetectorRef.detectChanges();
  };
  const at = (id: string) =>
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const settle = () => new Promise(resolve => setTimeout(resolve));
  const boxes = () =>
    Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
    );

  it('names the MCP server that loses the API', () => {
    ask(() => of(null));
    expect(at('servers-left')?.textContent).toContain('serverEmpty');
    expect(at('pages-left')?.textContent).toContain('keysLeft.pages');
  });

  it('ticks nothing by itself, and ends only what was ticked', async () => {
    ask(() => of(null));
    expect(boxes().map(box => box.checked)).toEqual([false, false]);
    boxes()[1].click();
    TestBed.inject(ApplicationRef).tick();
    at('confirm-dialog-confirm')?.click();
    await settle();
    // It opens nothing else, so it goes; the other one would be stopped.
    expect(stopped).toEqual([
      [{ id: 2, name: 'Web', gone: { role: undefined } }],
    ]);
    expect(done).toHaveBeenCalledTimes(1);
    // The one that could not be stopped is named.
    expect(openSnackBar).toHaveBeenCalledWith(expect.any(String), 'error');
  });

  it('keeps a role while one of its keys stays', async () => {
    const role = { id: 7, name: 'Reader', limits: [] };
    keys.push(
      { id: 1, name: 'A', opens: [], all: false, role },
      { id: 2, name: 'B', opens: [], all: false, role }
    );
    ask(() => of(null));
    boxes()[0].click();
    TestBed.inject(ApplicationRef).tick();
    at('confirm-dialog-confirm')?.click();
    await settle();
    expect(stopped).toEqual([[{ id: 1, name: 'A', gone: {} }]]);
    ask(() => of(null));
    boxes().forEach(box => box.click());
    TestBed.inject(ApplicationRef).tick();
    at('confirm-dialog-confirm')?.click();
    await settle();
    expect(stopped[1].map(key => key.gone?.role)).toEqual([role, role]);
  });

  it('deletes the key made for a server with it, unless that is unticked', async () => {
    keys.push({ id: 1, name: 'A', opens: ['Lending'], all: false, made: true });
    keys.push({ id: 2, name: 'B', opens: ['Lending'], all: false });
    ask(() => of(null));
    // Only the one made for it, as when the server is stopped.
    expect(boxes().map(box => box.checked)).toEqual([true, false]);
    at('confirm-dialog-confirm')?.click();
    await settle();
    expect(stopped[0]).toMatchObject([{ id: 1, name: 'A' }]);
  });

  it('names stopped keys, with nothing to stop', () => {
    keys.push(
      { id: 1, name: 'A', opens: [], all: false, off: 'key' },
      { id: 2, name: 'B', opens: ['Lending'], all: false, off: 'key' }
    );
    ask(() => of(null));
    expect(at('keys-left-1')).not.toBeNull();
    expect(at('keys-left-2')).toBeNull();
    expect(document.body.textContent).toContain('keysLeft.off.key');
  });

  it('deletes no key when the API only stops', async () => {
    ask(() => of(null), { stop: true });
    boxes()[1].click();
    TestBed.inject(ApplicationRef).tick();
    at('confirm-dialog-confirm')?.click();
    await settle();
    expect(stopped).toEqual([[{ id: 2, name: 'Web' }]]);
  });

  it('does nothing when the answer is no', async () => {
    const end = jest.fn(() => of(null));
    ask(end);
    boxes()[0].click();
    at('confirm-dialog-cancel')?.click();
    await settle();
    expect(end).not.toHaveBeenCalled();
    expect(stopped).toEqual([]);
  });

  it('stops no key when the API could not be deleted', async () => {
    ask(() => throwError(() => new Error('x')));
    boxes()[0].click();
    at('confirm-dialog-confirm')?.click();
    await settle();
    expect(stopped).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it('deletes the file of the sample data too, and says what the server did', async () => {
    const end = jest.fn((_options: object) => of<unknown>(null));
    const sample = (answer: unknown) => {
      end.mockReturnValue(of(answer));
      TestBed.inject(DfDeleteApiService)
        .ask({ id: 3, name: 'sample_claims', message: 'deleteNote.data' }, end)
        .subscribe();
      TestBed.inject(
        MatDialog
      ).openDialogs[0].componentRef?.changeDetectorRef.detectChanges();
      const text = document.body.textContent;
      at('confirm-dialog-confirm')?.click();
      return text;
    };
    TestBed.overrideProvider(DfSystemConfigDataService, {
      useValue: { environment: { platform: { sampleFile: true } } },
    });
    expect(sample({ id: 3, sampleFile: { deleted: true } })).toContain(
      'deleteNote.sample'
    );
    await settle();
    expect(end.mock.calls[0][0]).toEqual({
      additionalParams: [{ key: 'sample_file', value: true }],
    });
    expect(openSnackBar).toHaveBeenCalledWith(
      expect.stringContaining('sampleFile.deleted'),
      'success'
    );
    sample({ id: 3, sampleFile: { deleted: false, reason: 'in_use' } });
    await settle();
    expect(openSnackBar).toHaveBeenLastCalledWith(
      expect.stringContaining('sampleFile.in_use'),
      'warning'
    );
    // Nothing is said where the server says nothing.
    openSnackBar.mockClear();
    sample({ id: 3 });
    await settle();
    expect(openSnackBar).not.toHaveBeenCalled();
  });

  it('names the rate limits that go, and the role once all its keys go', () => {
    const role = { id: 7, name: 'both', limits: [] };
    keys.push(
      { id: 1, name: 'Portal', opens: [], all: false, role },
      { id: 2, name: 'Web', opens: [], all: false, role }
    );
    ask(() => of(null));
    const said = () => at('keys-left-role-1')?.textContent;
    expect(at('limits-left')?.textContent).toContain('keysLeft.limit');
    expect(said()).toContain('keysLeft.roleShared');
    boxes().forEach(box => box.click());
    TestBed.inject(
      MatDialog
    ).openDialogs[0].componentRef?.changeDetectorRef.detectChanges();
    TestBed.inject(ApplicationRef).tick();
    expect(said()).toContain('keysLeft.roleGoes');
  });
});
