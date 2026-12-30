import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, Routes } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { routes } from './routes';

/**
 * The addresses of version 7.8, written down before the pages were arranged
 * anew. People have bookmarks, documents and mails with them, so every one
 * keeps opening something. Add to the lists; take nothing out.
 */
const PAGES: Array<[address: string, route: string]> = [
  ['/error', 'error'],
  ['/auth/login', 'auth/login'],
  ['/auth/register', 'auth/register'],
  ['/auth/forgot-password', 'auth/forgot-password'],
  ['/auth/reset-password', 'auth/reset-password'],
  ['/auth/user-invite', 'auth/user-invite'],
  ['/auth/register-confirm', 'auth/register-confirm'],
  ['/home', 'home'],
  // Added with version 8.
  ['/home/draft', 'home/draft'],
  ['/home/live/12', 'home/live/:keyId'],
  ['/home/live/sheet/a1b2', 'home/live/sheet/:change'],
  ['/home/stop', 'home/stop'],
  ['/home/stop/12', 'home/stop/:keyId'],
  ['/home/reason', 'home/reason'],
  ['/home/show', 'home/show'],
  ['/api-security/deciders', 'api-security/deciders'],
  ['/system-settings/health', 'system-settings/health'],
  ['/ask/t0ken', 'ask/:token'],
  ['/everything', 'everything'],
  ['/everything/what-happens', 'everything/what-happens'],
  ['/license-expired', 'license-expired'],
  ['/key/t0ken', 'key/:token'],
  ['/key', 'key'],
  ['/trial-expired', 'trial-expired'],
  ['/activity', 'activity'],
  ['/alerts', 'alerts'],
  ['/agents', 'agents'],
  ['/api-connections', 'api-connections'],
  ['/api-connections/api-types', 'api-connections/api-types'],
  [
    '/api-connections/api-types/api-builder',
    'api-connections/api-types/api-builder',
  ],
  [
    '/api-connections/api-types/api-builder/create',
    'api-connections/api-types/api-builder/create',
  ],
  [
    '/api-connections/api-types/api-builder/12',
    'api-connections/api-types/api-builder/:id',
  ],
  ['/api-connections/api-types/database', 'api-connections/api-types/database'],
  [
    '/api-connections/api-types/database/create',
    'api-connections/api-types/database/create',
  ],
  [
    '/api-connections/api-types/database/12',
    'api-connections/api-types/database/:id',
  ],
  [
    '/api-connections/api-types/scripting',
    'api-connections/api-types/scripting',
  ],
  [
    '/api-connections/api-types/scripting/create',
    'api-connections/api-types/scripting/create',
  ],
  [
    '/api-connections/api-types/scripting/12',
    'api-connections/api-types/scripting/:id',
  ],
  ['/api-connections/api-types/network', 'api-connections/api-types/network'],
  [
    '/api-connections/api-types/network/create',
    'api-connections/api-types/network/create',
  ],
  [
    '/api-connections/api-types/network/12',
    'api-connections/api-types/network/:id',
  ],
  ['/api-connections/api-types/file', 'api-connections/api-types/file'],
  [
    '/api-connections/api-types/file/create',
    'api-connections/api-types/file/create',
  ],
  ['/api-connections/api-types/file/12', 'api-connections/api-types/file/:id'],
  ['/api-connections/api-types/utility', 'api-connections/api-types/utility'],
  [
    '/api-connections/api-types/utility/create',
    'api-connections/api-types/utility/create',
  ],
  [
    '/api-connections/api-types/utility/12',
    'api-connections/api-types/utility/:id',
  ],
  ['/api-connections/role-based-access', 'api-connections/role-based-access'],
  [
    '/api-connections/role-based-access/create',
    'api-connections/role-based-access/create',
  ],
  [
    '/api-connections/role-based-access/12',
    'api-connections/role-based-access/:id',
  ],
  [
    '/api-connections/role-based-access/12/scope',
    'api-connections/role-based-access/:id/scope',
  ],
  ['/api-connections/api-keys', 'api-connections/api-keys'],
  ['/api-connections/api-keys/create', 'api-connections/api-keys/create'],
  ['/api-connections/api-keys/12', 'api-connections/api-keys/:id'],
  ['/api-connections/event-scripts', 'api-connections/event-scripts'],
  [
    '/api-connections/event-scripts/create',
    'api-connections/event-scripts/create',
  ],
  [
    '/api-connections/event-scripts/orders',
    'api-connections/event-scripts/:name',
  ],
  ['/api-connections/api-docs', 'api-connections/api-docs'],
  ['/api-connections/api-docs/orders', 'api-connections/api-docs/:name'],
  ['/api-connections/data-explorer', 'api-connections/data-explorer'],
  ['/api-security', 'api-security'],
  ['/api-security/authentication', 'api-security/authentication'],
  ['/api-security/authentication/create', 'api-security/authentication/create'],
  ['/api-security/authentication/12', 'api-security/authentication/:id'],
  ['/api-security/aauth', 'api-security/aauth'],
  ['/api-security/rate-limiting', 'api-security/rate-limiting'],
  ['/api-security/rate-limiting/create', 'api-security/rate-limiting/create'],
  ['/api-security/rate-limiting/12', 'api-security/rate-limiting/:id'],
  ['/api-security/data-masking', 'api-security/data-masking'],
  ['/api-security/compliance', 'api-security/compliance'],
  ['/system-settings', 'system-settings'],
  ['/system-settings/config/system-info', 'system-settings/config/system-info'],
  [
    '/system-settings/config/server-settings',
    'system-settings/config/server-settings',
  ],
  ['/system-settings/config/cors', 'system-settings/config/cors'],
  ['/system-settings/config/cors/create', 'system-settings/config/cors/create'],
  ['/system-settings/config/cors/12', 'system-settings/config/cors/:id'],
  ['/system-settings/config/cache', 'system-settings/config/cache'],
  [
    '/system-settings/config/config-package',
    'system-settings/config/config-package',
  ],
  [
    '/system-settings/config/email-templates',
    'system-settings/config/email-templates',
  ],
  [
    '/system-settings/config/email-templates/create',
    'system-settings/config/email-templates/create',
  ],
  [
    '/system-settings/config/email-templates/12',
    'system-settings/config/email-templates/:id',
  ],
  [
    '/system-settings/config/global-lookup-keys',
    'system-settings/config/global-lookup-keys',
  ],
  ['/system-settings/config/intercom', 'system-settings/config/intercom'],
  ['/system-settings/scheduler', 'system-settings/scheduler'],
  ['/system-settings/scheduler/create', 'system-settings/scheduler/create'],
  ['/system-settings/scheduler/12', 'system-settings/scheduler/:id'],
  ['/system-settings/logs', 'system-settings/logs'],
  ['/system-settings/logs/create', 'system-settings/logs/create'],
  ['/system-settings/logs/12', 'system-settings/logs/:id'],
  ['/system-settings/reporting', 'system-settings/reporting'],
  ['/system-settings/df-platform-apis', 'system-settings/df-platform-apis'],
  [
    '/system-settings/df-platform-apis/create',
    'system-settings/df-platform-apis/create',
  ],
  [
    '/system-settings/df-platform-apis/12',
    'system-settings/df-platform-apis/:id',
  ],
  ['/admin-settings', 'admin-settings'],
  ['/admin-settings/admins', 'admin-settings/admins'],
  ['/admin-settings/admins/create', 'admin-settings/admins/create'],
  ['/admin-settings/admins/12', 'admin-settings/admins/:id'],
  ['/admin-settings/schema', 'admin-settings/schema'],
  ['/admin-settings/schema/orders', 'admin-settings/schema/:name'],
  [
    '/admin-settings/schema/orders/create',
    'admin-settings/schema/:name/create',
  ],
  [
    '/admin-settings/schema/orders/create/city',
    'admin-settings/schema/:name/create/:fieldName',
  ],
  ['/admin-settings/schema/orders/12', 'admin-settings/schema/:name/:id'],
  [
    '/admin-settings/schema/orders/12/fields/create',
    'admin-settings/schema/:name/:id/fields/create',
  ],
  [
    '/admin-settings/schema/orders/12/fields/city',
    'admin-settings/schema/:name/:id/fields/:fieldName',
  ],
  [
    '/admin-settings/schema/orders/12/relationships/create',
    'admin-settings/schema/:name/:id/relationships/create',
  ],
  [
    '/admin-settings/schema/orders/12/relationships/items_by_id',
    'admin-settings/schema/:name/:id/relationships/:relName',
  ],
  ['/admin-settings/schema-contracts', 'admin-settings/schema-contracts'],
  ['/admin-settings/users', 'admin-settings/users'],
  ['/admin-settings/users/create', 'admin-settings/users/create'],
  ['/admin-settings/users/12', 'admin-settings/users/:id'],
  ['/admin-settings/files', 'admin-settings/files'],
  ['/admin-settings/files/readme.txt', 'admin-settings/files/:entity'],
  ['/admin-settings/logs', 'admin-settings/logs'],
  ['/admin-settings/logs/view/readme.txt', 'admin-settings/logs/view/:entity'],
  ['/admin-settings/logs/readme.txt', 'admin-settings/logs/:entity'],
  ['/ai', 'ai'],
  ['/ai/setup', 'ai/setup'],
  ['/ai/connections', 'ai/connections'],
  ['/ai/connections/create', 'ai/connections/create'],
  ['/ai/connections/12', 'ai/connections/:id'],
  ['/ai/usage', 'ai/usage'],
  ['/ai/budgets', 'ai/budgets'],
  ['/ai/chat', 'ai/chat'],
  ['/ai/chat/9', 'ai/chat/:sessionId'],
  ['/ai/semantic-catalog', 'ai/semantic-catalog'],
  ['/ai/semantic-catalog/orders', 'ai/semantic-catalog/:service'],
  ['/ai/mcp', 'ai/mcp'],
  ['/ai/mcp/create', 'ai/mcp/create'],
  ['/ai/mcp/12', 'ai/mcp/:id'],
  ['/ai/chat-services', 'ai/chat-services'],
  ['/ai/chat-services/create', 'ai/chat-services/create'],
  ['/ai/chat-services/12', 'ai/chat-services/:id'],
  ['/profile', 'profile'],
];

