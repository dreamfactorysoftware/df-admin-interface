import { provideRealValues } from 'src/app/shared/access/real-values.fixture';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { of, throwError, Subject } from 'rxjs';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { SYSTEM_MCP_TOOLS } from '../../adf-services/df-service-details/system-mcp-tools';
import {
  effectiveTools,
  parseMcpConfig,
  readOnlyKeys,
  toBackendServices,
} from '../mcp-effective';
import { DfMcpAccessApiService } from '../mcp-access-api.service';
import { UserSession } from 'src/app/shared/types/user';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { McpPaidService } from '../mcp-paid.service';
import { McpContextService } from '../mcp-context.service';
import { McpServerApiService } from '../mcp-server-api.service';
import { DfMcpCreateComponent } from './df-mcp-create.component';

const TYPE_ROWS = [
  { name: 'mysql', group: 'Database' },
  { name: 'pgsql', group: 'Database' },
  { name: 'local_file', group: 'File' },
  { name: 'mcp', group: 'MCP' },
];

const SERVICE_ROWS = [
  { id: 1, name: 'billing', label: 'Billing', type: 'mysql', isActive: true },
  { id: 2, name: 'hr', label: 'HR', type: 'pgsql', isActive: true },
  {
    id: 3,
    name: 'reports',
    label: 'Reports',
    type: 'local_file',
    isActive: true,
  },
  {
    id: 4,
    name: 'warehouse',
    label: 'Warehouse',
    type: 'mcp',
    isActive: true,
  },
];

const GROUP_MAP: Record<string, string> = {
  mysql: 'Database',
  pgsql: 'Database',
  local_file: 'File',
  mcp: 'MCP',
};

/** The same backend list the component derives, built independently. */
const BACKEND = toBackendServices(SERVICE_ROWS, GROUP_MAP);
const billingSvc = BACKEND.find(s => s.name === 'billing')!;
const reportsSvc = BACKEND.find(s => s.name === 'reports')!;

/** Model-computed breakdown for a selection, for drift-free expectations. */
function expectedBreakdown(names: string[], access: 'ro' | 'rw') {
  const cfg = parseMcpConfig({});
  cfg.exposedServices = [...names];
  cfg.toolStyle = 'merged';
  cfg.lazyMode = 'auto';
  // Only ChatGPT asks for them.
  ['search', 'fetch'].forEach(t => cfg.disabledTools.add(t));
  if (access === 'ro') {
    for (const n of names) {
      const svc = BACKEND.find(s => s.name === n);
      if (svc) readOnlyKeys(svc).forEach(k => cfg.disabledTools.add(k));
    }
  }
  return effectiveTools(cfg, BACKEND);
}

