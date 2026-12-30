/**
 * Data Explorer and Data Masking (df-masking): a small "Masked" marker and
 * an icon on each masked column header when the response carries
 * X-DreamFactory-Masked-Fields, one line naming the masked columns a filter
 * could not use (they match no rows, decision 20) or a sort left out
 * (X-DreamFactory-Masking-Rewrites), and nothing at all when the headers
 * are absent (OSS, Preview, unmasked use).
 */
import { forgetShown } from './shown-values';
import { NOTHING_MASKS } from 'src/app/shared/access/real-values';
import {
  realValues,
  valuesCaller,
} from 'src/app/shared/access/real-values.fixture';
import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import {
  HttpClientTestingModule,
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { SimpleChange } from '@angular/core';
import { Translation, TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError } from 'rxjs';
import { DfDataGridComponent } from './df-data-grid.component';
import {
  DataExplorerService,
  TableDataResponse,
} from './services/data-explorer.service';
import { TableReadersService } from './services/table-readers.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access-dialog';
import { ReaderSources } from './table-readers';
import { readMaskingNotice } from './masking-notice';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const DE: Translation = require('../../assets/i18n/dataExplorer/en.json');

const ROWS = [
  { id: 1, email: 'EMAIL_7f3a', last_name: 'NAME_19c2' },
  { id: 2, email: 'EMAIL_0b9d', last_name: 'NAME_44e1' },
];

const NOBODY: ReaderSources = {
  keys: [],
  roles: [],
  people: [],
  admins: [],
  agents: [],
  servers: [],
  values: NOTHING_MASKS,
};

describe('DfDataGridComponent and Data Masking headers', () => {
  let fixture: ComponentFixture<DfDataGridComponent>;
  let api: Record<string, jest.Mock>;
  let readers: Record<string, jest.Mock>;
  let response: TableDataResponse;

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) =>
    el().querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const text = (e: Element | null) =>
    e?.textContent?.replace(/\s+/g, ' ').trim();

  function create() {
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfDataGridComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: { en: {}, 'dataExplorer/en': DE },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
          preloadLangs: true,
        }),
      ],
      providers: [
        provideRouter([]),
        { provide: DataExplorerService, useValue: api },
        { provide: TableReadersService, useValue: readers },
        { provide: DfGiveAccessDialog, useValue: { open: jest.fn() } },
      ],
    });
    fixture = TestBed.createComponent(DfDataGridComponent);
    const c = fixture.componentInstance;
    c.serviceName = 'crm_mysql';
    c.tableName = 'customers';
    c.ngOnChanges({ tableName: new SimpleChange(null, 'customers', true) });
    fixture.detectChanges();
  }

  beforeEach(() => {
    response = { resource: ROWS, meta: { count: 300 }, masking: null };
    api = {
      getTableData: jest.fn(() => of(response)),
      getTableSchema: jest.fn(() =>
        of({ name: 'customers', field: [], related: [] })
      ),
      hasApiBuilder: jest.fn(() => of(true)),
    };
    readers = {
      sourcesWithUse: jest.fn(() => of(NOBODY)),
      personal: jest.fn(() => of(new Map([['customers', []]]))),
    };
    forgetShown();
  });

  it('names what keys get as stored until somebody decides', () => {
    const wait = { service: 'crm_mysql', table: 'customers', column: 'id' };
    const key = valuesCaller('key', 1, {});
    readers['sourcesWithUse'].mockReturnValue(
      of({
        ...NOBODY,
        values: realValues([
          { ...key, waiting: [wait, { ...wait, table: 'orders' }] },
        ]),
      })
    );
    create();
    expect(fixture.componentInstance.undecided).toBe('id');
  });

  it('shows the columns of an empty table and says so when a filter matches nothing', () => {
    response = { resource: [], meta: { count: 0 }, masking: null };
    api['getTableSchema'].mockReturnValue(
      of({ name: 'customers', field: [{ name: 'first_name' }], related: [] })
    );
    create();
    expect(text(el().querySelector('th.header-cell'))).toBe('first_name');
    expect(text(el().querySelector('.grid-empty'))).toContain(DE['noData']);

    const c = fixture.componentInstance;
    c.columnFilters = { first_name: { op: 'is_null', value: '' } };
    (
      c as unknown as { updateActiveFilterCount(): void }
    ).updateActiveFilterCount();
    c.loadData();
    fixture.detectChanges();
    expect(text(el().querySelector('.grid-empty'))).toBe(DE['noRowsMatch']);
    expect(c.buildApiUrl()).toContain('filter=%28first_name+IS+NULL%29');
  });

  it('names the table and the cause when it cannot be read', () => {
    api['getTableData'].mockReturnValue(
      throwError(() => new Error('relation does not exist'))
    );
    create();
    const error = el().querySelector('.grid-error');
    expect(text(error?.querySelector('h3') ?? null)).toBe(
      'Cannot read customers'
    );
    expect(error?.textContent).toContain('relation does not exist');
    expect(el().querySelector('.data-table')).toBeNull();
  });

  it('looks exactly as before when the response has no masking headers', () => {
    create();
    expect(el().querySelector('.data-table')).toBeTruthy();
    expect(q('de-masked')).toBeNull();
    expect(q('de-masking-dropped')).toBeNull();
    expect(
      el().querySelector('.masked-chip, .masking-note, .masked-col')
    ).toBeNull();
  });

  it('shows a small Masked marker (no tooltip) when values are masked', () => {
    response.masking = readMaskingNotice(
      new HttpHeaders({ 'X-DreamFactory-Masked-Fields': 'email' })
    );
    create();
    expect(text(q('de-masked'))).toBe('Covered');
    expect(q('de-masked')!.getAttribute('href')).toBe(
      '/api-security/data-masking?tab=access'
    );
    expect(q('de-masked')!.hasAttribute('ng-reflect-message')).toBe(false);
    expect(q('de-masking-dropped')).toBeNull();
  });

  it('marks each masked top-level column header, case-insensitively', () => {
    response.masking = readMaskingNotice(
      new HttpHeaders({
        'X-DreamFactory-Masked-Fields':
          'EMAIL, Last_Name, orders.card_number, +2 more',
      })
    );
    create();
    const marked = Array.from(el().querySelectorAll('th.header-cell')).filter(
      th => th.querySelector('[data-testid="de-masked-col"]')
    );
    expect(marked.map(th => text(th))).toEqual([
      'email Covered',
      'last_name Covered',
    ]);
    const c = fixture.componentInstance;
    expect(c.isMaskedColumn('id')).toBe(false);
    // The app camelCases response keys: lastName is last_name.
    expect(c.isMaskedColumn('lastName')).toBe(true);
    expect(c.isMaskedColumn('orders')).toBe(false);
  });

  it('"*" marks the response but no column', () => {
    response.masking = readMaskingNotice(
      new HttpHeaders({ 'X-DreamFactory-Masked-Fields': '*' })
    );
    create();
    expect(q('de-masked')).toBeTruthy();
    expect(q('de-masked-col')).toBeNull();
  });

  it('says in one line that conditions on masked columns match no rows and that a sort on one was ignored', fakeAsync(() => {
    create();
    const c = fixture.componentInstance;
    // Decision 20: the admin filters EMAIL (masked). The server treats the
    // comparison as unknown, so it matches no rows; the sort on a masked
    // column is ignored.
    response = {
      resource: [],
      meta: { count: 0 },
      masking: readMaskingNotice(
        new HttpHeaders({
          'X-DreamFactory-Masked-Fields': 'email, last_name',
          'X-DreamFactory-Masking-Rewrites': 'filter:email, order:last%20name',
        })
      ),
    };
    c.columnFilters = { email: { op: 'contains', value: 'zzzz' } };
    (
      c as unknown as { updateActiveFilterCount(): void }
    ).updateActiveFilterCount();
    c.loadData();
    fixture.detectChanges();
    tick();
    const note = q('de-masking-dropped')!;
    expect(note.querySelectorAll('.masking-note-text').length).toBe(1);
    expect(text(note.querySelector('.masking-note-text'))).toBe(
      'Conditions on covered columns match no rows: email · Sort ignored on covered columns: last name'
    );
    expect(
      note.querySelector('.masking-note-text')!.getAttribute('title')
    ).toBe(
      'Conditions on covered columns match no rows: email · Sort ignored on covered columns: last name'
    );
    // The rows are filtered (to none): the footer says so, as without masking.
    expect(text(el().querySelector('.grid-footer .footer-info'))).toBe(
      '0 records (filtered)'
    );

    // email OR id = 1: the clear half still selects its row.
    response = {
      resource: [ROWS[0]],
      meta: { count: 1 },
      masking: readMaskingNotice(
        new HttpHeaders({
          'X-DreamFactory-Masked-Fields': 'email',
          'X-DreamFactory-Masking-Rewrites': 'filter:email',
        })
      ),
    };
    c.columnFilters = {
      email: { op: 'contains', value: 'zzzz' },
      id: { op: 'eq', value: '1' },
    };
    (
      c as unknown as { updateActiveFilterCount(): void }
    ).updateActiveFilterCount();
    c.loadData();
    fixture.detectChanges();
    expect(text(q('de-masking-dropped')!.querySelector('span'))).toBe(
      'Conditions on covered columns match no rows: email'
    );
    expect(text(el().querySelector('.grid-footer .footer-info'))).toBe(
      '1 record (filtered)'
    );
  }));

  it('a sort on a masked column alone: "Sort ignored on masked columns"', () => {
    response.masking = readMaskingNotice(
      new HttpHeaders({
        'X-DreamFactory-Masked-Fields': 'email',
        'X-DreamFactory-Masking-Rewrites': 'order:ssn',
      })
    );
    create();
    expect(text(q('de-masking-dropped')!.querySelector('span'))).toBe(
      'Sort ignored on covered columns: ssn'
    );
  });

  it('clears the notice when the next response has no headers', () => {
    response.masking = readMaskingNotice(
      new HttpHeaders({
        'X-DreamFactory-Masked-Fields': 'email',
        'X-DreamFactory-Masking-Rewrites': 'filter:*, +2 more',
      })
    );
    create();
    expect(text(q('de-masking-dropped')!.querySelector('span'))).toBe(
      'A filter data masking could not check matched no rows +2 more'
    );
    expect(q('de-masked-col')).toBeTruthy();
    response = { resource: ROWS, meta: { count: 300 }, masking: null };
    fixture.componentInstance.loadData();
    fixture.detectChanges();
    expect(q('de-masked')).toBeNull();
    expect(q('de-masked-col')).toBeNull();
    expect(q('de-masking-dropped')).toBeNull();
  });

  describe('with a related table', () => {
    const relation = 'orders_by_customer_id';
    beforeEach(() => {
      api['getTableSchema'].mockImplementation((_: string, table: string) =>
        of(
          table === 'customers'
            ? {
                name: table,
                field: [{ name: 'id' }],
                related: [
                  { name: relation, type: 'has_many', refTable: 'orders' },
                ],
              }
            : {
                name: table,
                field: [{ name: 'total' }, { name: 'ssn' }],
                related: [],
              }
        )
      );
    });
    const choose = () => {
      response = {
        resource: [
          {
            id: 1,
            last_name: 'Ruiz',
            [relation]: [{ total: 5 }, { total: 7 }],
          },
          { id: 2, last_name: 'Cole', [relation]: [] },
        ],
        meta: { count: 2 },
        masking: null,
      };
      q(`de-with-${relation}`)?.click();
      fixture.detectChanges();
    };
    const asked = () => api['getTableData'].mock.calls.at(-1)[2];
    const inAddress = () =>
      Object.fromEntries(
        new URL(fixture.componentInstance.buildApiUrl(), 'https://example.com')
          .searchParams
      );

    it('shows its columns, and asks for just what the address says', () => {
      create();
      expect(asked()['related']).toBeUndefined();
      choose();
      expect(asked()).toMatchObject({
        related: relation,
        // What looks personal is not chosen by itself.
        [`${relation}.fields`]: 'total',
      });
      expect(inAddress()).toEqual(asked());
      const heads = Array.from(el().querySelectorAll('.header-name')).map(text);
      expect(heads).toEqual(['id', 'last_name', `${relation}.total`]);
      expect(text(el().querySelector('tbody tr'))).toContain('5, 7');

      q(`de-with-${relation}`)?.click();
      fixture.detectChanges();
      expect(asked()['related']).toBeUndefined();
    });

    it('keeps the page and the shown columns in the address', () => {
      create();
      const c = fixture.componentInstance;
      expect(inAddress()['offset']).toBeUndefined();
      c.goToPage(2);
      expect(inAddress()['offset']).toBe('100');
      expect(asked()['offset']).toBe('100');
      c.toggleColumn('email');
      expect(inAddress()['fields']).toBe('id,last_name');
    });

    it('names a table that the key does not read', () => {
      const rows = [
        {
          service: 'crm_mysql',
          component: '_table/customers/*',
          verbMask: 1,
          requestorMask: 1,
        },
      ];
      readers['sourcesWithUse'].mockReturnValue(
        of({
          ...NOBODY,
          keys: [{ id: 3, name: 'Desk', active: true, apiKey: 'k', roleId: 8 }],
          roles: [{ id: 8, name: 'Desk', active: true, rows }],
        } as unknown as ReaderSources)
      );
      create();
      expect(q('de-unread')).toBeNull();
      choose();
      expect(text(q('de-unread'))).toContain('Desk does not read orders');
    });

    it('hands what is on the screen to the API builder', () => {
      create();
      const go = jest
        .spyOn(TestBed.inject(Router), 'navigate')
        .mockResolvedValue(true);
      choose();
      fixture.componentInstance.toggleSort('id');
      fixture.detectChanges();
      q('de-save-endpoint')?.click();
      expect(go.mock.calls[0][1]?.state?.['endpoint']).toEqual({
        service: 'crm_mysql',
        table: 'customers',
        fields: ['id', 'last_name'],
        path: '/customers',
        limit: 50,
        order: 'id ASC',
        related: [{ name: relation, fields: ['total'] }],
      });
    });

    it('offers no endpoint on a server without the builder', () => {
      api['hasApiBuilder'].mockReturnValue(of(false));
      create();
      expect(q('de-save-endpoint')).toBeNull();
    });
  });

  describe('personal data the server sends as it is', () => {
    beforeEach(() => {
      readers['personal'].mockReturnValue(
        of(new Map([['customers', [{ name: 'email', tier: 'identity' }]]]))
      );
    });

    it('is marked and hidden until asked for, and covered again once the page is left', () => {
      create();
      expect(text(q('de-personal-col'))).toBe('Personal');
      expect(el().textContent).not.toContain('EMAIL_7f3a');
      expect(el().innerHTML).not.toContain('EMAIL_7f3a');
      expect(el().textContent).toContain('NAME_19c2');

      q('de-show-values')?.click();
      fixture.detectChanges();
      expect(el().textContent).toContain('EMAIL_7f3a');

      fixture.destroy();
      TestBed.resetTestingModule();
      create();
      expect(el().textContent).toContain('EMAIL_7f3a');

      // What the data explorer does when it is left.
      forgetShown();
      fixture.destroy();
      TestBed.resetTestingModule();
      create();
      expect(el().textContent).not.toContain('EMAIL_7f3a');
    });

    it('does not find rows by a hidden value', () => {
      create();
      const c = fixture.componentInstance;
      const input = document.createElement('input');
      input.value = 'email_7f3a';
      c.onQuickSearch({ target: input } as unknown as Event);
      expect(c.rows).toHaveLength(0);
      c.toggleValues();
      expect(c.rows).toHaveLength(1);
    });

    it('leaves a column the server masks already as it comes', () => {
      response.masking = readMaskingNotice(
        new HttpHeaders({ 'X-DreamFactory-Masked-Fields': 'email' })
      );
      create();
      expect(q('de-personal')).toBeNull();
      expect(el().textContent).toContain('EMAIL_7f3a');
    });

    it('goes by the names of the columns when there is no scan', () => {
      readers['personal'].mockReturnValue(of(null));
      create();
      expect(el().textContent).not.toContain('EMAIL_7f3a');
    });
  });
});

