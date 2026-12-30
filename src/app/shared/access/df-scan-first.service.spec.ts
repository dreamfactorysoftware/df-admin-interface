import { DfRulesService } from '../rules/df-rules.service';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject, defer, firstValueFrom, of, throwError } from 'rxjs';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { DfPersonalColumnsService } from './df-personal-columns.service';
import { DfScanFirstDialogComponent } from './df-scan-first-dialog.component';
import { DfScanFirstService, needsScan } from './df-scan-first.service';

const refusal = (
  message = 'Scan your databases before masking anybody.',
  status = 409
) =>
  new HttpErrorResponse({
    status,
    error: { error: { code: status, message } },
  });

describe('a server that wants a scan first', () => {
  it('is told from other refusals', () => {
    expect(needsScan(refusal())).toBe(true);
    expect(
      needsScan(refusal('Scan your databases before turning masking on.'))
    ).toBe(true);
    expect(needsScan(refusal('Somebody changed it meanwhile.'))).toBe(false);
    expect(needsScan(refusal(undefined, 500))).toBe(false);
  });

  const run = (answer: boolean | undefined, error = refusal()) => {
    const open = jest.fn(() => ({ afterClosed: () => of(answer) }));
    TestBed.configureTestingModule({
      providers: [{ provide: MatDialog, useValue: { open } }],
    });
    let n = 0;
    const saved$ = defer(() => (n++ ? of('saved') : throwError(() => error)));
    const offered = TestBed.inject(DfScanFirstService).offer<string>(['shop']);
    return { open, result: firstValueFrom(saved$.pipe(offered)) };
  };

  it('saves once more after the scan', async () => {
    const { open, result } = run(true);
    expect(await result).toBe('saved');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('fails as before without one', async () => {
    const error = refusal();
    await expect(run(undefined, error).result).rejects.toBe(error);
  });

  it('asks nothing about other errors', async () => {
    const error = refusal('Somebody changed it meanwhile.');
    const { open, result } = run(true, error);
    await expect(result).rejects.toBe(error);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('DfScanFirstDialogComponent', () => {
  const ask = jest.fn();
  const scan = jest.fn();
  const close = jest.fn();

  function dialog() {
    jest.resetAllMocks();
    TestBed.configureTestingModule({
      imports: [
        DfScanFirstDialogComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: ['shop', 'archive'] },
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: DfRulesService,
          useValue: { book: () => ({ api: () => ({ label: 'The shop' }) }) },
        },
        { provide: DfPaidReadsService, useValue: { ask } },
        { provide: DfPersonalColumnsService, useValue: { scan } },
      ],
    });
    const fixture = TestBed.createComponent(DfScanFirstDialogComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('closes when all of them were scanned', () => {
    const page = dialog();
    const [first, second] = [new Subject<void>(), new Subject<void>()];
    ask.mockReturnValue(of(true));
    scan.mockReturnValueOnce(first).mockReturnValueOnce(second);
    page.scan();
    page.scan();
    expect(ask).toHaveBeenCalledTimes(1);
    first.next();
    first.complete();
    expect(close).not.toHaveBeenCalled();
    second.next();
    second.complete();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('reads nothing that costs money without a yes', () => {
    const page = dialog();
    ask.mockReturnValue(of(false));
    page.scan();
    expect(ask).toHaveBeenCalledWith(['shop', 'archive']);
    expect(scan).not.toHaveBeenCalled();
    expect(page.state()).toBeNull();
    expect(close).not.toHaveBeenCalled();
  });

  it('can be tried again when a scan did not end well', () => {
    const page = dialog();
    ask.mockReturnValue(of(true));
    scan.mockReturnValue(throwError(() => new Error('no')));
    page.scan();
    expect(page.state()).toBe('failed');
    scan.mockReturnValue(of(undefined));
    page.scan();
    expect(close).toHaveBeenCalledWith(true);
  });
});
