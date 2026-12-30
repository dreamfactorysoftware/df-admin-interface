import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { DfDraftGridComponent } from './df-draft-grid.component';
import { DraftCaller, emptyAccess, withVerbs } from './draft-model';
import { MOST_TABLES } from './draft-rows';
import { DraftStore } from './draft.store';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const draft = require('../../assets/i18n/draft/en.json');

const API = { id: 1, name: 'shop', label: 'Shop', kind: 'tables', on: true };
const NAMES = Array.from(
  { length: 300 },
  (_, i) => `${i % 25 ? 'Orders' : 'Visit'}_${i}`
);

describe('DfDraftGridComponent with many tables', () => {
  const caller = signal({} as DraftCaller);
  let setTables: jest.Mock;
  let noTools = false;
  let procedures: string[] = [];
  const setCall = jest.fn();
  const setVerbs = jest.fn();

  function create(whole = false) {
    caller.set({
      ref: 1,
      name: 'Dashboard',
      existing: null,
      like: null,
      limit: null,
      also: [],
      access: {
        shop: whole
          ? { every: null, whole: ['read'], tables: {}, rest: [] }
          : emptyAccess(),
      },
      before: {},
      columns: {},
      touched: ['shop'],
    } as unknown as DraftCaller);
    const allow = (tables: string[], read: boolean) =>
      caller.update(one => ({
        ...one,
        access: {
          shop: tables.reduce(
            (all, table) => withVerbs(all, table, read ? ['read'] : []),
            one.access['shop']
          ),
        },
      }));
    setTables = jest.fn((_ref, _api, tables, read) => allow(tables, read));
    const book = {
      apis: [whole ? { ...API, kind: 'whole' } : API],
      seats: [],
      tables: () => ({ state: 'ready', names: NAMES }),
      rule: () => null,
      canRead: () => null,
      closed: () => false,
      facts: { values: null },
    };
    TestBed.configureTestingModule({
      imports: [
        DfDraftGridComponent,
        TranslocoTestingModule.forRoot({
          langs: { en: { draft } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DfMayOpenService, useValue: { mayOpen: () => true } },
        {
          provide: DraftStore,
          useValue: {
            callers: computed(() => [caller()]),
            caller: () => caller(),
            rules: { book: signal(book), sheet: signal(null) },
            tables: () => NAMES,
            changed: () => [],
            hasNoTools: () => noTools,
            procedures: () => procedures,
            setCall,
            setVerbs,
            openRowsOf: () => null,
            knowing: () => ({ tables: () => NAMES, columns: () => null }),
            check: () => null,
            limits: () => false,
            coverage: () => 'none',
            setTables,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfDraftGridComponent);
    fixture.detectChanges();
    const q = (id: string) =>
      fixture.nativeElement.querySelector(`[data-testid="${id}"]`);
    const type = (text: string) => {
      q('draft-find').value = text;
      q('draft-find').dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    q('draft-choose')?.click();
    fixture.detectChanges();
    return { fixture, q, type };
  }
  const said = (part: Element) => part.textContent?.trim();

  it('gives the tables found, and nothing beside them', () => {
    const { fixture, q, type } = create();
    expect(said(q('draft-every-shop'))).toBe('Let it read all 300 tables');
    type('visit');
    expect(q('draft-every-shop')).toBeNull();
    expect(said(q('draft-found-shop'))).toBe('Let it read the 12 tables found');
    q('draft-found-shop').click();
    fixture.detectChanges();
    const [, , tables, read] = setTables.mock.calls[0];
    expect(read).toBe(true);
    expect(tables).toEqual(NAMES.filter(name => name.startsWith('Visit')));
    expect(said(q('draft-found-shop'))).toBe('all 12 tables found');
    expect(q('draft-found-shop').getAttribute('aria-pressed')).toBe('true');
    q('draft-found-shop').click();
    expect(setTables.mock.lastCall?.[3]).toBe(false);
  });

  it('counts one table as one, and says when there is none', () => {
    const { fixture, q, type } = create();
    type('visit_25');
    expect(said(q('draft-found-shop'))).toBe('Let it read the 2 tables found');
    type('visit_250');
    expect(said(q('draft-found-shop'))).toBe('Let it read the table found');
    type('nowhere');
    expect(q('draft-found-shop')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain(
      'No table has this in its name'
    );
  });

  it('lists a part of them, and finds all', () => {
    const { fixture, q, type } = create();
    const rows = () =>
      fixture.nativeElement.querySelectorAll('[data-testid^="draft-give-"]')
        .length;
    expect(rows()).toBe(MOST_TABLES);
    expect(fixture.nativeElement.textContent).toContain('200 other tables');
    type('orders_299');
    expect(rows()).toBe(1);
    type('orders');
    expect(fixture.nativeElement.textContent).toContain('188 more found');
    expect(said(q('draft-found-shop'))).toBe(
      'Let it read the 288 tables found'
    );
  });

  it('has no line for procedures where there are none', () => {
    procedures = [];
    const { q } = create();
    expect(q('draft-procedures')).toBeNull();
  });

  it('lists the procedures on a press and lets one be called', () => {
    procedures = ['add_rate', 'close_month'];
    const { fixture, q } = create();
    expect(q('draft-call-close_month')).toBeNull();
    q('draft-procedures').click();
    fixture.detectChanges();
    const button = q('draft-call-close_month');
    expect(button.closest('tr').textContent).toContain('may change data');
    button.click();
    expect(setCall).toHaveBeenCalledWith(1, 'shop', 'close_month', true);
    expect(setCall).toHaveBeenCalledTimes(1);
  });

  it('says that an agent has no tools for an API, and takes it out', () => {
    noTools = true;
    const { q } = create(true);
    noTools = false;
    expect(q('draft-no-tools').textContent).toContain('Shop is neither.');
    expect(q('draft-custom-tool')).toBeNull();
    q('draft-no-tools-out').click();
    expect(setVerbs).toHaveBeenCalledWith(1, 'shop', null, []);
  });
});