describe('DataExplorerService.getTableData masking headers', () => {
  it('passes the body through and reads the headers into `masking`', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const svc = TestBed.inject(DataExplorerService);
    const http = TestBed.inject(HttpTestingController);
    const got: TableDataResponse[] = [];
    svc
      .getTableData('crm_mysql', 'customers', { limit: '25' })
      .subscribe(r => got.push(r));
    svc
      .getTableData('crm_mysql', 'customers', {
        limit: '25',
        filter: '(email like "%z%")',
      })
      .subscribe(r => got.push(r));
    const [plain, masked] = http.match(r =>
      r.url.endsWith('/crm_mysql/_table/customers')
    );
    plain.flush({ resource: ROWS, meta: { count: 300 } });
    masked.flush(
      { resource: ROWS, meta: { count: 300 } },
      {
        headers: {
          'X-DreamFactory-Masked-Fields': 'email, ssn',
          'X-DreamFactory-Masking-Rewrites': 'filter:email',
        },
      }
    );
    expect(got[0]).toEqual({
      resource: ROWS,
      meta: { count: 300 },
      masking: null,
    });
    expect(got[1].resource).toEqual(ROWS);
    expect(got[1].masking).toEqual({
      masked: true,
      fields: ['email', 'ssn'],
      dropped: [{ kind: 'filter', columns: ['email'], all: false }],
      more: 0,
    });
    http.verify();
  });
});