/** Second addresses, and where they lead. */
const LEAD_ON: Array<[address: string, to: string]> = [
  // The address the administration MCP gives for a draft it has kept.
  ['/draft?id=a1b2', '/home/draft?id=a1b2'],
  ['/', '/home'],
  ['/auth', '/auth/login'],
  ['/api-builder', '/api-connections/api-types/api-builder'],
  ['/api-security/role-based-access', '/api-connections/role-based-access'],
  ['/api-security/api-keys', '/api-connections/api-keys'],
  ['/system-settings/config', '/system-settings'],
  ['/system-settings/file-logs', '/admin-settings/logs'],
  [
    '/admin-settings/schema/orders/12/fields',
    '/admin-settings/schema/orders/12/fields/create',
  ],
  [
    '/admin-settings/schema/orders/12/relationships',
    '/admin-settings/schema/orders/12/relationships/create',
  ],
  ['/admin-settings/logs/view', '/admin-settings/logs'],
];

/** Addresses with the state of a page in them. */
const WITH_STATE = [
  '/home?check=1',
  '/activity?show=refused',
  '/activity?view=changes',
  '/activity?number=0b6ecf2e-6cfb-4a0c-9d0c-6f9c4ad3f4e1',
  '/activity?address=10.0.0.4',
  '/api-connections/api-types/database/12?view=settings',
  '/api-connections/api-types/database/12?compare=orders',
  '/api-connections/api-types/database/12?delete=1',
  '/api-connections/api-keys?role=4',
  '/api-connections/api-keys/12?replace=1',
  '/api-connections/api-keys/12?stop=1',
  '/api-connections/api-keys/12?start=1',
  '/api-connections/api-keys/12?delete=1',
  '/api-connections/api-docs/orders?download=1',
  '/api-connections/data-explorer?service=orders&table=items&filter=a',
  '/api-security/aauth?tab=agents',
  '/api-security/data-masking?tab=access',
  '/api-security/data-masking?filter=real&service=orders&caller=key:4',
  '/api-security/compliance?baseline=hipaa&report=1&api=orders',
  '/system-settings/config/cors/12?delete=1',
  '/system-settings/config/cors/create?origin=https://app.example.com',
  '/ai/usage?service_id=12',
  '/ai/chat?session=9&service=4',
  '/ai/mcp/12?tab=connect',
  '/ai/mcp/12?created=1',
  '/profile?tab=password',
];

