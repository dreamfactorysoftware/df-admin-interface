import { ChangeDetectorRef } from '@angular/core';
import { NOTHING_MASKS } from 'src/app/shared/access/real-values';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { of } from 'rxjs';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfMcpAccessApiService } from '../mcp-access-api.service';
import { McpAgentApiService } from '../mcp-agent-api.service';
import {
  Identity,
  McpContext,
  McpContextService,
} from '../mcp-context.service';
import { McpPaidService } from '../mcp-paid.service';
import { DfMcpTryComponent } from '../df-mcp-try/df-mcp-try.component';
import { McpEditorStore } from '../mcp-store';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { McpUsage } from '../mcp-usage-view';
import { DfMcpConnectComponent } from './df-mcp-connect.component';

const MCP_URL = 'https://df.test/mcp/warehouse';

function makeStore(
  overrides: {
    exposed?: string[];
    disabled?: string[];
    allowKey?: boolean;
    created?: boolean;
  } = {}
): McpEditorStore {
  const store = new McpEditorStore();
  store.init(
    {
      id: 7,
      name: 'warehouse',
      label: 'Warehouse Analytics',
      description: '',
      isActive: true,
      type: 'mcp',
      raw: {},
    },
    {
      exposed_services: overrides.exposed ?? [],
      disabled_tools: overrides.disabled ?? [],
      tool_style: 'merged',
      allow_api_key_auth: overrides.allowKey ?? false,
      oauth_client_id: 'client-id-123',
      oauth_client_secret: 'original-secret',
      redirect_uris: [],
    }
  );
  store.backendServices = [
    { name: 'billing', label: 'Billing', kind: 'db', active: true },
    { name: 'hr', label: 'HR', kind: 'db', active: true },
  ];
  store.backendLoaded = true;
  store.created = overrides.created ?? true;
  return store;
}

