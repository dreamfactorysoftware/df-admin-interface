import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfPaidDialogComponent } from './df-paid-dialog.component';

describe('DfPaidDialogComponent', () => {
  it('reads only after the tick', () => {
    const close = jest.fn();
    TestBed.configureTestingModule({
      imports: [
        DfPaidDialogComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: ['Warehouse', 'Archive'] },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(DfPaidDialogComponent);
    const page: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    expect(fixture.componentInstance.api).toBe('Warehouse and Archive');
    const press = () =>
      page.querySelector<HTMLElement>('[data-testid="paid-yes"]')?.click();
    press();
    fixture.detectChanges();
    expect(close).not.toHaveBeenCalled();
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    page
      .querySelector<HTMLElement>('[data-testid="paid-known"] input')
      ?.click();
    press();
    expect(close).toHaveBeenCalledWith(true);
  });
});
