import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { EMPTY, of } from 'rxjs';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfManageServicesTableComponent } from './df-manage-services-table.component';
import { DfServiceHealthService } from './df-service-health.service';
import { DfServiceProbeService } from './df-service-probe.service';

const LENDING = {
  id: 11,
  name: 'lending',
  label: 'Lending',
  description: '',
  type: 'mysql',
  isActive: true,
  deletable: true,
};

describe('DfManageServicesTableComponent', () => {
  let fixture: ComponentFixture<DfManageServicesTableComponent>;
  let getEventScripts: jest.Mock;

  const create = (
    groups: string[],
    services: object[],
    probe: () => unknown = () => EMPTY
  ) => {
    getEventScripts = jest.fn(() =>
      of({
        resource: [
          { name: 'commercial_lending._table.get.pre_process' },
          { name: 'lending._table.get.pre_process' },
        ],
      })
    );
    const data = of({ groups });
    TestBed.configureTestingModule({
      imports: [
        DfManageServicesTableComponent,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en: {} },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { data, snapshot: { parent: null } },
        },
        {
          provide: SERVICES_SERVICE_TOKEN,
          useValue: {
            getAll: () => of({ resource: services }),
            getEventScripts,
          },
        },
        {
          provide: SERVICE_TYPE_SERVICE_TOKEN,
          useValue: {
            getAll: () => of({ resource: [{ name: 'mysql', label: 'MySQL' }] }),
          },
        },
        {
          provide: DfServiceHealthService,
          useValue: { getContext: () => EMPTY },
        },
        { provide: DfServiceProbeService, useValue: { probe } },
        {
          provide: DfSystemConfigDataService,
          useValue: { environment$: of({}) },
        },
      ],
    });
    fixture = TestBed.createComponent(DfManageServicesTableComponent);
    fixture.detectChanges();
    fixture.detectChanges();
  };
  const cell = (name: string): HTMLElement =>
    fixture.nativeElement.querySelector(`td.mat-column-${name}`);

  it('names the type by its label', () => {
    create(['Database'], [LENDING]);
    expect(cell('type').textContent).toContain('MySQL');
  });

  it('links the script of a database on the first load', () => {
    create(['Database'], [LENDING]);
    expect(cell('scripting').querySelector('a')).not.toBeNull();
    expect(fixture.componentInstance.dataSource.data[0].scripting).toBe(
      'lending._table.get.pre_process'
    );
  });

  it('has no script column without a script', () => {
    create(['Database'], [{ ...LENDING, name: 'other' }]);
    expect(cell('scripting')).toBeNull();
  });

  it.each([
    [['MCP'], 'mcp'],
    [['Log'], 'logs'],
    [['Cache', 'Email', 'Log'], 'services'],
  ])('says what is missing on the list of %s', (groups, section) => {
    create(groups, []);
    expect(fixture.componentInstance.emptyStateMessage).toBe(
      `emptyState.${section}.message`
    );
    expect(
      fixture.nativeElement.querySelectorAll(
        '[data-testid="manage-table-create"]'
      ).length
    ).toBe(1);
  });

  it.each([
    [['Database', 'Big Data'], 'database'],
    [['File', 'Excel'], 'file'],
    [['Cache', 'Email', 'Log'], 'utility'],
  ])('names the create button of %s like the page it opens', (groups, type) => {
    create(groups, []);
    expect(fixture.componentInstance.emptyStateActionLabel).toBe(
      `nav.api-connections.api-types.${type}.create.nav`
    );
  });

  it.each([
    [['MCP'], 'deleteNote.mcp'],
    [['LDAP'], 'deleteNote.signOn'],
    [['Database'], 'deleteNote.service'],
  ])('says what stops when one of %s is deleted', (groups, message) => {
    create(groups, [LENDING]);
    const list = fixture.componentInstance;
    const open = jest
      .spyOn(list.dialog, 'open')
      .mockReturnValue({ afterClosed: () => EMPTY } as never);
    list.confirmDelete(list.dataSource.data[0]);
    expect(open.mock.calls[0][1]?.data).toMatchObject({ message });
  });

  it('does not ask a service that is switched off', () => {
    const probe = jest.fn(() => EMPTY);
    create(['Database'], [{ ...LENDING, isActive: false }], probe);
    expect(probe).not.toHaveBeenCalled();
  });

  it('asks for scripts only where the column shows', () => {
    create(['Remote Service'], [LENDING]);
    expect(getEventScripts).not.toHaveBeenCalled();
  });

  it('offers a provider when no sign-on service exists', () => {
    create(['LDAP'], []);
    expect(fixture.componentInstance.emptyStateActionLabel).toBe(
      'emptyState.authentication.action'
    );
  });
});