describe('DfMcpConnectComponent', () => {
  let fixture: ComponentFixture<DfMcpConnectComponent>;
  const snackbar = { openSnackBar: jest.fn() };
  const lastTest = jest.fn(() => of<Date | null>(null));
  const allowKeys = jest.fn((store: McpEditorStore) => {
    store.keysAllowed();
    return of({});
  });
  const turnOnTools = jest.fn((store: McpEditorStore, tools: string[]) => {
    store.toolsTurnedOn(tools);
    return of({});
  });
  const call = jest.fn(() =>
    of({
      state: 'ok',
      status: 200,
      ms: 5,
      bytes: 90,
      text: '{"resource":[{"id":1,"ssn":"xxx-xx-3307"}]}',
      fact: '',
      masked: [{ service: 'hr', table: 'staff', fields: ['ssn'] }],
    })
  );
  const setRoleChoice = jest.fn((store: McpEditorStore, on: boolean) => {
    store.roleChoiceSet(on);
    return of({});
  });
  const usage = jest.fn(() => of<McpUsage | null>(null));
  const startKeys = jest.fn(() => of<string[]>([]));
  const rights = jest.fn(() => of<object>({ people: [] }));
  const accessApi = {
    giveRole: jest.fn(() => of({})),
    access: jest.fn(() => of(null)),
    createAppKey: jest.fn(() => of('new-key-12345')),
  };
  /** Names of the APIs that send a bill for each use. */
  let billed: string[] = [];
  const paid = {
    whenKnown: () => of(true),
    known: () => true,
    costs: ({ name }: { name: string }) => billed.includes(name),
    asksFirst: ({ name }: { name: string }) =>
      billed.includes(name) && !paid.agree.mock.calls.length,
    agree: jest.fn(),
  };
  let context: McpContext;

  beforeEach(async () => {
    jest.clearAllMocks();
    usage.mockReturnValue(of(null));
    billed = [];
    context = {
      callers: [],
      access: null,
      identities: [],
      tables: new Map(),
      personal: [],
      values: null,
    };
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
    (global as any).fetch = jest.fn(() => Promise.resolve({ status: 401 }));
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        DfMcpConnectComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: DfSnackbarService, useValue: snackbar },
        {
          provide: McpAgentApiService,
          useValue: {
            clientUsage: usage,
            startKeys,
            lastTest,
            allowKeys,
            turnOnTools,
            call,
            setRoleChoice,
          },
        },
        { provide: DfMcpAccessApiService, useValue: accessApi },
        { provide: McpPaidService, useValue: paid },
        { provide: DfMayOpenService, useValue: { mayOpen: () => true } },
        { provide: TableReadersService, useValue: { rights } },
        {
          provide: McpContextService,
          useValue: { load: () => of(context) },
        },
      ],
    }).compileComponents();
  });

  function create(store: McpEditorStore): DfMcpConnectComponent {
    fixture = TestBed.createComponent(DfMcpConnectComponent);
    fixture.componentInstance.store = store;
    fixture.componentInstance.mcpUrl = MCP_URL;
    fixture.componentInstance.ngOnChanges({});
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  function openByHand(): void {
    (
      byTestId('mcp-oauth-card')!.querySelector('button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
  }

  /** What the confirmation is answered with. */
  function answer(yes: boolean): void {
    const dialog = fixture.debugElement.injector.get(MatDialog);
    jest
      .spyOn(dialog, 'open')
      .mockReturnValue({ afterClosed: () => of(yes) } as never);
  }

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function byTestId(id: string): HTMLElement | null {
    return el().querySelector(`[data-testid="${id}"]`);
  }

  describe('who signs in', () => {
    const person = (id: number, name: string, roleIds: number[]) => ({
      id,
      name,
      active: true,
      roleIds,
    });

    beforeEach(() => {
      context.identities = [
        {
          id: 'key-4',
          roleId: 2,
          name: 'reader',
          keyId: 4,
          keyName: 'App',
          apiKey: 'k',
          rows: [],
        },
      ];
      rights.mockReturnValue(
        of({ people: [person(1, 'Paula', [2]), person(2, 'Tom', [])] })
      );
    });

    it('names those with the role before the address is copied', () => {
      create(makeStore({ exposed: ['billing'] }));
      const said = byTestId('mcp-sign-in')!;
      expect(said.textContent).toContain('Paula can sign in with this role.');
      expect(
        said.compareDocumentPosition(byTestId('mcp-client-panel')!) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it('says nothing about signing in where only a key connects', () => {
      const cmp = create(makeStore({ exposed: ['billing'], allowKey: true }));
      cmp.selectClient('claude-desktop');
      fixture.detectChanges();
      expect(cmp.keyMode).toBe(true);
      expect(byTestId('mcp-sign-in')).toBeNull();
    });

    it('gives the role to a person for the key of the role', () => {
      const cmp = create(makeStore({ exposed: ['billing'] }));
      expect(cmp.signIn?.others.map(p => p.name)).toEqual(['Tom']);
      cmp.giveRole(cmp.signIn!.others[0]);
      expect(accessApi.giveRole).toHaveBeenCalledWith(2, 2, 4);
      expect(rights).toHaveBeenLastCalledWith(true);
    });

    it('says nothing about it where a key is used', () => {
      const cmp = create(makeStore({ allowKey: true }));
      cmp.selectClient('claude-code');
      cmp.setAuthVariant('apikey');
      fixture.detectChanges();
      expect(byTestId('mcp-sign-in')).toBeNull();
    });

    it('tries a call as the one that was picked', () => {
      const cmp = create(makeStore({ exposed: ['billing'] }));
      const dialog = fixture.debugElement.injector.get(MatDialog);
      const open = jest
        .spyOn(dialog, 'open')
        .mockReturnValue({ afterClosed: () => of(undefined) } as never);
      cmp.setWho('admin');
      cmp.tryCall('get_tables');
      expect((open.mock.calls[0][1] as any).data.as).toBe('admin');
    });
  });

  describe('API key card', () => {
    it('shows the off-state hint when allowApiKeyAuth is off', () => {
      create(makeStore({ allowKey: false }));
      const card = byTestId('mcp-apikey-card');
      expect(card!.textContent).toContain('Off');
      expect(card!.textContent).toContain('Allow API keys');
    });

    it('shows the hygiene copy when allowApiKeyAuth is on', () => {
      create(makeStore({ allowKey: true }));
      const card = byTestId('mcp-apikey-card');
      expect((card!.textContent ?? '').replace(/\s+/g, ' ')).toContain(
        'The URL plus any valid key grants access. Treat the pair like a password.'
      );
    });
  });

  describe('snippet auth-awareness', () => {
    it('never mentions the API-key header anywhere when the flag is off', () => {
      const cmp = create(makeStore({ allowKey: false }));
      for (const client of [
        'claude',
        'claude-code',
        'cursor',
        'vscode',
        'chatgpt',
        'json',
      ] as const) {
        cmp.selectClient(client);
        fixture.detectChanges();
        expect(el().textContent).not.toContain('X-DreamFactory-API-Key');
        expect(el().textContent).not.toContain('YOUR_API_KEY');
      }
    });

    it('shows the sub-toggle and the header variant only in API-key mode when the flag is on', () => {
      const cmp = create(makeStore({ allowKey: true }));
      cmp.selectClient('claude-code');
      fixture.detectChanges();
      // Toggle visible, OAuth variant default: no key header yet.
      expect(el().textContent).toContain('Connect with:');
      expect(el().textContent).not.toContain('X-DreamFactory-API-Key');
      cmp.setAuthVariant('apikey');
      fixture.detectChanges();
      const panel = byTestId('mcp-client-panel');
      expect(panel!.textContent).toContain(
        '--header "X-DreamFactory-API-Key: YOUR_API_KEY"'
      );
    });

    it('placeholders are YOUR_API_KEY, never a session token', () => {
      const cmp = create(makeStore({ allowKey: true }));
      cmp.selectClient('json');
      cmp.setAuthVariant('apikey');
      fixture.detectChanges();
      const panel = byTestId('mcp-client-panel');
      expect(panel!.textContent).toContain('YOUR_API_KEY');
      expect(panel!.textContent).not.toContain('session_token');
    });

    it('fills a key just created from the Access section instead of the placeholder', () => {
      const store = makeStore({ allowKey: true });
      store.createdApiKey = 'abc123key';
      const cmp = create(store);
      cmp.selectClient('claude-code');
      cmp.setAuthVariant('apikey');
      fixture.detectChanges();
      const panel = byTestId('mcp-client-panel');
      expect(cmp.snippet.text).toContain(
        '--header "X-DreamFactory-API-Key: abc123key"'
      );
      expect(panel!.textContent).not.toContain('YOUR_API_KEY');
      expect(panel!.textContent).not.toContain('abc123key');
      // A re-init (service switch) drops the key: never leaks across servers.
      store.init(store.service, {});
      expect(store.createdApiKey).toBeNull();
    });
  });

  describe('regenerate secret', () => {
    it('confirms, writes 64 hex chars into the draft and marks the store dirty', () => {
      const store = makeStore();
      create(store);
      answer(true);
      openByHand();
      expect(store.dirty()).toBe(false);
      (byTestId('mcp-secret-regenerate') as HTMLButtonElement).click();
      expect(store.cfg.oauthClientSecret).toMatch(/^[0-9a-f]{64}$/);
      expect(store.cfg.oauthClientSecret).not.toBe('original-secret');
      expect(store.dirty()).toBe(true);
    });

    it('does nothing when the confirm is declined', () => {
      const store = makeStore();
      create(store);
      answer(false);
      openByHand();
      (byTestId('mcp-secret-regenerate') as HTMLButtonElement).click();
      expect(store.cfg.oauthClientSecret).toBe('original-secret');
      expect(store.dirty()).toBe(false);
    });
  });

  describe('Claude redirect-URI helper', () => {
    it('appends the callback once and marks the store dirty', () => {
      const store = makeStore();
      create(store);
      openByHand();
      const btn = byTestId('mcp-add-redirect') as HTMLButtonElement;
      btn.click();
      fixture.detectChanges();
      expect(store.cfg.redirectUris).toEqual([
        'https://claude.ai/api/mcp/auth_callback',
      ]);
      expect(store.dirty()).toBe(true);
      // Second click is a no-op (button disabled, guard in code).
      fixture.componentInstance.addClaudeCallback();
      expect(store.cfg.redirectUris).toHaveLength(1);
    });
  });

  describe('probe (truthful indicator)', () => {
    // The second question goes out after the first has failed.
    const settled = () => new Promise(done => setTimeout(done));
    const light = () =>
      byTestId('mcp-probe-chip')!
        .querySelector('.port')!
        .getAttribute('data-st');

    it('claims auth enforced only on a 401 challenge', async () => {
      (global as any).fetch = jest.fn(() => Promise.resolve({ status: 401 }));
      create(makeStore());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(byTestId('mcp-probe-chip')!.textContent).toContain(
        'Reachable, asks for a sign-in or a key'
      );
      expect(light()).toBe('ok');
    });

    it('treats 403 as an auth challenge too', async () => {
      (global as any).fetch = jest.fn(() => Promise.resolve({ status: 403 }));
      create(makeStore());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(byTestId('mcp-probe-chip')!.textContent).toContain(
        'Reachable, asks for a sign-in or a key'
      );
    });

    it('makes no auth claim on any other HTTP response', async () => {
      for (const status of [200, 400, 405]) {
        (global as any).fetch = jest.fn(() => Promise.resolve({ status }));
        create(makeStore());
        await fixture.whenStable();
        fixture.detectChanges();
        expect(byTestId('mcp-probe-chip')!.textContent!.trim()).toBe(
          'Reachable, but it did not ask for sign-in'
        );
        expect(light()).toBe('warn');
      }
    });

    it('says no more than it knows of an address it may not read', async () => {
      (global as any).fetch = jest.fn((_: string, init: RequestInit) =>
        init.mode === 'no-cors'
          ? Promise.resolve({ status: 0 })
          : Promise.reject(new Error('cors'))
      );
      create(makeStore());
      await settled();
      fixture.detectChanges();
      expect(byTestId('mcp-probe-chip')!.textContent!.trim()).toBe('Reachable');
      expect(light()).toBe('idle');
    });

    it('says so on network failure', async () => {
      (global as any).fetch = jest.fn(() => Promise.reject(new Error('down')));
      create(makeStore());
      await settled();
      fixture.detectChanges();
      expect(byTestId('mcp-probe-chip')!.textContent!.trim()).toBe(
        'This browser cannot reach the endpoint'
      );
    });
  });

  describe('zero-tools banner', () => {
    const ALL_GLOBALS = [
      'discover_services',
      'request_access',
      'list_apis',
      'search',
      'fetch',
    ];

    it('warns at the top of Connect when the server serves no tools', () => {
      create(makeStore({ exposed: [], disabled: ALL_GLOBALS }));
      const banner = byTestId('mcp-connect-zero-banner');
      expect(banner).toBeTruthy();
      expect(banner!.textContent).toContain(
        'This server serves no tools. Agents can connect but can call nothing.'
      );
      expect(banner!.textContent).toContain('Expose services in Tools.');
    });

    it('its link switches to the Tools tab via goToTab', () => {
      const cmp = create(makeStore({ exposed: [], disabled: ALL_GLOBALS }));
      const emitted = jest.fn();
      cmp.goToTab.subscribe(emitted);
      (byTestId('mcp-connect-zero-link') as HTMLButtonElement).click();
      expect(emitted).toHaveBeenCalledWith('tools');
    });

    it('does not render when any tool is served', () => {
      create(makeStore({ exposed: [] })); // globals still on: 5 tools
      expect(byTestId('mcp-connect-zero-banner')).toBeNull();
    });
  });

  describe('redirect URI prompt', () => {
    it('shows for ChatGPT only; Claude registers its own', () => {
      const cmp = create(makeStore());
      expect(cmp.selectedClient).toBe('claude');
      expect(byTestId('mcp-redirect-jump-prompt')).toBeNull();
      cmp.selectClient('chatgpt');
      fixture.detectChanges();
      expect(byTestId('mcp-redirect-jump-prompt')).toBeTruthy();
      cmp.selectClient('cursor');
      fixture.detectChanges();
      expect(byTestId('mcp-redirect-jump-prompt')).toBeNull();
    });
  });

  it('turns on for ChatGPT what only ChatGPT asks for', () => {
    const store = makeStore();
    const cmp = create(store);
    const offer = () => byTestId('mcp-chatgpt-tools');
    cmp.selectClient('chatgpt');
    fixture.detectChanges();
    expect(offer()).toBeNull();
    for (const cfg of [store.cfg, store.savedCfg]) {
      cfg.disabledTools.add('search').add('fetch').add('request_access');
    }
    fixture.detectChanges();
    offer()!.click();
    fixture.detectChanges();
    expect(offer()).toBeNull();
    expect([...store.savedCfg.disabledTools]).toEqual(['request_access']);
    store.cfg.disabledTools.add('search');
    cmp.selectClient('claude');
    fixture.detectChanges();
    expect(offer()).toBeNull();
  });

  it('the generic JSON is valid JSON; the legacy alias stands beside it', () => {
    const cmp = create(makeStore());
    cmp.selectClient('json');
    fixture.detectChanges();
    expect(JSON.parse(cmp.genericSnippet)).toEqual({
      mcpServers: { warehouse: { type: 'http', url: MCP_URL } },
    });
    expect(byTestId('mcp-client-panel')!.textContent).toContain(
      'Legacy alias (same server): https://df.test/api/v2/warehouse/_mcp'
    );
  });

  describe('what the client can do, and the one thing to copy', () => {
    const TABLES = new Map([
      ['billing', ['invoices', 'people']],
      ['hr', ['staff']],
    ]);
    const identity = (extra: Partial<Identity>): Identity => ({
      id: 'role-1',
      roleId: 1,
      name: 'Reader',
      keyId: null,
      keyName: '',
      apiKey: '',
      rows: [
        {
          service: 'billing',
          component: '*',
          verbMask: 1,
          requestorMask: 3,
        },
      ],
      ...extra,
    });
    const withKey = identity({
      id: 'key-5',
      keyId: 5,
      keyName: 'Portal',
      apiKey: 'abcdef123456',
    });

    it('says it for the role, per API, and with the personal data', () => {
      context = {
        ...context,
        tables: TABLES,
        identities: [identity({})],
        personal: [{ api: 'billing', table: 'people', columns: ['email'] }],
        values: NOTHING_MASKS,
      };
      create(makeStore({ exposed: ['billing', 'hr'] }));
      expect(byTestId('mcp-reach')!.textContent?.trim()).toMatch(
        /^claude\.ai can read 2 tables\. It cannot change anything\. (en\.)?mcpClient\.goes\.to$/
      );
      const apis = el().querySelectorAll('.mcp-reach-apis li');
      expect(apis[0].textContent).toContain('access.words.readsAll');
      expect(apis[1].textContent).toContain('access.words.none');
      expect(byTestId('mcp-personal')!.textContent).toContain(
        'billing.people holds personal data (email). claude.ai gets the real values'
      );
    });

    it('copies the real key and shows it as dots', async () => {
      context = { ...context, tables: TABLES, identities: [withKey] };
      const cmp = create(makeStore({ exposed: ['billing'], allowKey: true }));
      cmp.selectClient('claude-code');
      fixture.detectChanges();
      expect(byTestId('mcp-client-panel')!.textContent).not.toContain(
        withKey.apiKey
      );
      const writeText = jest.fn(() => Promise.resolve());
      Object.assign(navigator, { clipboard: { writeText } });
      (byTestId('mcp-copy-snippet') as HTMLButtonElement).click();
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining(`X-DreamFactory-API-Key: ${withKey.apiKey}`)
      );
    });

    it('offers to create the key a role does not have yet', () => {
      context = { ...context, tables: TABLES, identities: [identity({})] };
      const cmp = create(makeStore({ exposed: ['billing'], allowKey: true }));
      cmp.selectClient('cursor');
      cmp.setAuthVariant('apikey');
      fixture.detectChanges();
      expect(byTestId('mcp-copy-snippet')).toBeNull();
      (byTestId('mcp-create-key') as HTMLButtonElement).click();
      expect(accessApi.createAppKey).toHaveBeenCalledWith(
        'Warehouse Analytics, Reader',
        1
      );
    });
  });

  describe('a key that is stopped', () => {
    const stopped: Identity = {
      id: 'key-5',
      roleId: 1,
      name: 'Reader',
      keyId: 5,
      keyName: 'Portal',
      apiKey: '',
      stopped: true,
      rows: [],
    };

    it('says so, gives nothing to copy, and starts it', () => {
      context = { ...context, identities: [stopped] };
      const store = makeStore({ exposed: ['billing'], allowKey: true });
      store.createdApiKey = 'k-made-before';
      const cmp = create(store);
      cmp.selectClient('cursor');
      fixture.detectChanges();
      expect(byTestId('mcp-key-stopped')!.textContent).toContain('Portal');
      expect(byTestId('mcp-copy-snippet')).toBeNull();
      expect(cmp.snippet.text).not.toContain('k-made-before');
      context = {
        ...context,
        identities: [{ ...stopped, stopped: false, apiKey: 'k-5' }],
      };
      (byTestId('mcp-start-key') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(startKeys).toHaveBeenCalledWith([{ id: 5, name: 'Portal' }]);
      expect(byTestId('mcp-key-stopped')).toBeNull();
      expect(cmp.snippet.text).toContain('k-5');
      // The entry for a file that has others, or a whole new one.
      expect(cmp.snippet.text).not.toContain('mcpServers');
      (byTestId('mcp-file-new') as HTMLButtonElement).click();
      expect(JSON.parse(cmp.snippet.text).mcpServers).toBeDefined();
      cmp.selectClient('claude-desktop');
      expect(JSON.parse(cmp.snippet.text).mcpServers).toBeDefined();
    });
  });

  describe('the first call', () => {
    const calls = (requests: number) => ({
      total_requests: requests,
      by_client: requests
        ? [{ client_id: 'x', client_name: 'Claude Code', requests }]
        : [],
    });

    it('waits after a copy and turns green when a call arrives', fakeAsync(() => {
      usage.mockReturnValue(of(calls(0)));
      const cmp = create(makeStore({ exposed: ['billing'] }));
      tick();
      const live = () => {
        fixture.detectChanges();
        return byTestId('mcp-live')!;
      };
      expect(live().dataset['state']).toBe('none');
      // Nothing is expected yet, so nothing is asked again.
      tick(10_000);
      expect(usage).toHaveBeenCalledTimes(1);

      cmp.copyEndpointUrl();
      expect(live().textContent).toContain(
        'Waiting for the first call from claude.ai.'
      );
      // The text for another client was never copied.
      cmp.selectClient('cursor');
      expect(live().dataset['state']).toBe('none');
      cmp.selectClient('claude');
      usage.mockReturnValue(of(calls(1)));
      tick(3_000);
      expect(live().dataset['state']).toBe('works');
      expect(live().textContent).toContain('First call arrived at');
      discardPeriodicTasks();
    }));

    it('says that the own test worked while no client has called', () => {
      const at = new Date();
      at.setHours(2, 37, 0, 0);
      lastTest.mockReturnValueOnce(of(at));
      usage.mockReturnValue(of(calls(0)));
      const cmp = create(makeStore({ exposed: ['billing'] }));
      expect(cmp.live!.text).toContain(
        'A call from this admin interface worked at'
      );
    });

    it('does not take a test from this page for the call', fakeAsync(() => {
      usage.mockReturnValue(of(calls(0)));
      const store = makeStore({ exposed: ['billing'] });
      const cmp = create(store);
      tick();
      cmp.copyEndpointUrl();
      store.ownCalls = 1;
      usage.mockReturnValue(of(calls(1)));
      tick(3_000);
      expect(cmp.live!.state).toBe('waiting');
      discardPeriodicTasks();
    }));
  });

  describe('the address', () => {
    const local = 'http://127.0.0.1:8080/mcp/warehouse';

    it('names the difference once and has the text for the one who can fix it', () => {
      const cmp = create(makeStore());
      expect(byTestId('mcp-health-message')).toBeNull();
      cmp.mcpUrl = local;
      cmp.address = {
        origin: 'http://127.0.0.1:8080',
        configured: 'http://localhost',
        differs: true,
      };
      fixture.detectChanges();
      expect(byTestId('mcp-health-message')!.textContent).toContain(
        'http://localhost'
      );
      (byTestId('mcp-ask-address') as HTMLButtonElement).click();
      fixture.detectChanges();
      const text = byTestId('mcp-address-text')?.textContent;
      expect(text).toContain('APP_URL=');
      // Nobody else could open it.
      expect(text).not.toContain('APP_URL=http://127.0.0.1');
    });

    it('begins with a client that can open it', () => {
      const cmp = create(makeStore());
      expect(cmp.selectedClient).toBe('claude');
      cmp.mcpUrl = local;
      expect(cmp.selectedClient).toBe('claude-code');
      cmp.selectClient('claude');
      fixture.detectChanges();
      expect(byTestId('mcp-needs-public')).toBeTruthy();
      (byTestId('mcp-use-local') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(cmp.selectedClient).toBe('goose');
      expect(byTestId('mcp-needs-public')).toBeNull();
    });

    it('asks where the agent runs, then which program it is', () => {
      const cmp = create(makeStore());
      const chips = () =>
        Array.from(el().querySelectorAll('[data-testid^="mcp-client-chip-"]'));
      expect(el().querySelectorAll('[data-testid^="mcp-place-"]')).toHaveLength(
        4
      );
      expect(chips()).toHaveLength(0);
      byTestId('mcp-place-program')?.click();
      fixture.detectChanges();
      expect(cmp.selectedClient).toBe('claude-code');
      expect(chips()).toHaveLength(5);
      byTestId('mcp-place-network')?.click();
      fixture.detectChanges();
      expect(cmp.selectedClient).toBe('goose');
      expect(chips()).toHaveLength(1);
    });

    it('sets goose up with a key', () => {
      const cmp = create(makeStore({ allowKey: true }));
      cmp.selectClient('goose');
      fixture.detectChanges();
      expect(cmp.keyMode).toBe(true);
      expect(cmp.showAuthToggle).toBe(false);
      expect(cmp.snippet.text).toContain('    type: streamable_http');
      expect(cmp.snippet.text).toContain(`    uri: "${cmp.mcpUrl}"`);
      expect(cmp.snippet.text).toContain('X-DreamFactory-API-Key: "');
    });

    it('connects Claude Desktop with a key, through a helper', () => {
      const store = makeStore();
      const cmp = create(store);
      cmp.mcpUrl = 'http://192.168.1.20/mcp/warehouse';
      cmp.selectClient('claude-desktop');
      fixture.detectChanges();
      expect(byTestId('mcp-copy-snippet')).toBeNull();
      (byTestId('mcp-allow-keys') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(cmp.keyMode).toBe(true);
      cmp.wholeFile = true;
      const { command, args, env } = JSON.parse(cmp.snippet.text).mcpServers
        .warehouse;
      expect(command).toBe('npx');
      expect(args).toContain('http://192.168.1.20/mcp/warehouse');
      expect(args).toContain('--allow-http');
      expect(args.at(-1)).toBe('X-DreamFactory-API-Key:${DF_API_KEY}');
      expect(env).toEqual({ DF_API_KEY: 'YOUR_API_KEY' });
      expect(byTestId('mcp-desktop-notes')!.textContent).toContain(
        'unencrypted'
      );
      cmp.mcpUrl = 'https://api.example.com/mcp/warehouse';
      expect(cmp.snippet.text).not.toContain('--allow-http');
    });

    it('offers a key where the sign-in has to wait, and lets keys in', () => {
      const store = makeStore();
      const cmp = create(store);
      cmp.mcpUrl = local;
      cmp.address = {
        origin: 'http://127.0.0.1:8080',
        configured: 'http://localhost',
        differs: true,
      };
      fixture.detectChanges();
      const use = byTestId('mcp-use-key') as HTMLButtonElement;
      expect(use.textContent).toContain('Allow API keys');
      use.click();
      expect(store.savedCfg.allowApiKeyAuth).toBe(true);
      expect(cmp.keyMode).toBe(true);
      expect(cmp.signInWaits).toBe(false);
    });
  });

  describe('what the client would receive', () => {
    const reader = (extra: Partial<Identity> = {}): Identity => ({
      id: 'key-4',
      roleId: 3,
      name: 'Reader',
      keyId: 4,
      keyName: 'Reader key',
      apiKey: 'secret-key',
      rows: [
        { service: 'hr', component: '*', verbMask: 1, requestorMask: 3 },
      ] as Identity['rows'],
      ...extra,
    });
    const known = (identity: Identity) => {
      context = {
        ...context,
        identities: [identity],
        tables: new Map([['hr', ['offices', 'staff']]]),
        personal: [
          { api: 'hr', table: 'offices', columns: ['phone'] },
          { api: 'hr', table: 'staff', columns: ['ssn', 'email'] },
        ],
      };
    };

    const readOne = () => {
      byTestId('mcp-proof-read')?.click();
      fixture.detectChanges();
    };

    it('reads nothing before somebody presses', () => {
      known(reader());
      const cmp = create(makeStore({ exposed: ['hr'], allowKey: true }));
      cmp.selectClient('cursor');
      cmp.readContext(true);
      fixture.detectChanges();
      expect(call).not.toHaveBeenCalled();
      // What would be asked is in view, and nothing says it was tried.
      const offer = byTestId('mcp-proof')?.textContent ?? '';
      expect(offer).toContain('get_table_data(staff, limit 1)');
      expect(offer).not.toContain('tried');
      expect(cmp.triedTool).toBe('');
      readOne();
      expect(call).toHaveBeenCalledTimes(1);
      expect(byTestId('mcp-proof')?.textContent).toContain('tried');
      expect(cmp.triedTool).toBe('get_table_data');
    });

    it('opens the form to try a tool, as the page of the tools does', () => {
      known(reader());
      const cmp = create(makeStore({ exposed: ['hr'], allowKey: true }));
      cmp.selectClient('cursor');
      cmp.readContext(true);
      fixture.detectChanges();
      const open = jest
        .spyOn(cmp['dialog'], 'open')
        .mockReturnValue({ afterClosed: () => of(undefined) } as never);
      cmp.tryCall('get_table_data');
      expect(open).toHaveBeenCalledWith(
        DfMcpTryComponent,
        expect.objectContaining({
          data: { store: cmp.store, tool: 'get_table_data', as: cmp.who.id },
        })
      );
      // Nothing was read by the press alone.
      expect(call).not.toHaveBeenCalled();
    });

    it('says when a key ends that ends by itself', () => {
      const hour = 3_600_000;
      known(reader({ ends: new Date(Date.now() + 48 * hour) }));
      const cmp = create(makeStore({ exposed: ['hr'], allowKey: true }));
      cmp.selectClient('cursor');
      cmp.readContext(true);
      fixture.detectChanges();
      const said = () => byTestId('mcp-created-key-caption')?.textContent ?? '';
      expect(said()).toContain('keyLife.until');
      expect(said()).not.toContain('somebody stops it');
      context.identities[0].ends = new Date(Date.now() - hour);
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      expect(said()).toContain('keyLife.ended');
    });

    it('has one row on top once somebody connected, and the set-up below', () => {
      known(reader());
      const settings = { exposed: ['hr'], allowKey: true };
      const store = makeStore({ ...settings, created: false });
      const cmp = create(store);
      expect(byTestId('mcp-first')).toBeNull();
      expect(byTestId('mcp-proof')).not.toBeNull();
      cmp['noteCalls'](3);
      fixture.detectChanges();
      const first = byTestId('mcp-first')!;
      expect(first.contains(byTestId('mcp-proof'))).toBe(true);
      expect(
        first.compareDocumentPosition(byTestId('mcp-client-panel')!) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // Still only offered.
      expect(call).not.toHaveBeenCalled();
      readOne();
      // The answer stays where it is.
      cmp['noteCalls'](0);
      fixture.detectChanges();
      expect(byTestId('mcp-first')?.textContent).toContain('tried');
    });

    it('has the text to copy before the tools', () => {
      known(reader());
      const store = makeStore({ exposed: ['hr'], allowKey: true });
      create(store);
      expect(
        byTestId('mcp-client-panel')!.compareDocumentPosition(
          byTestId('mcp-reach')!
        ) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it('says of a stopped server only what it can do once it runs', () => {
      known(reader());
      const cmp = create(makeStore({ exposed: ['hr'], allowKey: true }));
      expect(byTestId('mcp-reach')?.textContent).not.toContain('Once');
      cmp.running = false;
      fixture.detectChanges();
      expect(byTestId('mcp-reach')?.textContent?.trim()).toMatch(
        /^Once it runs, claude.ai can read/
      );
      expect(byTestId('mcp-proof')).toBeNull();
    });

    it('reads the table with the most personal columns as the key', () => {
      known(reader());
      create(makeStore({ exposed: ['hr'], allowKey: true }));
      readOne();
      expect(call).toHaveBeenCalledWith(
        'warehouse',
        'get_table_data',
        { table_name: 'staff', limit: 1 },
        { keyId: 4, apiKey: 'secret-key' },
        true
      );
      const lines = byTestId('mcp-proof-rows')?.textContent ?? '';
      // What matters most is in view first.
      expect(lines.indexOf('ssn')).toBeLessThan(lines.indexOf('id'));
      expect(lines).toContain('"xxx-xx-3307",covered');
      expect(byTestId('mcp-proof-masked')?.textContent?.trim()).toBe(
        'Covered: ssn.'
      );
    });

    it('shows nothing it cannot run', () => {
      known(reader({ keyId: null, apiKey: '', id: 'role-3' }));
      create(makeStore({ exposed: ['hr'], allowKey: true }));
      expect(call).not.toHaveBeenCalled();
      expect(byTestId('mcp-proof')).toBeNull();
    });

    it('lets administrators take the role where the server can ask', () => {
      known(reader());
      const store = makeStore({ exposed: ['hr'] });
      create(store);
      expect(byTestId('mcp-role-choice')).toBeNull();

      store.savedCfg.rest['signInRoleChoice'] = false;
      fixture.detectChanges();
      byTestId('mcp-role-choice')?.click();
      expect(setRoleChoice).toHaveBeenCalledWith(store, true);
      fixture.detectChanges();
      expect(byTestId('mcp-role-choice')?.textContent).toContain('Do not ask');
    });

    describe('from a database that sends a bill for each use', () => {
      const button = () => byTestId('mcp-proof-read') as HTMLButtonElement;

      it('reads nothing until somebody says that the cost is known', () => {
        billed = ['hr'];
        known(reader());
        const cmp = create(makeStore({ exposed: ['hr'], allowKey: true }));
        expect(call).not.toHaveBeenCalled();
        expect(byTestId('mcp-proof-costs')?.textContent).toContain(
          'reading rows from HR can cost money'
        );
        button().click();
        expect(call).not.toHaveBeenCalled();
        // Nor for another client, or with another key.
        cmp.selectClient('cursor');
        fixture.detectChanges();
        expect(call).not.toHaveBeenCalled();
        byTestId('mcp-proof-know')?.querySelector('input')?.click();
        fixture.detectChanges();
        button().click();
        expect(paid.agree).toHaveBeenCalled();
        expect(call).toHaveBeenCalledTimes(1);
      });

      it('takes a table that costs nothing for the first look', () => {
        billed = ['hr'];
        known(reader());
        context.tables.set('billing', ['invoices']);
        context.identities[0].rows.push({
          service: 'billing',
          component: '*',
          verbMask: 1,
          requestorMask: 3,
        });
        create(makeStore({ exposed: ['hr', 'billing'], allowKey: true }));
        expect(byTestId('mcp-proof-costs')).toBeNull();
        readOne();
        expect(call).toHaveBeenCalledTimes(1);
        expect((call.mock.calls as any)[0][2]).toEqual({
          service: 'billing',
          table_name: 'invoices',
          limit: 1,
        });
      });

      it('lists its tables only then as well', () => {
        billed = ['hr'];
        known(reader());
        context.tables = new Map([['hr', null]]);
        context.unasked = ['hr'];
        create(makeStore({ exposed: ['hr'], allowKey: true }));
        expect(byTestId('mcp-reach')?.textContent).toContain(
          'not listed yet: asking can cost money'
        );
        byTestId('mcp-proof-know')?.querySelector('input')?.click();
        fixture.detectChanges();
        context = {
          ...context,
          tables: new Map([['hr', ['staff']]]),
          unasked: [],
        };
        button().click();
        fixture.detectChanges();
        expect(call).toHaveBeenCalledTimes(1);
      });
    });

    it('opens the form for every tool of the list, and runs none by itself', () => {
      known(reader());
      const store = makeStore({ exposed: ['hr'], allowKey: true });
      store.serverCatalog = {
        count: 2,
        bytes: 100,
        lazy: false,
        tools: [
          { name: 'delete_records', inputSchema: {} },
          { name: 'get_tables', inputSchema: {} },
        ],
      } as unknown as McpEditorStore['serverCatalog'];
      const cmp = create(store);
      const open = jest.spyOn(cmp, 'tryCall').mockImplementation();
      const press = (name: string) =>
        byTestId(`mcp-tool-${name}`)?.querySelector('button')?.click();
      press('get_tables');
      press('delete_records');
      expect(open.mock.calls).toEqual([['get_tables'], ['delete_records']]);
      expect(call).not.toHaveBeenCalled();
    });
  });
});
