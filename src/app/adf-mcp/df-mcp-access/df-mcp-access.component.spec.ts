/**
 * Access section + editor tests: the role list join, one-click Grant, the
 * editor's allow_writes block, table limits, and create-with-key feeding the
 * store key that Connect snippets fill.
 */
import {
  provideRealValues,
  realValues,
} from 'src/app/shared/access/real-values.fixture';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { McpContextService } from '../mcp-context.service';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { DfRealValuesService } from 'src/app/shared/access/df-real-values.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfMcpAccessApiService, McpRole } from '../mcp-access-api.service';
import { McpAgentApiService } from '../mcp-agent-api.service';
import { McpBackendService } from '../mcp-effective';
import { McpEditorStore } from '../mcp-store';
import {
  DfMcpAccessEditorComponent,
  McpAccessEditorData,
} from './df-mcp-access-editor.component';
import {
  DfMcpAccessComponent,
  buildAccessRows,
  throughRole,
} from './df-mcp-access.component';

const SERVER_ID = 15;
const backends: McpBackendService[] = [
  { id: 50, name: 'crm', label: 'CRM', kind: 'db', active: true },
  { id: 51, name: 'files', label: 'Files', kind: 'file', active: true },
];

function makeStore(rest: Record<string, any> = {}): McpEditorStore {
  const store = new McpEditorStore();
  store.init(
    {
      id: SERVER_ID,
      name: 'warehouse',
      label: 'Warehouse',
      description: '',
      isActive: true,
      type: 'mcp',
      raw: {},
    },
    { exposed_services: ['crm', 'files'], ...rest }
  );
  store.backendServices = backends;
  return store;
}

const role = (
  id: number,
  name: string,
  rows: McpRole['rows'] = []
): McpRole => ({
  id,
  name,
  isActive: true,
  rows,
});

function apiStub() {
  return {
    access: jest.fn(() => of(null)),
    roles: jest.fn(() => of([])),
    apps: jest.fn(() => of([])),
    listTables: jest.fn(() => of(['orders', 'customers'])),
    patchRoleAccess: jest.fn(() => of({})),
    createRole: jest.fn(() => of(77)),
    createAppKey: jest.fn(() => of('k3y')),
  };
}

describe('buildAccessRows', () => {
  it('lists mcp-access roles plus roles holding a server grant, granted first', () => {
    const rows = buildAccessRows(
      SERVER_ID,
      {
        service_id: SERVER_ID,
        service: 'warehouse',
        require_role_access: true,
        roles: [
          {
            role_id: 1,
            name: 'seen',
            granted: false,
            requests: 9,
            denied: 9,
            last_seen: null,
          },
          {
            role_id: 2,
            name: 'analyst',
            granted: true,
            requests: 3,
            denied: 0,
            last_seen: null,
          },
        ],
      },
      [
        role(3, 'granted_quiet', [
          { serviceId: SERVER_ID, component: '*', verbMask: 1 },
        ]),
        role(4, 'unrelated', [{ serviceId: 50, component: '*', verbMask: 1 }]),
      ],
      [{ id: 5, name: 'analyst_app', roleId: 2 }]
    );
    expect(rows.map(r => [r.name, r.granted])).toEqual([
      ['analyst', true],
      ['granted_quiet', true],
      ['seen', false],
    ]);
    expect(rows[0].keyName).toBe('analyst_app');
  });
});

describe('throughRole', () => {
  const list = [
    { by: 'key' as const, id: 1, name: 'Portal', roleIds: [2] },
    { by: 'person' as const, id: 1, name: 'Paula', roleIds: [2, 3] },
  ];

  it('names keys and people, and a stopped key as stopped', () => {
    const row = { roleId: 2, keyName: 'Portal', keyStopped: false };
    expect(throughRole(row, list)).toBe('key Portal, Paula signed in');
    expect(throughRole({ ...row, keyStopped: true }, [])).toBe(
      'key Portal (stopped)'
    );
    expect(throughRole({ ...row, keyName: null }, [])).toBe('');
  });
});

