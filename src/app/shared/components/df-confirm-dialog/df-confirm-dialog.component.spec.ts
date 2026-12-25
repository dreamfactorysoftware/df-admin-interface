import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from './df-confirm-dialog.component';

const TEXTS = {
  confirm: 'Confirm',
  confirmDelete: 'Delete this?',
  confirmDeleteItem: 'Delete {{name}}?',
  delete: 'Delete',
  stopTitle: 'Stop {{name}}?',
  stopMessage: 'Running calls are ended.',
  stop: 'Stop agent',
};

describe('DfConfirmDialogComponent', () => {
  const close = jest.fn();

  function open(data: Partial<ConfirmDialogOptions>) {
    TestBed.configureTestingModule({
      imports: [
        DfConfirmDialogComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: TEXTS },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(DfConfirmDialogComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const text = (selector: string) =>
      el.querySelector(selector)?.textContent?.trim();
    return {
      title: text('[mat-dialog-title]'),
      body: text('[mat-dialog-content]'),
      confirm: el.querySelector<HTMLButtonElement>(
        '[data-testid="confirm-dialog-confirm"]'
      )!,
    };
  }

  beforeEach(() => close.mockClear());

  it('names the item and the action when a list deletes a row', () => {
    const dialog = open({
      title: 'confirm',
      message: 'confirmDelete',
      item: 'Claims analyst',
    });
    expect(dialog.title).toBe('Delete Claims analyst?');
    expect(dialog.body).toBeUndefined();
    expect(dialog.confirm.textContent?.trim()).toBe('Delete');
    expect(dialog.confirm.classList).toContain('mat-warn');
  });

  it('still asks when the caller gives no name', () => {
    const dialog = open({ title: 'confirm', message: 'confirmDelete' });
    expect(dialog.title).toBe('Delete this?');
  });

  it('uses the texts and the button label of the caller', () => {
    const dialog = open({
      title: 'stopTitle',
      message: 'stopMessage',
      confirm: 'stop',
      item: 'Data agent',
    });
    expect(dialog.title).toBe('Stop Data agent?');
    expect(dialog.body).toBe('Running calls are ended.');
    expect(dialog.confirm.textContent?.trim()).toBe('Stop agent');
    expect(dialog.confirm.classList).toContain('mat-primary');
  });

  it('starts on Cancel when the action deletes, else on the action', () => {
    expect(
      open({ title: 'confirm', message: 'confirmDelete' }).confirm.hasAttribute(
        'cdkFocusInitial'
      )
    ).toBe(false);
    TestBed.resetTestingModule();
    expect(
      open({ title: 'stopTitle', message: 'stopMessage' }).confirm.hasAttribute(
        'cdkFocusInitial'
      )
    ).toBe(true);
  });

  it('closes with true when confirmed', () => {
    open({ title: 'confirm', message: 'confirmDelete' }).confirm.click();
    expect(close).toHaveBeenCalledWith(true);
  });
});
