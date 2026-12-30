import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  convertToParamMap,
} from '@angular/router';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { DfDataExplorerComponent } from './df-data-explorer.component';
import { DataExplorerService } from './services/data-explorer.service';

const LAST_KEY = 'df-data-explorer-service';
const DATABASES = [
  { name: 'claims', label: 'Health claims', type: 'pgsql' },
  { name: 'lending', label: 'Commercial lending', type: 'mysql' },
];
const TABLES: Record<string, { name: string }[]> = {
  claims: [{ name: 'claims' }, { name: 'members' }],
  lending: [{ name: 'borrower' }],
};

describe('DfDataExplorerComponent', () => {
  let fixture: ComponentFixture<DfDataExplorerComponent>;
  let query: BehaviorSubject<ParamMap>;
  let api: { getDatabaseServices: jest.Mock; getSchema: jest.Mock };
  let navigate: jest.Mock;

  function setup(params: Record<string, string> = {}): void {
    query = new BehaviorSubject(convertToParamMap(params));
    navigate = jest.fn((_: unknown[], extras: { queryParams: object }) => {
      const given = Object.entries(extras.queryParams).filter(([, v]) => v);
      query.next(convertToParamMap(Object.fromEntries(given)));
      return Promise.resolve(true);
    });
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfDataExplorerComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        { provide: DataExplorerService, useValue: api },
        {
          provide: Router,
          useValue: { navigate, getCurrentNavigation: () => null },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: query.value },
            queryParamMap: query,
          },
        },
      ],
    });
    // The rows have their own tests.
    TestBed.overrideComponent(DfDataExplorerComponent, {
      set: { template: '' },
    });
    fixture = TestBed.createComponent(DfDataExplorerComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    localStorage.removeItem(LAST_KEY);
    (globalThis as Record<string, unknown>)['ResizeObserver'] ??= class {
      observe(): void {
        return;
      }
      disconnect(): void {
        return;
      }
    };
    api = {
      getDatabaseServices: jest.fn(() => of(DATABASES)),
      getSchema: jest.fn((name: string) => of(TABLES[name])),
    };
  });

  it('lists the tables of the first database and reads no rows', () => {
    setup();
    const page = fixture.componentInstance;
    expect([page.service, page.table]).toEqual(['claims', '']);
    expect(page.shownTables.map(({ name }) => name)).toEqual([
      'claims',
      'members',
    ]);
    expect(page.serviceLabel).toBe('Health claims');
    expect(page.opening).toBe(false);
    expect(navigate.mock.calls.every(([, e]) => e.replaceUrl)).toBe(true);
    expect(localStorage.getItem(LAST_KEY)).toBe('claims');
  });

  it('opens the database used last, unless it is gone', () => {
    localStorage.setItem(LAST_KEY, 'lending');
    setup();
    expect(fixture.componentInstance.service).toBe('lending');
    expect(fixture.componentInstance.table).toBe('');

    TestBed.resetTestingModule();
    localStorage.setItem(LAST_KEY, 'removed');
    setup();
    expect(fixture.componentInstance.service).toBe('claims');
  });

  it('leaves a link to a database alone and names it by its label', () => {
    setup({ service: 'lending' });
    const page = fixture.componentInstance;
    expect(navigate).not.toHaveBeenCalled();
    expect(page.table).toBe('');
    expect(page.serviceLabel).toBe('Commercial lending');
  });

  it('opens a table when somebody chooses it, or a link names it', () => {
    setup();
    fixture.componentInstance.open('claims', 'members');
    expect(fixture.componentInstance.table).toBe('members');

    TestBed.resetTestingModule();
    setup({ service: 'lending', table: 'borrower' });
    expect(fixture.componentInstance.table).toBe('borrower');
  });

  it('stays on the list after going back to it', () => {
    setup();
    fixture.componentInstance.open();
    const page = fixture.componentInstance;
    expect([page.service, page.table]).toEqual(['', '']);
    expect(page.shownDatabases.length).toBe(2);
    expect(page.loading).toBe(false);
  });

  it('going back while the tables load drops the late answer', () => {
    const tables = new Subject<{ name: string }[]>();
    const databases = new Subject<typeof DATABASES>();
    api.getSchema.mockReturnValue(tables);
    api.getDatabaseServices.mockReturnValue(databases);
    setup();
    databases.next(DATABASES);
    fixture.componentInstance.open();
    tables.next(TABLES['claims']);
    expect(fixture.componentInstance.service).toBe('');
    expect(fixture.componentInstance.loading).toBe(false);
    expect(localStorage.getItem(LAST_KEY)).toBeNull();
  });

  it('shows the failure of the database it opened by itself', () => {
    api.getSchema.mockReturnValue(throwError(() => ({ status: 500 })));
    setup();
    const page = fixture.componentInstance;
    expect(page.error).toBeTruthy();
    expect(page.opening).toBe(false);
    expect(localStorage.getItem(LAST_KEY)).toBeNull();
  });
});
