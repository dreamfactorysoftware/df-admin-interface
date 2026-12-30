import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfDeleteKeyDialogComponent } from './df-delete-key-dialog.component';
import { DfStopKeyDialogComponent } from './df-stop-key-dialog.component';

describe('the key this console calls with', () => {
  const close = jest.fn();

  function open(dialog: Type<unknown>, data: object) {
    close.mockClear();
    TestBed.configureTestingModule({
      imports: [
        dialog,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { name: 'admin', ...data } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(dialog);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const find = <T extends HTMLElement>(id: string) =>
      root.querySelector<T>(`[data-testid="${id}"]`);
    const type = (text: string) => {
      const input = find<HTMLInputElement>('type-name')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const press = (id: string) => {
      find(id)!.click();
      fixture.detectChanges();
    };
    return { root, find, type, press };
  }

  it('is stopped only once its name was typed', () => {
    const page = open(DfStopKeyDialogComponent, { ownKey: true });
    const yes = 'stop-key-confirm';
    expect(page.find(yes)!.getAttribute('aria-disabled')).toBe('true');
    page.press(yes);
    expect(close).not.toHaveBeenCalled();
    expect(page.root.querySelector('mat-error')).toBeTruthy();

    page.type('Admin');
    page.press(yes);
    expect(close).not.toHaveBeenCalled();

    page.type('admin');
    expect(page.find(yes)!.hasAttribute('aria-disabled')).toBe(false);
    page.press(yes);
    expect(close).toHaveBeenCalledWith({ note: '' });
  });

  it('is not stopped by Enter in the note either', () => {
    const page = open(DfStopKeyDialogComponent, {
      ownKey: true,
      canNote: true,
    });
    page
      .find('stop-key-note')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(close).not.toHaveBeenCalled();
  });

  it('is deleted only once its name was typed', () => {
    const page = open(DfDeleteKeyDialogComponent, {
      ownKey: true,
      canStop: false,
      role: of(null),
    });
    page.press('confirm-dialog-confirm');
    expect(close).not.toHaveBeenCalled();
    page.type('admin');
    page.press('confirm-dialog-confirm');
    expect(close).toHaveBeenCalledWith({ role: null });
  });

  it('any other key takes one press', () => {
    const page = open(DfStopKeyDialogComponent, { ownKey: false });
    expect(page.find('type-name')).toBeNull();
    page.press('stop-key-confirm');
    expect(close).toHaveBeenCalledWith({ note: '' });
  });
});