describe('DfMcpAccessComponent', () => {
  let fixture: ComponentFixture<DfMcpAccessComponent>;
  let api: ReturnType<typeof apiStub>;
  const snackbar = { openSnackBar: jest.fn() };

  beforeEach(async () => {
    api = apiStub();
    await TestBed.configureTestingModule({
      imports: [
        DfMcpAccessComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: DfMcpAccessApiService, useValue: api },
        provideRealValues(),
        { provide: DfSnackbarService, useValue: snackbar },
        {
          provide: TableReadersService,
          useValue: { sources: () => of({ keys: [], people: [], roles: [] }) },
        },
        {
          provide: McpContextService,
          useValue: {
            load: () => of({ tables: new Map([['crm', ['orders', 'staff']]]) }),
          },
        },
      ],
    }).compileComponents();
  });

  function render(store: McpEditorStore): DfMcpAccessComponent {
    fixture = TestBed.createComponent(DfMcpAccessComponent);
    fixture.componentInstance.store = store;
    fixture.componentInstance.ngOnChanges({ store: {} as any });
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('warns when require_role_access is off and grants a seen role in one click', () => {
    api.access.mockReturnValue(
      of({
        service_id: SERVER_ID,
        service: 'warehouse',
        require_role_access: false,
        roles: [
          {
            role_id: 1,
            name: 'seen',
            granted: false,
            requests: 2,
            denied: 2,
            last_seen: null,
          },
        ],
      }) as any
    );
    api.roles.mockReturnValue(of([role(1, 'seen')]) as any);
    render(makeStore());
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="mcp-access-open"]')).toBeTruthy();
    (
      el.querySelector('[data-testid="mcp-access-grant"]') as HTMLButtonElement
    ).click();
    expect(api.patchRoleAccess).toHaveBeenCalledWith(1, [
      expect.objectContaining({
        service_id: SERVER_ID,
        component: '*',
        verb_mask: 1,
      }),
    ]);
  });

  it('says what a role can do on each API through this server', () => {
    api.roles.mockReturnValue(
      of([
        role(1, 'reader', [
          { serviceId: SERVER_ID, component: '*', verbMask: 1 },
          { serviceId: 50, component: '_table/orders/*', verbMask: 31 },
        ]),
      ]) as any
    );
    const cmp = render(makeStore({ allow_writes: false }));
    expect(cmp.does[1].map(d => [d.api, d.words.key])).toEqual([
      // The role may write, the server does not let it.
      ['CRM', 'access.words.readsOne'],
      ['Files', 'access.words.none'],
    ]);
  });

  it('tells the editor when writes are off for the server', () => {
    expect(render(makeStore()).allowWrites).toBe(true);
    expect(render(makeStore({ allow_writes: false })).allowWrites).toBe(false);
  });

  it('only offers exposed services that carry an id to the editor', () => {
    const store = makeStore();
    store.backendServices = [
      ...backends,
      { name: 'noid', label: 'x', kind: 'db', active: true },
    ];
    store.cfg.exposedServices.push('noid');
    const cmp = render(store);
    expect(cmp.backends().map(b => b.name)).toEqual(['crm', 'files']);
  });
});

