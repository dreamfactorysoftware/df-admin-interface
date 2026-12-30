import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { Subject } from 'rxjs';
import { DF_DIALOG } from '../../constants/dialog';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from './df-confirm-dialog.component';

const TEXTS = {
  confirm: 'Confirm',
  confirmDelete: 'Delete this?',
  confirmDeleteItem: 'Delete {{name}}?',
  delete: 'Delete',
  cancel: 'Cancel',
  keepIt: 'Keep it',
  stay: 'Stay',
  stopTitle: 'Stop {{name}}?',
  stopMessage: 'Running calls are ended.',
  stop: 'Stop agent',
};

describe('DfConfirmDialogComponent', () => {
  const close = jest.fn();
  const updateSize = jest.fn();
  const backdrop = new Subject<MouseEvent>();
  const keys = new Subject<KeyboardEvent>();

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
        {
          provide: MatDialogRef,
          useValue: {
            close,
            updateSize,
            backdropClick: () => backdrop,
            keydownEvents: () => keys,
          },
        },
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
      wayOut: text('[data-testid="confirm-dialog-cancel"]'),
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
    expect(dialog.confirm.classList).toContain('mat-primary');
    expect(dialog.wayOut).toBe('Keep it');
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

  it('names the way out as the caller does, else Cancel', () => {
    const texts = { title: 'stopTitle', message: 'stopMessage' };
    expect(open(texts).wayOut).toBe('Cancel');
    TestBed.resetTestingModule();
    expect(open({ ...texts, cancel: 'stay' }).wayOut).toBe('Stay');
  });

  it('has the width of a small dialog, whoever opens it', () => {
    open({ title: 'stopTitle', message: 'stopMessage' });
    expect(updateSize).toHaveBeenCalledWith(DF_DIALOG.small.width);
  });

  it('closes with true when confirmed', () => {
    open({ title: 'confirm', message: 'confirmDelete' }).confirm.click();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('takes the second half of a double click neither for a yes nor for a no', () => {
    const { confirm } = open({ title: 'stopTitle', message: 'stopMessage' });
    const second = { detail: 2 };
    confirm.dispatchEvent(new MouseEvent('click', second));
    backdrop.next(new MouseEvent('click', second));
    expect(close).not.toHaveBeenCalled();
    backdrop.next(new MouseEvent('click', { detail: 1 }));
    expect(close).toHaveBeenCalledWith();
  });

  it('closes with Escape', () => {
    open({ title: 'stopTitle', message: 'stopMessage' });
    keys.next(new KeyboardEvent('keydown', { key: 'a' }));
    expect(close).not.toHaveBeenCalled();
    keys.next(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledWith();
  });
});