describe('DfMcpCreateComponent', () => {
  let fixture: ComponentFixture<DfMcpCreateComponent>;
  let cmp: DfMcpCreateComponent;

  const snackbar = { openSnackBar: jest.fn() };
  const router = {
    navigate: jest.fn(),
    // What a link in the page asks for.
    events: of(),
    createUrlTree: jest.fn(),
    serializeUrl: jest.fn(() => '/'),
  };
  const route: Record<string, any> = {};
  const ROLES = [
    {
      id: 1,
      name: 'Claims analyst',
      isActive: true,
      rows: [{ id: 11, serviceId: 1, component: '*', verbMask: 1 }],
    },
    { id: 2, name: 'Underwriting', isActive: true, rows: [] },
  ];
  const accessApi = {
    roles: jest.fn(() => of(ROLES)),
    patchRoleAccess: jest.fn(() => of({})),
    createRole: jest.fn(() => of(77)),
    createAppKey: jest.fn(() => of('k3y')),
    keysEnd: jest.fn(() => of(true)),
    createEndingKey: jest.fn(() => of({})),
  };
  const contexts = {
    tables: jest.fn((apis: Array<{ name: string }>) =>
      of(new Map(apis.map(({ name }) => [name, ['invoices', 'people']])))
    ),
    personal: jest.fn((apis: Array<{ name: string }>) =>
      of(
        apis
          .filter(a => a.name === 'billing')
          .map(a => ({ api: a.name, table: 'people', columns: ['email'] }))
      )
    ),
  };
  const serviceTypeService = {
    getAll: jest.fn(() => of({ resource: TYPE_ROWS })),
  };
  const servicesService = {
    getAll: jest.fn(() => of({ resource: SERVICE_ROWS })),
    get: jest.fn(() => of({})),
    create: jest.fn(() => of({ resource: [{ id: 9 }] })),
  };

  const serverApi = {
    approvedMeanings: jest.fn(() =>
      of<{ total: number; preset: boolean } | null>(null)
    ),
    knowsDraftsOnly: jest.fn(() => of(false)),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    serverApi.approvedMeanings.mockReturnValue(of(null));
    serverApi.knowsDraftsOnly.mockReturnValue(of(false));
    serviceTypeService.getAll.mockReturnValue(of({ resource: TYPE_ROWS }));
    servicesService.getAll.mockReturnValue(of({ resource: SERVICE_ROWS }));
    servicesService.create.mockReturnValue(of({ resource: [{ id: 9 }] }));
    accessApi.patchRoleAccess.mockReturnValue(of({}));
    delete route['snapshot'];
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfMcpCreateComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideNoopAnimations(),
        { provide: DfSnackbarService, useValue: snackbar },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: route },
        { provide: SERVICE_TYPE_SERVICE_TOKEN, useValue: serviceTypeService },
        { provide: SERVICES_SERVICE_TOKEN, useValue: servicesService },
        { provide: DfMcpAccessApiService, useValue: accessApi },
        { provide: McpServerApiService, useValue: serverApi },
        { provide: McpPaidService, useValue: { asksFirst: () => false } },
        { provide: McpContextService, useValue: contexts },
        provideRealValues(),
      ],
    }).compileComponents();
    render();
  });

  function render(): void {
    fixture = TestBed.createComponent(DfMcpCreateComponent);
    cmp = fixture.componentInstance;
    fixture.detectChanges();
  }

  /** Clicks the control inside a Material host (toggle, checkbox). */
  function press(id: string): void {
    (byTestId(id)!.querySelector('button, input') as HTMLElement).click();
    fixture.detectChanges();
  }

  function submit(): void {
    (byTestId('mcp-create-submit') as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function byTestId(id: string): HTMLElement | null {
    return el().querySelector(`[data-testid="${id}"]`);
  }

  function textOf(elm: HTMLElement | null): string {
    return (elm?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function consequence(): string {
    return textOf(byTestId('mcp-create-consequence'));
  }

  function setName(value: string): void {
    const input = byTestId('mcp-create-name') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  describe('consequence math (real simulation through effectiveTools)', () => {
    it('zero selected: says that there is no data', () => {
      const b = expectedBreakdown([], 'ro');
      expect(consequence()).toBe(
        `No API picked: agents get ${b.globalTools} general tools and no data.`
      );
    });

    it('read-only selection: totals from the shared math, write tools off', () => {
      // One selection through the DOM (validates the row testid), the
      // rest through the same handler.
      (
        byTestId('mcp-create-svc-billing')!.querySelector(
          'input[type="checkbox"]'
        ) as HTMLInputElement
      ).click();
      cmp.toggle('hr');
      cmp.toggle('reports');
      fixture.detectChanges();

      const b = expectedBreakdown(['billing', 'hr', 'reports'], 'ro');
      // Sanity-pin the merged read-only shape: 9 shared db verbs across 2
      // dbs, 3 file, 2 global (+6 aggregators inside the total).
      expect(b.dbTools).toBe(9);
      expect(b.fileTools).toBe(3);
      expect(b.globalTools).toBe(2);
      expect(b.total).toBe(19);
      expect(consequence()).toBe(
        `Agents will get ${b.total} tools: ${b.dbTools} database (shared) ` +
          `· ${b.fileTools} file · ${b.globalTools} global. ` +
          'Write tools are off.'
      );
    });

    it('read & write selection: full counts and no write-off sentence', () => {
      cmp.toggle('billing');
      cmp.toggle('hr');
      cmp.toggle('reports');
      press('mcp-create-access-rw');

      const b = expectedBreakdown(['billing', 'hr', 'reports'], 'rw');
      expect(b.total).toBe(29);
      expect(consequence()).toBe(
        `Agents will get ${b.total} tools: ${b.dbTools} database (shared) ` +
          `· ${b.fileTools} file · ${b.globalTools} global.`
      );
      expect(consequence()).not.toContain('Write tools are off.');
    });

    it('names the tools, as many as it counts', () => {
      cmp.toggle('billing');
      cmp.toggle('reports');
      fixture.detectChanges();
      const b = expectedBreakdown(['billing', 'reports'], 'ro');
      expect(b.names).toHaveLength(b.total);
      const said = textOf(byTestId('mcp-create-tool-names'));
      expect(said).toContain('get_table_data');
      expect(said).not.toContain('create_records');
      expect(said.split(', ')).toHaveLength(Math.min(b.total, 24));
    });

    it('the Databases checkbox selects every database, read-only', () => {
      press('mcp-create-preset-alldb');

      expect([...cmp.selected].sort()).toEqual(['billing', 'hr']);
      const b = expectedBreakdown(['billing', 'hr'], 'ro');
      expect(consequence()).toContain(`Agents will get ${b.total} tools:`);
      expect(consequence()).toContain('Write tools are off.');
    });
  });

  describe('name: sanitize, URL preview, collision', () => {
    it('sanitizes as the user types and previews the URL', () => {
      setName('My Service!');
      expect(cmp.name).toBe('my_service');
      expect((byTestId('mcp-create-name') as HTMLInputElement).value).toBe(
        'my_service'
      );
      expect(textOf(byTestId('mcp-create-url-preview'))).toContain(
        `${window.location.origin}/mcp/my_service`
      );

      setName('Data_Warehouse 2');
      expect(cmp.name).toBe('data_warehouse_2');
      // Label auto-suggests from the name until edited.
      expect(cmp.label).toBe('Data Warehouse 2');
    });

    it('flags a taken name inline and does not create', () => {
      setName('billing');
      expect(el().textContent).toContain(
        'A service named billing already exists'
      );
      submit();
      expect(servicesService.create).not.toHaveBeenCalled();

      setName('billing2');
      expect(el().textContent).not.toContain('already exists');
    });

    it('asks for the name on submit', () => {
      submit();
      expect(servicesService.create).not.toHaveBeenCalled();
      expect(el().querySelector('mat-error')?.textContent).toBe('Enter a name');
    });
  });

  describe('approved meanings', () => {
    const config = () =>
      (servicesService.create.mock.calls as any)[0][0].resource[0].config;

    it('are passed on where there are some, until somebody says no', () => {
      serverApi.approvedMeanings.mockReturnValue(
        of({ total: 5, preset: true })
      );
      cmp.toggle('billing');
      setName('crm_mcp');
      expect(serverApi.approvedMeanings).toHaveBeenCalledWith(['billing']);
      expect(textOf(byTestId('mcp-create-meanings'))).toBe(
        'Pass on 5 approved meanings'
      );
      press('mcp-create-meanings');
      submit();
      expect(config().semanticCatalog).toBe(false);
    });

    it('say nothing to a server that does not count them', () => {
      cmp.toggle('billing');
      setName('crm_mcp');
      submit();
      expect(byTestId('mcp-create-meanings')).toBeNull();
      expect(config()).not.toHaveProperty('semanticCatalog');
    });
  });

  describe('read-only compilation', () => {
    it('produces exactly the write/execute keys of the selected services', () => {
      cmp.toggle('billing');
      cmp.toggle('reports');

      const expected = new Set([
        ...readOnlyKeys(billingSvc),
        ...readOnlyKeys(reportsSvc),
        'search',
        'fetch',
      ]);
      expect(cmp.compiledDisabledTools()).toEqual(expected);
      // And nothing else: every key belongs to a write/exec verb.
      expect(expected).toEqual(
        new Set([
          'billing_create_records',
          'billing_update_records',
          'billing_delete_records',
          'billing_get_stored_procedures',
          'billing_call_stored_procedure',
          'billing_get_stored_functions',
          'billing_call_stored_function',
          'reports_create_file',
          'reports_create_folder',
          'reports_delete_file',
          'search',
          'fetch',
        ])
      );
    });

    it('read & write leaves nothing out for ChatGPT', () => {
      cmp.toggle('billing');
      cmp.setAccess('rw');
      expect(cmp.compiledDisabledTools()).toEqual(new Set(['search', 'fetch']));
      cmp.setClient('chatgpt');
      expect(cmp.compiledDisabledTools().size).toBe(0);
    });
  });

  describe('an agent on the internet', () => {
    it('asks for a public address before anything is created', () => {
      fixture.detectChanges();
      expect(byTestId('mcp-needs-public')).toBeNull();
      byTestId('mcp-place-claude')!.click();
      fixture.detectChanges();
      expect(cmp.client).toBe('claude');
      expect(byTestId('mcp-needs-public')).toBeTruthy();
      expect(byTestId('server-address-input')).toBeTruthy();
      expect(servicesService.create).not.toHaveBeenCalled();
      byTestId('mcp-use-local')!.click();
      fixture.detectChanges();
      expect(cmp.client).toBe('goose');
      expect(byTestId('server-address-input')).toBeNull();
    });

    it('says who gets what it reads, once it can read something', () => {
      expect(cmp.goes).toBeNull();
      cmp.toggle('billing');
      cmp.setClient('goose');
      expect(cmp.goes?.key).toBe('mcpClient.goes.unknown');
      cmp.modelHere = true;
      expect(cmp.goes?.key).toBe('mcpClient.goes.stays');
    });
  });

  describe('create (POST) and navigation', () => {
    it('sends the compiled config and lands on ../{id}?created=1', () => {
      setName('analytics');
      cmp.toggle('billing');
      cmp.toggle('reports');
      fixture.detectChanges();

      (byTestId('mcp-create-submit') as HTMLButtonElement).click();

      expect(servicesService.create).toHaveBeenCalledTimes(1);
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body).toEqual({
        resource: [
          {
            name: 'analytics',
            label: 'Analytics',
            description: '',
            isActive: true,
            type: 'mcp',
            config: {
              exposedServices: ['billing', 'reports'],
              disabledTools: [
                ...new Set([
                  ...readOnlyKeys(billingSvc),
                  ...readOnlyKeys(reportsSvc),
                  'search',
                  'fetch',
                ]),
              ].sort(),
              toolStyle: 'merged',
              lazyMode: 'auto',
              // The new role comes with a key.
              allowApiKeyAuth: true,
              allowWrites: false,
              requireRoleAccess: true,
            },
          },
        ],
      });
      expect(router.navigate).toHaveBeenCalledWith(['../', 9], {
        relativeTo: route,
        queryParams: { created: 1 },
      });
    });

    it('surfaces the server message on failure and stays put', () => {
      servicesService.create.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { error: { message: 'Name is reserved.' } },
            })
        )
      );
      setName('analytics');
      submit();
      expect(textOf(byTestId('mcp-create-failed'))).not.toBe('');
      expect(cmp.name).toBe('analytics');
      expect(router.navigate).not.toHaveBeenCalled();
      expect(cmp.saving).toBe(false);
    });
  });

  describe('system_mcp type', () => {
    beforeEach(() => {
      (
        byTestId('mcp-create-advanced')!.querySelector('button') as HTMLElement
      ).click();
      fixture.detectChanges();
      press('mcp-create-type-system');
    });

    it('skips the exposure UI entirely (fixed scope)', () => {
      expect(byTestId('mcp-create-search')).toBeNull();
      expect(byTestId('mcp-create-preset-alldb')).toBeNull();
      expect(byTestId('mcp-create-access-ro')).toBeNull();
      expect(byTestId('mcp-create-access-rw')).toBeNull();
    });

    it('states the catalog-derived tool consequence', () => {
      expect(consequence()).toBe(
        `Agents will get the ${SYSTEM_MCP_TOOLS.length} System API admin tools.`
      );
      // Pin the current catalog size so a catalog change surfaces here too.
      expect(SYSTEM_MCP_TOOLS.length).toBe(18);
    });

    it('creates with type system_mcp and only require_role_access', () => {
      setName('admin_mcp');
      (byTestId('mcp-create-submit') as HTMLButtonElement).click();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body.resource[0].type).toBe('system_mcp');
      expect(body.resource[0].config).toEqual({ requireRoleAccess: true });
      expect(router.navigate).toHaveBeenCalledWith(['../', 9], {
        relativeTo: route,
        queryParams: { created: 1 },
      });
    });

    it('asks once what the server knows, and only for this type', () => {
      expect(serverApi.knowsDraftsOnly).toHaveBeenCalledTimes(1);
      expect(byTestId('mcp-create-drafts-only')).toBeNull();
      press('mcp-create-type-system');
      press('mcp-create-type-system');
      expect(serverApi.knowsDraftsOnly).toHaveBeenCalledTimes(1);
    });
  });

  describe('a System API server that can prepare only', () => {
    beforeEach(() => {
      serverApi.knowsDraftsOnly.mockReturnValue(of(true));
      (
        byTestId('mcp-create-advanced')!.querySelector('button') as HTMLElement
      ).click();
      fixture.detectChanges();
      press('mcp-create-type-system');
      setName('admin_mcp');
    });
    const sent = () =>
      (servicesService.create as jest.Mock).mock.calls[0][0].resource[0].config;

    it('offers the choice and leaves it as it comes', () => {
      expect(byTestId('mcp-create-drafts-only')).toBeTruthy();
      submit();
      expect(sent()).toEqual({ requireRoleAccess: true, draftsOnly: false });
    });

    it('counts the tools the choice gives', () => {
      expect(consequence()).toContain('the 23 System API admin tools');
      press('mcp-create-drafts-only');
      expect(consequence()).toContain('the 22 System API admin tools');
      expect(byTestId('mcp-create-tool-names')!.textContent).not.toContain(
        'make_live'
      );
    });

    it('sends what was chosen', () => {
      press('mcp-create-drafts-only');
      submit();
      expect(sent()).toEqual({ requireRoleAccess: true, draftsOnly: true });
    });

    it('says nothing of it for a server of APIs', () => {
      press('mcp-create-drafts-only');
      press('mcp-create-type-system');
      expect(byTestId('mcp-create-drafts-only')).toBeNull();
      submit();
      expect(sent()).not.toHaveProperty('draftsOnly');
    });
  });

  describe('?service= preselects an API', () => {
    const open = (service: string) => {
      route['snapshot'] = { queryParamMap: new Map([['service', service]]) };
      render();
    };

    it('selects it, suggests a free name and leaves without a question', () => {
      open('billing');
      expect([...cmp.selected]).toEqual(['billing']);
      expect(cmp.name).toBe('billing_mcp');
      expect(
        (byTestId('mcp-create-submit') as HTMLButtonElement).disabled
      ).toBe(false);
      expect(cmp.hasUnsavedChanges()).toBe(false);
      cmp.toggle('hr');
      expect(cmp.hasUnsavedChanges()).toBe(true);
    });

    it('waits for the list before it can create or state a result', () => {
      const list = new Subject<{ resource: typeof SERVICE_ROWS }>();
      servicesService.getAll.mockReturnValue(list);
      open('billing');
      setName('early');
      expect(cmp.canSubmit()).toBe(false);
      expect(byTestId('mcp-create-consequence')).toBeNull();

      list.next({ resource: SERVICE_ROWS });
      list.complete();
      fixture.detectChanges();
      expect(cmp.canSubmit()).toBe(true);
      expect(cmp.name).toBe('early');
      expect([...cmp.selected]).toEqual(['billing']);
    });

    it('says so when that API cannot be served', () => {
      open('warehouse');
      expect(cmp.selected.size).toBe(0);
      expect(textOf(el())).toContain('warehouse cannot be served over MCP.');
    });
  });

  describe('who can connect', () => {
    it('grants the picked roles on the new server, then opens it', () => {
      setName('analytics');
      press('mcp-create-role-2');
      submit();
      expect(accessApi.patchRoleAccess).toHaveBeenCalledTimes(1);
      expect(accessApi.patchRoleAccess).toHaveBeenCalledWith(2, [
        expect.objectContaining({ service_id: 9, component: '*' }),
      ]);
      expect(router.navigate).toHaveBeenCalledWith(
        ['../', 9],
        expect.objectContaining({ queryParams: { created: 1 } })
      );
    });

    it('opens the server even when a grant fails, and names the role', () => {
      accessApi.patchRoleAccess.mockReturnValue(
        throwError(() => new Error('no')) as any
      );
      setName('analytics');
      press('mcp-create-role-1');
      submit();
      expect(snackbar.openSnackBar).toHaveBeenCalledWith(
        expect.stringContaining('Claims analyst cannot connect yet'),
        'error'
      );
      expect(router.navigate).toHaveBeenCalled();
    });

    it('everyone: opens the server and grants nothing', () => {
      setName('analytics');
      press('mcp-create-role-2');
      press('mcp-create-who-everyone');
      submit();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body.resource[0].config.requireRoleAccess).toBe(false);
      expect(accessApi.patchRoleAccess).not.toHaveBeenCalled();
    });

    it('says what each role can do on the selected APIs', () => {
      const words = (role: number) =>
        cmp.roleDoes[role].map(d => [d.api, d.words.key]);
      cmp.toggle('billing');
      expect(words(1)).toEqual([['', 'access.words.readsAll']]);
      cmp.toggle('hr');
      expect(words(1)).toEqual([
        ['Billing', 'access.words.readsAll'],
        ['HR', 'access.words.none'],
      ]);
      expect(words(2).map(([, key]) => key)).toEqual([
        'access.words.none',
        'access.words.none',
      ]);
    });
  });

  describe('a read-only role along with the server', () => {
    it('is chosen until somebody picks a role, or says so', () => {
      expect(cmp.newRoleOn).toBe(false);
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(cmp.newRoleOn).toBe(true);
      press('mcp-create-role-1');
      expect(cmp.newRoleOn).toBe(false);
      press('mcp-create-role-1');
      expect(cmp.newRoleOn).toBe(true);
      press('mcp-create-new-role');
      expect(cmp.newRoleOn).toBe(false);
      submit();
      expect(accessApi.createRole).not.toHaveBeenCalled();
    });

    it('makes none for a server without an API', () => {
      setName('empty');
      submit();
      expect(servicesService.create).toHaveBeenCalled();
      expect(accessApi.createRole).not.toHaveBeenCalled();
    });

    it('waits for the tables before it can be created', () => {
      const tables = new Subject<Map<string, string[]>>();
      contexts.tables.mockReturnValueOnce(tables);
      cmp.toggle('billing');
      expect(cmp.canSubmit()).toBe(false);
      tables.next(new Map([['billing', ['invoices', 'people']]]));
      tables.complete();
      expect(cmp.canSubmit()).toBe(true);
    });

    it('reads the picked APIs without personal data and gets a key', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(cmp.newRoleName).toBe('Billing MCP, read-only');
      expect(textOf(byTestId('mcp-create-reach'))).toMatch(
        /^Claude Code can read 1 table\. It cannot change anything\. (en\.)?mcpClient\.goes\.to ?An administrator who signs in can read \d tables\. They cannot change anything\.$/
      );
      submit();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body.resource[0].config.allowApiKeyAuth).toBe(true);
      const [name, , rows] = accessApi.createRole.mock.calls[0] as unknown as [
        string,
        string,
        any[],
      ];
      expect(name).toBe('Billing MCP, read-only');
      expect(rows.map(r => [r.service_id, r.component, r.verb_mask])).toEqual([
        [1, '_table/', 1],
        [1, '_table/invoices/*', 1],
        [1, '_schema/invoices/*', 1],
        [1, '_spec', 1],
        [9, '*', 1],
      ]);
      expect(accessApi.createAppKey).toHaveBeenCalledWith(name, 77);
    });

    it('gives a key that ends by itself, where the server has those', () => {
      TestBed.inject(DfUserDataService).userData = { id: 5 } as UserSession;
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(byTestId('mcp-create-key-life')).not.toBeNull();
      expect(cmp.keyHours).toBe(0);
      cmp.keyHours = 8;
      submit();
      expect(accessApi.createAppKey).not.toHaveBeenCalled();
      expect(accessApi.createEndingKey).toHaveBeenCalledWith(
        'Billing MCP, read-only',
        77,
        8,
        5
      );
    });

    it('asks nothing about it where the server has no such keys', () => {
      cmp.keysEnd = false;
      cmp.keyHours = 8;
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(byTestId('mcp-create-key-life')).toBeNull();
      submit();
      expect(accessApi.createAppKey).toHaveBeenCalled();
      expect(accessApi.createEndingKey).not.toHaveBeenCalled();
    });

    it('has the tables under a picked database, to choose what the role reads', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      const label = () => textOf(byTestId('mcp-create-tables-billing')).trim();
      expect(cmp.personalColumns('billing', 'people')).toBe('email');
      expect(label()).toBe('1 of 2 tables');
      press('mcp-create-table-billing-people');
      expect(label()).toBe('2 of 2 tables');
      press('mcp-create-table-billing-invoices');
      expect(textOf(byTestId('mcp-create-reach'))).toContain('1 table');
      // An existing role reads what it reads: there is nothing to choose.
      press('mcp-create-role-1');
      expect(label()).toBe('2 tables, 1 with personal data');
      expect(byTestId('mcp-create-table-billing-people')).toBeNull();
    });

    it('says which personal data it reads when nothing is left out', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(byTestId('mcp-personal')).toBeNull();
      // Nobody chosen: an administrator reads all of it.
      press('mcp-create-new-role');
      expect(byTestId('mcp-personal')).toBeTruthy();
      press('mcp-create-new-role');
      press('mcp-create-leave-personal');
      expect(textOf(byTestId('mcp-personal'))).toContain(
        'Claude Code gets the personal data in people covered.'
      );
      cmp.setValues('real');
      fixture.detectChanges();
      expect(textOf(byTestId('mcp-personal'))).toContain(
        'people holds personal data (email). Claude Code gets the real values'
      );
    });

    it('no longer says that a table is left out that was picked', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      const box = () =>
        byTestId('mcp-create-leave-personal')!.querySelector('input')!;
      expect(box().checked).toBe(true);
      cmp.setTable('billing', 'people', true);
      fixture.detectChanges();
      expect(box().checked).toBe(false);
    });

    it('keeps the tables in, masked, when all of them hold personal data', () => {
      contexts.tables.mockReturnValueOnce(
        of(new Map([['billing', ['people']]]))
      );
      cmp.toggle('billing');
      fixture.detectChanges();
      expect(cmp.leaveOutPersonal).toBe(false);
      expect(textOf(byTestId('mcp-create-reach'))).toContain('1 table');
      expect(textOf(byTestId('mcp-create-submit'))).toContain('masked');
      press('mcp-create-leave-personal');
      expect(cmp.leaveOutPersonal).toBe(true);
    });

    it('folds the existing roles away until one is wanted', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      const roles = () => byTestId('mcp-create-roles') as HTMLDetailsElement;
      expect(roles().open).toBe(false);
      press('mcp-create-new-role');
      expect(roles().open).toBe(true);
      // With its own key a server takes keys; nothing to ask then.
      expect(byTestId('mcp-create-allow-keys')).toBeTruthy();
      press('mcp-create-new-role');
      expect(byTestId('mcp-create-allow-keys')).toBeNull();
    });

    describe('that reads personal data', () => {
      let maskRole: jest.Mock;

      beforeEach(() => {
        maskRole = TestBed.inject(DfRealValuesService)
          .maskRole as unknown as jest.Mock;
        maskRole.mockReset().mockReturnValue(of({}));
        cmp.toggle('billing');
        fixture.detectChanges();
        expect(byTestId('mcp-create-values')).toBeNull();
        press('mcp-create-leave-personal');
      });

      it('is masked before it has a key, and the button says so', () => {
        const done = new Subject();
        maskRole.mockReturnValue(done);
        expect(byTestId('mcp-create-values')).toBeTruthy();
        expect(textOf(byTestId('mcp-create-submit'))).toContain(
          'Connect Claude Code, masked'
        );
        submit();
        expect(maskRole).toHaveBeenCalledWith(77);
        expect(accessApi.createAppKey).not.toHaveBeenCalled();
        done.next({});
        expect(accessApi.createAppKey).toHaveBeenCalled();
      });

      it('gets real values when somebody says so', () => {
        cmp.setValues('real');
        fixture.detectChanges();
        expect(textOf(byTestId('mcp-create-submit'))).toContain(
          'Connect Claude Code, real values'
        );
        submit();
        expect(maskRole).not.toHaveBeenCalled();
        expect(accessApi.createAppKey).toHaveBeenCalled();
      });

      it('gets no key when it could not be masked', () => {
        maskRole.mockReturnValue(throwError(() => new Error('no')));
        submit();
        expect(accessApi.createAppKey).not.toHaveBeenCalled();
        expect(snackbar.openSnackBar).toHaveBeenCalledWith(
          expect.stringContaining('could not be covered'),
          'error'
        );
      });
    });
  });

  describe('writing', () => {
    it('stays off for the whole server when it is read-only', () => {
      const saved = () =>
        (servicesService.create as jest.Mock).mock.calls.at(-1)[0].resource[0]
          .config.allowWrites;
      setName('one');
      submit();
      expect(saved()).toBe(false);
      press('mcp-create-access-rw');
      submit();
      expect(saved()).toBe(true);
    });
  });

  it('takes its name from the first API until one is typed', () => {
    cmp.toggle('billing');
    expect(cmp.name).toBe('billing_mcp');
    setName('mine');
    cmp.toggle('hr');
    expect(cmp.name).toBe('mine');
  });

  describe('clone', () => {
    it('copies exposure, curation and tool style — an explicit access click overrides curation', () => {
      servicesService.get.mockReturnValue(
        of({
          config: {
            exposed_services: ['billing'],
            disabled_tools: ['billing_create_records'],
            tool_style: 'prefixed',
            oauth_client_secret: 'never-copied',
          },
        }) as any
      );
      cmp.pickClone({ id: 4, name: 'warehouse', label: 'Warehouse' });
      fixture.detectChanges();

      expect([...cmp.selected]).toEqual(['billing']);
      expect(cmp.toolStyle).toBe('prefixed');
      expect(cmp.cloneApplied).toBe(true);
      (
        byTestId('mcp-create-advanced')!.querySelector('button') as HTMLElement
      ).click();
      fixture.detectChanges();
      expect(textOf(el())).toContain('Cloned from Warehouse');
      // Untouched access keeps the cloned curation verbatim.
      expect(cmp.compiledDisabledTools()).toEqual(
        new Set(['billing_create_records'])
      );

      // An explicit access choice recompiles from the selection instead.
      press('mcp-create-access-rw');
      press('mcp-create-access-ro');
      expect(cmp.compiledDisabledTools()).toEqual(
        new Set([...readOnlyKeys(billingSvc), 'search', 'fetch'])
      );

      // Credentials never travel: the payload carries only the compiled
      // exposure/curation fields.
      setName('cloned');
      (byTestId('mcp-create-submit') as HTMLButtonElement).click();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(JSON.stringify(body)).not.toContain('never-copied');
      expect(body.resource[0].config.toolStyle).toBe('prefixed');
    });

    it("a null tool_style on the source clones as 'prefixed' (behavior-preserving), never 'merged'", () => {
      // Legacy sources with an unset column behave prefixed on the daemon;
      // the clone must emit the same tool-name shape as its source.
      servicesService.get.mockReturnValue(
        of({
          config: {
            exposed_services: ['billing'],
            disabled_tools: [],
            // no tool_style key at all
          },
        }) as any
      );
      cmp.pickClone({ id: 4, name: 'warehouse', label: 'Warehouse' });
      fixture.detectChanges();

      expect(cmp.toolStyle).toBe('prefixed');
      // And the prefixed consequence makes no "(shared)" claim.
      expect(consequence()).not.toContain('(shared)');

      setName('cloned_legacy');
      (byTestId('mcp-create-submit') as HTMLButtonElement).click();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body.resource[0].config.toolStyle).toBe('prefixed');
    });
  });
});
