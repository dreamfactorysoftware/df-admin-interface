import { ChangeDetectorRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DfManageAppsTableComponent } from './df-manage-apps-table.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TranslocoService, provideTransloco } from '@ngneat/transloco';
import { TranslocoHttpLoader } from 'src/transloco-loader';
import { of } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  DfAccessUsageService,
  unavailableAccessUsage,
} from 'src/app/shared/services/df-access-usage.service';
import { AccessUsageResult } from 'src/app/shared/types/access-usage';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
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
      'active',
      'name',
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
      'active',
      'name',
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
    jest
      .spyOn(component.dialog, 'open')
      .mockReturnValue({ afterClosed: () => of('Copy') } as never);
    component.currentFilter.setValue('claims', { emitEvent: false });
    list.mockClear();

    component.duplicateApp({ id: 4 } as never);
    const [copy] = (create.mock.calls[0][0] as any).resource;
    expect(copy).toMatchObject({ name: 'Copy', description: 'For claims' });
    expect(copy.api_key).toMatch(/^[0-9a-f]{64}$/);
    expect(component.currentFilter.value).toBe('');
    expect(list.mock.lastCall?.[0]).toMatchObject({ filter: undefined });
  });
});