@Component({ template: '' })
class PageComponent {}

/** The same table without files to load, questions to a server or guards. */
const bare = (table: Routes): Routes =>
  table.map(({ path, pathMatch, redirectTo, children, loadComponent }) => ({
    path,
    pathMatch,
    ...(redirectTo !== undefined && { redirectTo }),
    ...(children && { children: bare(children) }),
    ...(loadComponent && { component: PageComponent }),
  }));

describe('addresses', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule.withRoutes(bare(routes))],
    });
    router = TestBed.inject(Router);
  });

  async function open(address: string) {
    await router.navigateByUrl(address);
    const parts: string[] = [];
    let at: ActivatedRouteSnapshot | null = router.routerState.snapshot.root;
    let last = at;
    for (; at; at = at.firstChild) {
      if (at.routeConfig?.path) parts.push(at.routeConfig.path);
      last = at;
    }
    return {
      url: router.url,
      route: parts.join('/'),
      shows: last.component === PageComponent,
    };
  }

  it.each(PAGES)('%s opens its page', async (address, route) => {
    expect(await open(address)).toEqual({ url: address, route, shows: true });
  });

  it.each(LEAD_ON)('%s leads on to %s', async (address, to) => {
    expect(await open(address)).toMatchObject({ url: to, shows: true });
  });

  it.each(WITH_STATE)('%s keeps what it says', async address => {
    const { url, route, shows } = await open(address);
    expect(decodeURIComponent(url)).toBe(address);
    expect(route).not.toBe('**');
    expect(shows).toBe(true);
  });

  it('says so when there is no such page', async () => {
    expect((await open('/nowhere')).route).toBe('**');
  });

  it('forgets none: every page of the table is in a list above', () => {
    const all = (table: Routes, root = ''): string[] =>
      table.flatMap(({ path, children, loadComponent }) => {
        const here = [root, path].filter(Boolean).join('/');
        return [...(loadComponent ? [here] : []), ...all(children ?? [], here)];
      });
    const known = new Set(PAGES.map(([, route]) => route));
    expect(
      all(routes).filter(route => route !== '**' && !known.has(route))
    ).toEqual([]);
  });
});
