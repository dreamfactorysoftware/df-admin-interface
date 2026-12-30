import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of } from 'rxjs';
import { DfDraftCellComponent } from './df-draft-cell.component';
import { RowFilter, newCaller, withVerbs, emptyAccess } from './draft-model';
import { DraftStore } from './draft.store';
import { Share, WhoeverCallsService } from './whoever-calls';

/* eslint-disable @typescript-eslint/no-var-requires */
const draft = require('../../assets/i18n/draft/en.json');
const rules = require('../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

describe('the rows that a caller gets', () => {
  const setFilters = jest.fn();
  const takeInstead = jest.fn();
  let open: { text: string; instead?: RowFilter[] } | null = null;
  const lookups = jest.fn(() => of(['region']));
  const share = jest.fn(() => of<Share>({ state: 'rows', rows: 20, of: 40 }));

  function create(filter: RowFilter, offered = true) {
    const access = withVerbs(emptyAccess(), 'orders', ['read']);
    access.tables['orders'].filters = [filter];
    access.tables['orders'].filterOp = 'OR';
    TestBed.configureTestingModule({
      imports: [
        DfDraftCellComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: { draft, rules } as never },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: WhoeverCallsService, useValue: { lookups, share } },
        {
          provide: DraftStore,
          useValue: {
            callerFilters: () => offered,
            undecided: () => [],
            openColumns: jest.fn(),
            canChoose: () => false,
            columnsOf: () => null,
            columnNames: () => ['owner_mail', 'region'],
            openRowsOf: () => open,
            takeInstead,
            laterOf: () => 'covered',
            answered: signal(null),
            setFilters,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfDraftCellComponent);
    fixture.componentRef.setInput(
      'caller',
      newCaller(1, { name: 'Bot', access: { shop: access } })
    );
    fixture.componentRef.setInput('api', 'shop');
    fixture.componentRef.setInput('table', 'orders');
    fixture.componentRef.setInput('what', 'orders');
    fixture.detectChanges();
    const q = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    return { fixture, q };
  }
  const typed = { name: 'owner_mail', operator: '=', value: 'a@example.com' };
  const mail = { ...typed, value: '{user.email}' };

  beforeEach(() => {
    jest.clearAllMocks();
    open = null;
  });

  it('can go by whoever calls', () => {
    const { q } = create(typed);
    const from: HTMLSelectElement = q('draft-rows-from');
    expect(Array.from(from.options).map(({ value }) => value)).toEqual([
      '',
      '{user.email}',
      '{user.id}',
      '{region}',
    ]);
    expect(q('draft-rows-value').value).toBe('a@example.com');
    expect(q('draft-rows-person')).toBeNull();
    from.value = '{user.email}';
    from.dispatchEvent(new Event('change'));
    expect(setFilters).toHaveBeenCalledWith(1, 'shop', 'orders', [mail]);
  });

  it('is a typed value where the server cannot tell who calls', () => {
    const { q } = create(typed, false);
    expect(q('draft-rows-from')).toBeNull();
    expect(q('draft-rows-value').value).toBe('a@example.com');
    expect(lookups).not.toHaveBeenCalled();
  });

  it('offers a condition alone, beside one on the same column', () => {
    open = { text: 'owner_mail is b', instead: [mail] };
    const { q } = create(typed);
    expect(q('draft-rows-asked').textContent).toContain(
      'There is a condition on this column already. Both together, or only this one: owner_mail is b?'
    );
    expect(q('draft-rows-right').textContent).toContain('Both together');
    q('draft-rows-instead').click();
    expect(takeInstead).toHaveBeenCalledWith(1, 'shop', 'orders');
  });

  it('asks for the rows where the words were not understood', () => {
    open = { text: 'the big ones' };
    const { q } = create(typed);
    expect(q('draft-rows-asked').textContent).toContain(
      'Not understood: the big ones.'
    );
    expect(q('draft-rows-instead')).toBeNull();
  });

  it('counts the rows of one person', () => {
    const { fixture, q } = create(mail);
    expect(q('draft-rows-value')).toBeNull();
    expect(share).not.toHaveBeenCalled();
    q('draft-rows-person').value = 'one@example.com';
    q('draft-rows-count').click();
    fixture.detectChanges();
    expect(share).toHaveBeenCalledWith(
      'shop',
      'orders',
      [mail],
      'OR',
      'one@example.com'
    );
    expect(q('draft-rows-share').textContent.trim()).toBe('20 of 40 rows');
  });
});
