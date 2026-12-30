import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, of } from 'rxjs';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { CallerColumnsService } from '../shared/rules/caller-columns.service';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { DfCellActionsComponent } from './df-cell-actions.component';

const book = bookOf(RULE_FIXTURES.small);

describe('the actions of an opened sentence', () => {
  let fixture: ComponentFixture<DfCellActionsComponent>;
  const ids = (root: ParentNode) =>
    Array.from(root.querySelectorAll('[data-testid^="cell-"]')).map(el =>
      el.getAttribute('data-testid')
    );

  const columns = {
    there: jest.fn(() => false),
    read: jest.fn(() => NEVER),
    leftAt: jest.fn((): object | null => null),
    keep: jest.fn(),
  };
  let may: { who: () => string; mayOpen: () => boolean };

  beforeEach(() => {
    may = { who: () => 'admin', mayOpen: () => true };
    TestBed.configureTestingModule({
      imports: [
        DfCellActionsComponent,
        HttpClientTestingModule,
        MatDialogModule,
        MatSnackBarModule,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: DfMayOpenService, useValue: may },
        { provide: CallerColumnsService, useValue: columns },
        { provide: DfRealValuesService, useValue: { live$: of(null) } },
      ],
    });
    fixture = TestBed.createComponent(DfCellActionsComponent);
  });
  const show = (table: string | null = null) => {
    const cell = { who: 'role:4', api: book.api('orders'), table };
    fixture.componentRef.setInput('book', book);
    fixture.componentRef.setInput('cell', cell);
    fixture.detectChanges();
    return fixture.componentInstance.acts.map(({ id }) => `cell-${id}`);
  };

  it('shows the three likely ones, and keeps the others in the menu', () => {
    const all = show();
    expect(all.length).toBeGreaterThan(3);
    expect(ids(fixture.nativeElement)).toEqual([
      ...all.slice(0, 3),
      'cell-more',
    ]);
    fixture.nativeElement.querySelector('[data-testid=cell-more]').click();
    fixture.detectChanges();
    const menu = document.querySelector('.mat-mdc-menu-panel') as HTMLElement;
    expect(ids(menu)).toEqual(all.slice(3));
  });

  it('has no menu for few', () => {
    may.mayOpen = () => false;
    const all = show();
    expect(all.length).toBeLessThanOrEqual(3);
    expect(ids(fixture.nativeElement)).toEqual(all);
  });

  it('opens the columns of a table where the server keeps them for one', () => {
    expect(show('customer')).not.toContain('cell-columns');
    columns.there.mockReturnValue(true);
    // An API as a whole opens on a table with something to decide.
    expect(show()).toContain('cell-columns');
    expect(show('customer')).toContain('cell-columns');
    fixture.componentInstance.listing.set(true);
    fixture.detectChanges();
    // Saving the list is the next press now.
    expect(
      fixture.nativeElement.querySelector('.acts [mat-flat-button]')
    ).toBeNull();
    expect(columns.read).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 4,
        service: 'orders',
        table: 'customer',
        // The agent has the same role.
        ai: true,
      })
    );
    columns.there.mockReturnValue(false);
  });

  it('opens on choices that were not saved', () => {
    columns.there.mockReturnValue(true);
    columns.leftAt.mockReturnValueOnce({ ways: new Map(), reason: '' });
    show('customer');
    expect(fixture.componentInstance.listing()).toBe(true);
    columns.there.mockReturnValue(false);
  });
});
