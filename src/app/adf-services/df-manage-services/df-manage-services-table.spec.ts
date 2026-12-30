import { MatSnackBarModule } from '@angular/material/snack-bar';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { MatDialog } from '@angular/material/dialog';
import { EMPTY, NEVER, of, throwError, Subject } from 'rxjs';
import { McpServerApiService } from 'src/app/adf-mcp/mcp-server-api.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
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
  let types: jest.Mock;
  let services: jest.Mock;

  beforeEach(() => {
    types = jest.fn(() =>
      of({ resource: [{ name: 'mysql', label: 'MySQL' }] })
    );
  });

  const create = (
    groups: string[],
    listed: object[],
    probe: () => unknown = () => EMPTY,
    callers: () => unknown = () => NEVER
  ) => {
    getEventScripts = jest.fn(() =>
      of({
        resource: [
          { name: 'commercial_lending._table.get.pre_process' },
          { name: 'lending._table.get.pre_process' },
        ],
      })
    );
    services = jest.fn(() => of({ resource: listed }));
    const data = of({ groups });
    TestBed.configureTestingModule({
      imports: [
        DfManageServicesTableComponent,
        HttpClientTestingModule,
        NoopAnimationsModule,
        MatSnackBarModule,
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
            getAll: services,
            getEventScripts,
          },
        },
        {
          provide: SERVICE_TYPE_SERVICE_TOKEN,
          useValue: { getAll: types },
        },
        {
          provide: DfServiceHealthService,
          useValue: { getContext: () => EMPTY },
        },
        { provide: DfServiceProbeService, useValue: { probe } },
        { provide: DfCallersService, useValue: { all: callers } },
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

  it('keeps a search that was typed before the types were read', () => {
    const read = new Subject<unknown>();
    types.mockReturnValue(read);
    create(['Database'], [LENDING]);
    fixture.componentInstance.currentFilter.setValue('lend');
    fixture.componentInstance.refreshTable();
    expect(services).not.toHaveBeenCalled();

    read.next({ resource: [{ name: 'mysql', label: 'MySQL' }] });
    read.complete();
    expect(services).toHaveBeenCalledTimes(1);
    const { filter } = services.mock.calls[0][0];
    expect(filter).toContain('(name like "%lend%")');
    expect(filter).toContain('(type in ("mysql"))');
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
    [['Database'], 'deleteNote.data'],
    [['Script'], 'deleteNote.service'],
  ])('says what stops when one of %s is deleted', (groups, message) => {
    create(groups, [LENDING]);
    const list = fixture.componentInstance;
    const open = jest
      .spyOn(MatDialog.prototype, 'open')
      .mockReturnValue({ afterClosed: () => EMPTY } as never);
    list.confirmDelete(list.dataSource.data[0]);
    expect(open.mock.calls[0][1]?.data).toMatchObject({ message });
    open.mockRestore();
  });

  it('says what an MCP server offers and when somebody last called', () => {
    const config = { exposedServices: ['a', 'b', 'c', 'd'] };
    const at = new Date('2026-01-05T09:12:00');
    jest.spyOn(DfCallsService.prototype, 'tools').mockReturnValue(
      of({
        rows: [
          { traceId: 'console-1', client: null, at: new Date() },
          { traceId: 'x', client: 'portal', at },
        ],
      }) as never
    );
    jest
      .spyOn(McpServerApiService.prototype, 'catalog')
      .mockReturnValue(of({ count: 12 }) as never);
    create(['MCP'], [{ ...LENDING, type: 'mcp', config }]);
    expect(cell('apis').textContent).toContain('a, b, c +1');
    expect(cell('tools').textContent).toContain('12');
    expect(cell('lastCall').textContent).toContain('Jan 5');
    expect(cell('description')).toBeNull();
    jest.restoreAllMocks();
  });

  it('has no column for the last call where the server lists none', () => {
    jest
      .spyOn(DfCallsService.prototype, 'tools')
      .mockReturnValue(of(null) as never);
    create(['MCP'], [{ ...LENDING, type: 'mcp' }]);
    fixture.detectChanges();
    expect(cell('lastCall')).toBeNull();
    expect(cell('apis')).not.toBeNull();
    jest.restoreAllMocks();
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

  describe('of APIs', () => {
    const reads = (service: string, active = true) => ({
      active,
      roleActive: true,
      rows: [{ service, component: '_table/*', verbMask: 1, requestorMask: 1 }],
    });
    const counted = () =>
      TestBed.inject(HttpTestingController).expectOne(req =>
        req.url.endsWith('/system/request_log')
      );
    const younger = () =>
      TestBed.inject(HttpTestingController).expectOne(
        req => req.params.get('fields') === 'name,created_date'
      );

    it('counts calls and the keys that work', () => {
      create(['Database'], [LENDING], undefined, () =>
        of([reads('lending'), reads('lending', false), reads('claims')])
      );
      counted().flush({
        resource: [
          { service: 'lending', ok: 30, refused: 6, limited: 0, failed: 0 },
          { service: 'lending', ok: 4, refused: 0, limited: 0, failed: 0 },
          { service: 'claims', ok: 5, refused: 0, limited: 0, failed: 0 },
        ],
      });
      younger().flush({ resource: [] });
      fixture.detectChanges();
      expect(cell('calls').textContent?.trim()).toBe('40');
      expect(cell('keys').textContent?.trim()).toBe('1');
    });

    it('has no column for what cannot be read', () => {
      create(['Database'], [LENDING], undefined, () =>
        throwError(() => new Error())
      );
      counted().flush({}, { status: 500, statusText: 'x' });
      fixture.detectChanges();
      expect(cell('calls')).toBeNull();
      expect(cell('keys')).toBeNull();
    });
  });

  it('keeps the description on the lists that hold no APIs', () => {
    create(['LDAP'], [LENDING]);
    expect(cell('description')).not.toBeNull();
    expect(cell('calls')).toBeNull();
  });
});
