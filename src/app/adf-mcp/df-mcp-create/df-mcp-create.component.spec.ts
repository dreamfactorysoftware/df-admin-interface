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
import { McpAgentApiService } from '../mcp-agent-api.service';
import { McpContextService } from '../mcp-context.service';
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
  };
  const agentApi = {
    maskingOn: jest.fn(() => of(false)),
    tables: jest.fn((apis: string[]) =>
      of(new Map(apis.map(api => [api, ['invoices', 'people']])))
    ),
  };
  const contexts = {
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

  beforeEach(async () => {
    jest.clearAllMocks();
    serviceTypeService.getAll.mockReturnValue(of({ resource: TYPE_ROWS }));
    servicesService.getAll.mockReturnValue(of({ resource: SERVICE_ROWS }));
    servicesService.create.mockReturnValue(of({ resource: [{ id: 9 }] }));
    accessApi.patchRoleAccess.mockReturnValue(of({}));
    delete route['snapshot'];
    await TestBed.configureTestingModule({
      imports: [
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
        { provide: McpAgentApiService, useValue: agentApi },
        { provide: McpContextService, useValue: contexts },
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
      // dbs, 3 file, 5 global (+6 aggregators inside the total).
      expect(b.dbTools).toBe(9);
      expect(b.fileTools).toBe(3);
      expect(b.globalTools).toBe(5);
      expect(b.total).toBe(22);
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
      expect(b.total).toBe(32);
      expect(consequence()).toBe(
        `Agents will get ${b.total} tools: ${b.dbTools} database (shared) ` +
          `· ${b.fileTools} file · ${b.globalTools} global.`
      );
      expect(consequence()).not.toContain('Write tools are off.');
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
      expect(cmp.name).toBe('myservice');
      expect((byTestId('mcp-create-name') as HTMLInputElement).value).toBe(
        'myservice'
      );
      expect(textOf(byTestId('mcp-create-url-preview'))).toContain(
        `${window.location.origin}/mcp/myservice`
      );

      setName('Data_Warehouse 2');
      expect(cmp.name).toBe('data_warehouse2');
      // Label auto-suggests from the name until edited.
      expect(cmp.label).toBe('Data Warehouse2');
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

  describe('read-only compilation', () => {
    it('produces exactly the write/execute keys of the selected services', () => {
      cmp.toggle('billing');
      cmp.toggle('reports');

      const expected = new Set([
        ...readOnlyKeys(billingSvc),
        ...readOnlyKeys(reportsSvc),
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
        ])
      );
    });

    it('read & write compiles an empty disabled set', () => {
      cmp.toggle('billing');
      cmp.setAccess('rw');
      expect(cmp.compiledDisabledTools().size).toBe(0);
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
                ]),
              ].sort(),
              toolStyle: 'merged',
              lazyMode: 'auto',
              allowApiKeyAuth: false,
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
    it('reads the picked APIs without personal data and gets a key', () => {
      cmp.toggle('billing');
      press('mcp-create-new-role');
      expect(cmp.newRoleName).toBe('Billing MCP reader');
      expect(textOf(byTestId('mcp-create-reach'))).toMatch(
        /^Claude can read 1 table with \d+ tools\. It cannot change anything\.$/
      );
      submit();
      const body = (servicesService.create as jest.Mock).mock.calls[0][0];
      expect(body.resource[0].config.allowApiKeyAuth).toBe(true);
      const [name, , rows] = accessApi.createRole.mock.calls[0] as unknown as [
        string,
        string,
        any[],
      ];
      expect(name).toBe('Billing MCP reader');
      expect(rows.map(r => [r.service_id, r.component, r.verb_mask])).toEqual([
        [1, '_table/', 1],
        [1, '_table/invoices/*', 1],
        [1, '_schema/invoices/*', 1],
        [1, '_spec', 1],
        [9, '*', 1],
      ]);
      expect(accessApi.createAppKey).toHaveBeenCalledWith(name, 77);
    });

    it('says which personal data it reads when nothing is left out', () => {
      cmp.toggle('billing');
      fixture.detectChanges();
      // Nobody chosen: an administrator reads all of it.
      expect(byTestId('mcp-personal')).toBeTruthy();
      press('mcp-create-new-role');
      expect(byTestId('mcp-personal')).toBeNull();
      press('mcp-create-leave-personal');
      expect(textOf(byTestId('mcp-personal'))).toContain(
        'people holds personal data (email), readable in full.'
      );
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
        new Set(readOnlyKeys(billingSvc))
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
