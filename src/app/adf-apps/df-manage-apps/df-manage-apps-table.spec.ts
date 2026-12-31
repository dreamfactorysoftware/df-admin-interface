import { ChangeDetectorRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfManageAppsTableComponent } from './df-manage-apps-table.component';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { MatMenuTrigger } from '@angular/material/menu';
import { By } from '@angular/platform-browser';
import { MatDialog } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  DfAccessUsageService,
  unavailableAccessUsage,
} from 'src/app/shared/services/df-access-usage.service';
import { AccessUsageResult } from 'src/app/shared/types/access-usage';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfPresentationService } from 'src/app/shared/services/df-presentation.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';

describe('DfManageAppsTableComponent', () => {
  let component: DfManageAppsTableComponent;
  let fixture: ComponentFixture<DfManageAppsTableComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        DfManageAppsTableComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
      ],
      providers: [
        provideTransloco({
          config: {
            defaultLang: 'en',
            availableLangs: ['en'],
          },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({}),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(DfManageAppsTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('names the role, not its description', () => {
    const app = { id: 1, name: 'dashboard', roleId: 3 };
    const rows = component.mapDataToTable([
      { ...app, roleByRoleId: { name: 'Analyst', description: null } },
      { ...app, roleId: null, roleByRoleId: null },
    ] as never);
    expect(rows.map(row => row.role)).toEqual(['Analyst', '']);
  });

  it('keeps a row, and its open menu, when more is known about it', () => {
    const show = (name: string) => {
      component.dataSource.data = component.mapDataToTable([
        { id: 7, name, roleId: null, roleByRoleId: null },
      ] as never);
      component.tableState = 'loaded';
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('tbody tr');
    };
    const row = show('Portal');
    expect(row?.textContent).toContain('Portal');
    expect(show('Portal two')).toBe(row);
    expect(row?.textContent).toContain('Portal two');
    // A column that comes later waits for the menu to be closed.
    const trigger = fixture.debugElement
      .query(By.css('.actions button'))
      .injector.get(MatMenuTrigger);
    const before = component.displayedColumns;
    trigger.openMenu();
    component.columns = component.columns.filter(c => c.columnDef !== 'meter');
    expect(component.displayedColumns).toBe(before);
    trigger.closeMenu();
    expect(component.displayedColumns).not.toContain('meter');
  });
});

describe('DfManageAppsTableComponent access usage column', () => {
  const setup = (result: AccessUsageResult) => {
    TestBed.configureTestingModule({
      imports: [
        DfManageAppsTableComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
      ],
      providers: [
        provideTransloco({
          config: { defaultLang: 'en', availableLangs: ['en'] },
          loader: TranslocoHttpLoader,
        }),
        TranslocoService,
        { provide: ActivatedRoute, useValue: { data: of({}) } },
        {
          provide: DfAccessUsageService,
          useValue: { load: jest.fn(() => of(result)) },
        },
        {
          provide: DfSnackbarService,
          useValue: { setSnackbarLastEle: jest.fn() },
        },
      ],
    });
    const fixture = TestBed.createComponent(DfManageAppsTableComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('keeps the existing columns when access usage is unavailable', () => {
    const fixture = setup(unavailableAccessUsage());
    expect(fixture.componentInstance.displayedColumns).toEqual([
      'name',
      'active',
      'role',
      'apiKey',
      'meter',
      'actions',
    ]);
    expect(
      fixture.nativeElement.querySelector('[data-testid="access-usage-filter"]')
    ).toBeNull();
  });

  it('adds "Last used" and the calls when available', () => {
    const fixture = setup({ available: true, rows: new Map(), meta: null });
    const columns = fixture.componentInstance.displayedColumns;
    expect(columns).toEqual([
      'name',
      'active',
      'role',
      'apiKey',
      'lastUsed',
      'calls',
      'meter',
      'actions',
    ]);
    // An empty list has nothing to filter, so say it has rows.
    fixture.componentInstance.tableState = 'loaded';
    fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="access-usage-filter"]')
    ).not.toBeNull();
  });

  it.each([
    [[], 'apps.virtualKey.noCap'],
    [404, 'apps.virtualKey.noCap'],
    [403, 'apps.use.unknown'],
  ])('with %j as limits the list says %s', (limits, says) => {
    const fixture = setup(unavailableAccessUsage());
    const component = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    http
      .match(({ url }) => url.includes('/i18n/'))
      .forEach(call => call.flush({}));
    component.dataSource.data = component.mapDataToTable([
      { id: 7, name: 'Portal', roleId: 3, roleByRoleId: { name: 'Reader' } },
    ] as never);
    component.tableState = 'loaded';
    const cell = () => {
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      return fixture.nativeElement
        .querySelector('tbody .mat-column-meter')
        .textContent.trim();
    };
    // Not before it is known.
    expect(cell()).toBe('');
    jest
      .spyOn(component['usageService'], 'loadAll')
      .mockReturnValue(throwError(() => new Error('off')));
    component['loadMetrics']();
    http
      .match(({ url }) => url.includes('/system/limit'))
      .filter(call => !call.cancelled)
      .forEach(call =>
        typeof limits === 'number'
          ? call.flush(null, { status: limits, statusText: 'Refused' })
          : call.flush({ resource: limits })
      );
    expect(cell()).toBe(says);
  });

  it('shows a copy that a search would hide, with a key of its own', () => {
    const component = setup(unavailableAccessUsage()).componentInstance;
    const app = { id: 4, name: 'Dashboard', apiKey: 'old', isActive: true };
    jest
      .spyOn(DfBaseCrudService.prototype, 'get')
      .mockReturnValue(of({ ...app, description: 'For claims' }));
    const list = jest
      .spyOn(DfBaseCrudService.prototype, 'getAll')
      .mockReturnValue(of({ resource: [app] }));
    const create = jest
      .spyOn(DfBaseCrudService.prototype, 'create')
      .mockReturnValue(of({ resource: [{ id: 9 }] }));
    jest.spyOn(MatDialog.prototype, 'open').mockReturnValue({
      afterClosed: () => of({ name: 'Copy', ownRole: false }),
    } as never);
    component.currentFilter.setValue('claims', { emitEvent: false });
    list.mockClear();

    component.duplicateApp({ id: 4 } as never);
    const [copy] = (create.mock.calls[0][0] as any).resource;
    expect(copy).toMatchObject({ name: 'Copy', description: 'For claims' });
    expect(copy.api_key).toMatch(/^[0-9a-f]{64}$/);
    expect(component.currentFilter.value).toBe('');
    expect(list.mock.lastCall?.[0]).toMatchObject({ filter: undefined });
  });

  it('covers a key until somebody asks for it', () => {
    const component = setup(unavailableAccessUsage()).componentInstance;
    const row = { id: 4, apiKey: 'ab12' } as never;
    expect(component.keyText(row)).toBe('••••••••••••');
    component.toggleKey(row);
    expect(component.keyText(row)).toBe('ab12');
    TestBed.inject(DfPresentationService).on$.next(true);
    expect(component.keyText(row)).toBe('••••••••••••');
  });

  it('does not take calls from before a key was made for its own', () => {
    const lastUsedAt = '2026-10-01T10:00:00.000000Z';
    const component = setup({
      available: true,
      rows: new Map([[4, { subjectId: 4, lastUsedAt } as never]]),
      meta: null,
    }).componentInstance;
    const word = (createdDate: string) => {
      const [row] = component.mapDataToTable([
        { id: 4, name: 'New', isActive: true, roleId: 7, createdDate },
      ] as never);
      return component.stateOf(row).word;
    };
    expect(word('2026-10-02T10:00:00.000000Z')).toBe('waiting');
    expect(word('2026-09-30T10:00:00.000000Z')).toBe('working');
  });

  it('keeps the orange light for a refusal that needs somebody', () => {
    const lastDeniedAt = new Date(Date.now() - 60_000).toISOString();
    const usage = { subjectId: 4, lastDeniedAt, lastUsedAt: lastDeniedAt };
    const component = setup({
      available: true,
      rows: new Map([[4, usage as never]]),
      meta: null,
    }).componentInstance;
    const row = {
      id: 4,
      active: true,
      roleId: 7,
      roleActive: true,
    } as never;
    const light = (look: number[] | null, of = row) => {
      component.calls = look && {
        counts: new Map(),
        atLeast: false,
        tests: null,
        last: new Map(),
        denied: new Map(),
        from: new Date(0),
        known: '',
        since: '',
        begins: '',
        look: new Set(look),
      };
      return component.stateOf(of).light;
    };
    expect(light(null)).toBe('open');
    expect(light([])).toBe('ok');
    expect(light([4])).toBe('open');
    expect(light([4], { ...(row as object), active: false } as never)).toBe(
      'idle'
    );
  });

  it('says how a key works only once its calls are known', () => {
    const lastDeniedAt = new Date(Date.now() - 60_000).toISOString();
    const usage = { subjectId: 4, lastDeniedAt, lastUsedAt: lastDeniedAt };
    const component = setup({
      available: true,
      rows: new Map([[4, usage as never]]),
      meta: null,
    }).componentInstance;
    const row = { id: 4, active: true, roleId: 7, roleActive: true };
    const word = (of: object, calls: null | undefined) => {
      component.calls = calls;
      return component.knownState(of as never)?.word ?? null;
    };
    expect(word(row, undefined)).toBeNull();
    expect(word(row, null)).toBe('refused');
    expect(word({ ...row, roleId: null }, undefined)).toBe('builtIn');
  });

  it('knows a last call from before the log began, and filters by it', () => {
    const day = 86_400_000;
    const at = (days: number) => new Date(Date.now() - days * day);
    const used = (lastUsedAt: Date | null) =>
      ({ lastUsedAt: lastUsedAt?.toISOString() ?? null }) as never;
    const component = setup({
      available: true,
      // The second was only used from these pages since then.
      rows: new Map([
        [1, used(at(40))],
        [2, used(at(0))],
      ]),
      meta: null,
    }).componentInstance;
    const usage = component.accessUsage as NonNullable<
      typeof component.accessUsage
    >;
    component.calls = {
      counts: new Map(),
      atLeast: false,
      tests: null,
      last: new Map(),
      denied: new Map(),
      from: at(3),
      known: '',
      since: '',
      begins: '',
      look: new Set(),
    };
    usage.lastOf = component['lastCall'];
    expect(component.lastText(1)).not.toBe('');
    expect(component.lastText(2)).toBe('');
    usage.filter.setValue('never');
    expect([usage.matches(1), usage.matches(2)]).toEqual([false, true]);
  });
});
