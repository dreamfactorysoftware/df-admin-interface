import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  tick,
} from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@ngneat/transloco';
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
import { McpEditorStore } from '../mcp-store';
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
  const usage = jest.fn(() => of<McpUsage | null>(null));
  const accessApi = {
    access: jest.fn(() => of(null)),
    createAppKey: jest.fn(() => of('new-key-12345')),
  };
  let context: McpContext;

  beforeEach(async () => {
    jest.clearAllMocks();
    usage.mockReturnValue(of(null));
    context = {
      callers: [],
      access: null,
      identities: [],
      tables: new Map(),
      personal: [],
      maskingOn: null,
    };
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
    (global as any).fetch = jest.fn(() => Promise.resolve({ status: 401 }));
    await TestBed.configureTestingModule({
      imports: [
        DfMcpConnectComponent,
        TranslocoTestingModule.forRoot({ langs: { en: {} } }),
      ],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: DfSnackbarService, useValue: snackbar },
        { provide: McpAgentApiService, useValue: { usage } },
        { provide: DfMcpAccessApiService, useValue: accessApi },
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

  describe('API key card', () => {
    it('shows the off-state hint when allowApiKeyAuth is off', () => {
      create(makeStore({ allowKey: false }));
      const card = byTestId('mcp-apikey-card');
      expect(card!.textContent).toContain('Off');
      expect(card!.textContent).toContain('Turn on in Settings');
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
        'Reachable — auth enforced'
      );
      expect(light()).toBe('ok');
    });

    it('treats 403 as an auth challenge too', async () => {
      (global as any).fetch = jest.fn(() => Promise.resolve({ status: 403 }));
      create(makeStore());
      await fixture.whenStable();
      fixture.detectChanges();
      expect(byTestId('mcp-probe-chip')!.textContent).toContain(
        'Reachable — auth enforced'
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

    it('says so on network failure', async () => {
      (global as any).fetch = jest.fn(() => Promise.reject(new Error('down')));
      create(makeStore());
      await fixture.whenStable();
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
        maskingOn: false,
      };
      create(makeStore({ exposed: ['billing', 'hr'] }));
      expect(byTestId('mcp-reach')!.textContent).toMatch(
        /^Claude can read 2 tables with \d+ tools\. It cannot change anything\.$/
      );
      const apis = el().querySelectorAll('.mcp-reach-apis li');
      expect(apis[0].textContent).toContain('access.words.readsAll');
      expect(apis[1].textContent).toContain('access.words.none');
      expect(byTestId('mcp-personal')!.textContent).toContain(
        'billing.people holds personal data (email), readable in full.'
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
        'Waiting for the first call from Claude.'
      );
      usage.mockReturnValue(of(calls(1)));
      tick(3_000);
      expect(live().dataset['state']).toBe('works');
      expect(live().textContent).toContain('First call arrived at');
      discardPeriodicTasks();
    }));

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
      const writeText = jest.fn(() => Promise.resolve());
      Object.assign(navigator, { clipboard: { writeText } });
      (byTestId('mcp-copy-address-request') as HTMLButtonElement).click();
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining('APP_URL=http://127.0.0.1:8080')
      );
    });

    it('begins with a client that can open it', () => {
      const cmp = create(makeStore());
      expect(cmp.selectedClient).toBe('claude');
      cmp.mcpUrl = local;
      expect(cmp.selectedClient).toBe('claude-code');
      cmp.selectClient('claude');
      fixture.detectChanges();
      expect(byTestId('mcp-needs-public')).toBeTruthy();
    });
  });
});
