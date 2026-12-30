import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import {
  DfDuplicateKeyDialogComponent,
  DuplicateKeyData,
} from './df-duplicate-key-dialog.component';

describe('DfDuplicateKeyDialogComponent', () => {
  const close = jest.fn();
  const open = (ownRole: DuplicateKeyData['ownRole']) => {
    close.mockClear();
    TestBed.configureTestingModule({
      imports: [
        DfDuplicateKeyDialogComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            name: 'App',
            names: ['App'],
            active: true,
            role: 'Writer',
            ownRole,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfDuplicateKeyDialogComponent);
    fixture.detectChanges();
    const find = (id: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    return { fixture, find, page: fixture.componentInstance };
  };
  const own = { privateLookups: [], realValues: false };

  it('says what weighs, until the copy may do less', () => {
    const { fixture, find, page } = open({
      ...own,
      weight: 'delete',
      exposes: true,
    });
    expect(find('duplicate-weight')?.textContent).toContain('weight.both');
    // The same role cannot do less for one of its keys.
    expect(find('duplicate-read-only')).toBeNull();
    page.ownRole.set(true);
    fixture.detectChanges();
    find('duplicate-read-only')?.querySelector('input')?.click();
    fixture.detectChanges();
    expect(find('duplicate-weight')?.textContent).toContain('weight.real');
    find('duplicate-mask')?.querySelector('input')?.click();
    fixture.detectChanges();
    expect(find('duplicate-weight')).toBeNull();
    page.name.setValue('Copy');
    page.done();
    expect(close).toHaveBeenCalledWith({
      name: 'Copy',
      ownRole: true,
      readOnly: true,
      masked: true,
    });
    page.ownRole.set(false);
    page.done();
    expect(close).toHaveBeenLastCalledWith({ name: 'Copy', ownRole: false });
  });

  it('offers nothing to take away from a role that only reads', () => {
    const { fixture, find, page } = open({ ...own, weight: null });
    page.ownRole.set(true);
    fixture.detectChanges();
    expect(find('duplicate-weight')).toBeNull();
    expect(find('duplicate-read-only')).toBeNull();
    expect(find('duplicate-mask')).toBeNull();
  });
});