describe('DfMcpAccessEditorComponent', () => {
  const agentApi = {
    allowKeys: jest.fn((store: McpEditorStore) => {
      store.keysAllowed();
      return of({});
    }),
  };

  let api: ReturnType<typeof apiStub>;
  const dialogRef = { close: jest.fn() };

  async function make(data: Partial<McpAccessEditorData>, store = makeStore()) {
    api = apiStub();
    dialogRef.close.mockReset();
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
        DfMcpAccessEditorComponent,
      ],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: McpAgentApiService, useValue: agentApi },
        { provide: DfMcpAccessApiService, useValue: api },
        ...provideRealValues(),
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            store,
            mode: 'create',
            backends,
            allowWrites: true,
            roles: [],
            grantedIds: new Set<number>(),
            ...data,
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DfMcpAccessEditorComponent);
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance, store };
  }

  const row = (cmp: DfMcpAccessEditorComponent, name: string) =>
    cmp.groups.flatMap(g => g.rows).find(r => r.svc.name === name)!;

  it('creates the role with the server grant and a key, then hands the key to Connect', async () => {
    const { cmp, store, fixture } = await make({});
    expect(cmp.name).toBe('warehouse_access');
    cmp.setLevel(row(cmp, 'crm'), 'read');
    cmp.createKey = true;
    expect(cmp.summaryText).toContain('grants this MCP server');
    cmp.save();
    expect(api.createRole).toHaveBeenCalledWith(
      'warehouse_access',
      expect.any(String),
      [
        expect.objectContaining({ service_id: SERVER_ID, verb_mask: 1 }),
        expect.objectContaining({
          service_id: 50,
          component: '*',
          verb_mask: 1,
        }),
      ]
    );
    expect(api.createAppKey).toHaveBeenCalledWith('warehouse_access_app', 77);
    expect(store.createdApiKey).toBe('k3y');
    // The key works at once: the server takes keys from now on.
    expect(agentApi.allowKeys).toHaveBeenCalledWith(store);
    expect(store.savedCfg.allowApiKeyAuth).toBe(true);
    expect(store.dirty()).toBe(false);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="mcp-access-key"]')
        .textContent
    ).toContain('k3y');
    expect(dialogRef.close).not.toHaveBeenCalled(); // key screen first
  });

  it('knows when closing would lose something', async () => {
    const { cmp } = await make({ readAll: true });
    expect(cmp.unsaved).toBe(false);
    cmp.setLevel(row(cmp, 'crm'), 'none');
    expect(cmp.unsaved).toBe(true);
    cmp.setLevel(row(cmp, 'crm'), 'read');
    expect(cmp.unsaved).toBe(false);
    cmp.name = 'Readers';
    expect(cmp.unsaved).toBe(true);
  });

  it('blocks read-write when the server blocks writes', async () => {
    const { cmp, fixture } = await make({ allowWrites: false });
    cmp.setLevel(row(cmp, 'crm'), 'rw');
    expect(cmp.levels[50]).toBe('none');
    fixture.detectChanges();
    const rw = fixture.nativeElement.querySelector(
      '[data-backend="crm"] [data-level="rw"] button'
    ) as HTMLButtonElement;
    expect(rw.disabled).toBe(true);
  });

  it('limits a database to ticked tables, loading the table list lazily', async () => {
    const { cmp } = await make({});
    const crm = row(cmp, 'crm');
    cmp.setLevel(crm, 'read');
    cmp.toggleExpanded(crm);
    expect(api.listTables).toHaveBeenCalledWith('crm');
    cmp.toggleTable(crm, 'orders');
    expect(cmp.limitLabel(crm)).toBe('1 of 2 tables');
    expect(cmp.summaryText).toContain('read on 1 API');
    expect(cmp.summaryText).toContain('table listing');
    cmp.save();
    expect((api.createRole.mock.calls[0] as unknown[])[2]).toEqual([
      expect.objectContaining({ service_id: SERVER_ID, component: '*' }),
      expect.objectContaining({
        service_id: 50,
        component: '_table/orders/*',
        verb_mask: 1,
      }),
      expect.objectContaining({
        service_id: 50,
        component: '_table/',
        verb_mask: 1,
      }),
      expect.objectContaining({ component: '_schema/orders/*', verb_mask: 1 }),
      expect.objectContaining({ component: '_spec', verb_mask: 1 }),
    ]);
  });

  it('masks a new role before it gets a key, unless real values were chosen', async () => {
    const values = realValues([], { present: true, canSet: true });
    const { cmp, fixture } = await make({ values });
    const service = TestBed.inject(DfRealValuesService);
    const mask = service.maskRole as jest.Mock;
    mask.mockReturnValue(of({}));
    expect(cmp.values).toBe('masked');
    cmp.setLevel(row(cmp, 'crm'), 'read');
    cmp.createKey = true;
    cmp.save();
    expect(mask).toHaveBeenCalledWith(77);
    expect(mask.mock.invocationCallOrder[0]).toBeLessThan(
      api.createAppKey.mock.invocationCallOrder[0]
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('not shown again');
  });

  it('makes no key for a role that could not be masked, and says so', async () => {
    const values = realValues([], { present: true, canSet: true });
    const { cmp, fixture } = await make({ values });
    const service = TestBed.inject(DfRealValuesService);
    (service.maskRole as jest.Mock).mockReturnValue(throwError(() => 'no'));
    cmp.createKey = true;
    cmp.save();
    fixture.detectChanges();
    expect(api.createAppKey).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'It could not be covered, so it has no key yet.'
    );
  });

  it('edit mode patches only the diff and closes on save', async () => {
    const r = role(3, 'analyst', [
      { id: 1, serviceId: SERVER_ID, component: '*', verbMask: 1 },
      { id: 2, serviceId: 50, component: '*', verbMask: 1 },
    ]);
    const { cmp } = await make({ mode: 'edit', role: r, roles: [r] });
    expect(cmp.levels[50]).toBe('read');
    expect(cmp.canSave).toBe(false);
    cmp.setLevel(row(cmp, 'crm'), 'none');
    cmp.save();
    expect(api.patchRoleAccess).toHaveBeenCalledWith(3, [
      { id: 2, role_id: null },
    ]);
    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });

  it('add mode locks rows until a role is picked and hides granted roles', async () => {
    const roles = [role(1, 'granted'), role(2, 'free')];
    const { cmp } = await make({
      mode: 'add',
      roles,
      grantedIds: new Set([1]),
    });
    expect(cmp.addableRoles.map(r => r.name)).toEqual(['free']);
    expect(cmp.canSave).toBe(false);
    cmp.setLevel(row(cmp, 'crm'), 'read');
    expect(cmp.levels[50]).toBe('none');
    cmp.onRolePicked(2);
    expect(cmp.canSave).toBe(true); // the server grant alone is a change
  });
});
