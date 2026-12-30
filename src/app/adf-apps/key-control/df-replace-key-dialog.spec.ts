import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import {
  DfReplaceKeyDialogComponent,
  ReplaceKeyData,
} from './df-replace-key-dialog.component';

const use = { lastAt: new Date(), from: '', calls: '3', unused: false };

describe('the question before a key is replaced', () => {
  const close = jest.fn();
  const open = (more: Partial<ReplaceKeyData> = {}) => {
    close.mockReset();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [
        DfReplaceKeyDialogComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            name: 'Dashboard',
            active: true,
            overlap: true,
            use,
            ...more,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfReplaceKeyDialogComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return {
      page: fixture.componentInstance,
      el,
      // As Enter does, in the question or on the button.
      enter: () => {
        el.querySelector('form')?.dispatchEvent(new Event('submit'));
        fixture.detectChanges();
      },
    };
  };

  it('chooses nothing for a key in use, and says so on Enter', () => {
    const { page, el, enter } = open();
    expect(page.why()).toBeNull();
    enter();
    expect(close).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="replace-key-ask"]')).not.toBeNull();
    page.why.set('planned');
    enter();
    expect(close).toHaveBeenCalledWith({ hours: 24 });
    page.why.set('leaked');
    enter();
    expect(close).toHaveBeenLastCalledWith({ hours: 0 });
  });

  it('has the answer where nobody is cut off, with the focus on the way out', () => {
    jest.useFakeTimers();
    for (const more of [
      { active: false },
      { use: { ...use, lastAt: null, unused: true } },
      { use: { ...use, lastAt: new Date(0), calls: '0' } },
    ]) {
      const { page, el } = open(more);
      document.body.append(el);
      expect(page.why()).toBe('leaked');
      jest.runAllTimers();
      expect(document.activeElement?.hasAttribute('mat-dialog-close')).toBe(
        true
      );
      el.remove();
    }
    jest.useRealTimers();
  });

  it('leaves the choice open for a key that was used today', () => {
    expect(open({ leaked: true }).page.why()).toBeNull();
    const before = { ...use, lastAt: new Date(Date.now() - 2 * 86_400_000) };
    expect(open({ leaked: true, use: before }).page.why()).toBe('leaked');
  });

  it('chooses nothing while its calls are not known', () => {
    expect(open({ use: undefined }).page.why()).toBeNull();
    expect(open({ use: { ...use, calls: '' } }).page.why()).toBeNull();
  });

  it('says that the new key of a stopped one works at once', () => {
    const off = { active: false, overlap: false };
    expect(open(off).page.effect()).toBe('apps.key.replaceStarts');
  });

  it('asks nothing where the server gives the old key no time', () => {
    const { page, el, enter } = open({ overlap: false });
    expect(el.querySelectorAll('mat-radio-button')).toHaveLength(0);
    page.why.set('planned');
    enter();
    expect(close).toHaveBeenCalledWith({ hours: 0 });
  });
});
