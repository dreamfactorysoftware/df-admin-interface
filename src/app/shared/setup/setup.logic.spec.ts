import { SetupFacts, deriveSetup } from './setup.logic';
import { ApiPort, SetupId } from './setup.types';

const access = (
  serviceId: number | null,
  verbMask = 1,
  component = '*',
  filters: unknown[] = []
) => ({ serviceId, verbMask, component, filters });

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  services: [
    { id: 1, name: 'system', type: 'system', createdById: null },
    { id: 11, name: 'claims', label: 'Claims', type: 'pgsql', createdById: 1 },
    { id: 12, name: 'score', type: 'nodejs', createdById: 1 },
  ],
  groups: {
    system: 'System',
    pgsql: 'Database',
    nodejs: 'Script',
    ai_connection: 'AI',
    ldap: 'LDAP',
  },
  roles: [],
  apps: [],
  usage: [],
  limits: [],
  masking: { mode: 'off', services: { claims: { scanned: false, masked: 0 } } },
  baselines: [{ adopted: false }],
  mcp: [],
  admins: 1,
  catalog: 0,
  channels: [],
  scripts: 0,
  tasks: 0,
  aauth: { enabled: false },
  agentCalls: 0,
  locked: [],
  ...over,
});
const none = new Set<string>();
const derive = (over: Partial<SetupFacts> = {}, dismissed = none) =>
  deriveSetup(facts(over), dismissed);
const port = (
  over: Partial<SetupFacts>,
  id: ApiPort,
  api = 'claims',
  dismissed = none
) => derive(over, dismissed).rows.find(r => r.name === api)!.ports[id];
const item = (over: Partial<SetupFacts>, id: SetupId, dismissed = none) =>
  derive(over, dismissed).items.find(i => i.id === id);

describe('deriveSetup', () => {
  it('lists the APIs people made, not the built-in services', () => {
    expect(derive().rows.map(r => r.label)).toEqual(['Claims', 'score']);
    expect(derive().rows[0].link).toBe(
      '/api-connections/api-types/database/11'
    );
  });

  it('starts an empty instance with the first API', () => {
    const state = derive({ services: [] });
    expect(state.next?.id).toBe('api');
    expect(state.next?.link.path).toBe(
      '/api-connections/api-types/database/create'
    );
  });

  it('recommends the steps in order, for the first API that needs them', () => {
    const state = derive({
      usage: [
        {
          name: 'app',
          topServices: [
            { service: 'claims', requests: 3 },
            { service: 'score', requests: 1 },
          ],
        },
      ],
      roles: [{ id: 5, roleServiceAccessByRoleId: [access(11)] }],
    });
    expect(state.next).toMatchObject({ id: 'role', api: 'score' });
    expect(state.next?.link).toEqual({
      path: '/api-connections/role-based-access/create',
      query: { service: 12 },
    });
  });

  describe('role and key', () => {
    it('needs a role before a key', () => {
      expect(port({}, 'role').state).toBe('open');
      expect(port({}, 'key')).toMatchObject({
        state: 'idle',
        idle: 'needsRole',
      });
    });

    it('counts a key only when its role reaches the API', () => {
      const roles = [{ id: 5, roleServiceAccessByRoleId: [access(11)] }];
      const apps = [{ id: 9, name: 'web', roleId: 5 }];
      expect(port({ roles, apps }, 'key').state).toBe('ok');
      expect(port({ roles, apps }, 'key', 'score').idle).toBe('needsRole');
      expect(
        port({ roles, apps: [{ ...apps[0], isActive: false }] }, 'key').state
      ).toBe('open');
    });

    it('marks a role that can change the whole API', () => {
      const wide = (row: ReturnType<typeof access>) =>
        port({ roles: [{ id: 5, roleServiceAccessByRoleId: [row] }] }, 'role')
          .warn;
      expect(wide(access(11, 31))).toBe(true);
      expect(wide(access(11, 31, '_table/*'))).toBe(true);
      expect(wide(access(null, 31))).toBe(true);
      expect(wide(access(12, 31, ''))).toBeUndefined();
      expect(wide(access(11, 1))).toBeUndefined();
      expect(wide(access(11, 31, '_table/notes'))).toBeUndefined();
      expect(wide(access(11, 31, '*', [{ name: 'region' }]))).toBeUndefined();
    });

    it('reads grants as the server does', () => {
      const role = (row: ReturnType<typeof access>, api = 'claims') =>
        port(
          { roles: [{ id: 5, roleServiceAccessByRoleId: [row] }] },
          'role',
          api
        ).state;
      // An empty path is the service root: a database only lists there, a
      // script runs there.
      expect(role(access(11, 1, ''))).toBe('open');
      expect(role(access(12, 1, ''), 'score')).toBe('ok');
      expect(role(access(null, 1, '_table/*'))).toBe('open');
      expect(role(access(null, 1, '*'))).toBe('ok');
    });

    it('ignores inactive roles', () => {
      const roles = [
        {
          id: 5,
          isActive: false,
          roleServiceAccessByRoleId: [access(11)],
        },
      ];
      expect(port({ roles }, 'role').state).toBe('open');
    });
  });

  it.each([
    [{ type: 'instance' }, 'ok'],
    [{ type: 'instance.service', serviceId: 11 }, 'ok'],
    [{ type: 'instance.each_user.service', serviceId: 11 }, 'ok'],
    [{ type: 'instance.role', roleId: 5 }, 'ok'],
    [{ type: 'instance.service', serviceId: 12 }, 'open'],
    [{ type: 'instance', isActive: false }, 'open'],
    [{ type: 'instance.role', roleId: 6 }, 'open'],
  ])('reads the limit %j as %s', (limit, state) => {
    const roles = [{ id: 5, roleServiceAccessByRoleId: [access(11)] }];
    expect(port({ limits: [limit], roles }, 'limit').state).toBe(state);
  });

  describe('masking', () => {
    const masking = (mode: string, scanned: boolean, masked: number) => ({
      masking: { mode, services: { claims: { scanned, masked } } },
    });

    it('is done only when a scan found nothing or masking is on', () => {
      expect(port(masking('off', false, 0), 'mask').state).toBe('open');
      expect(port(masking('preview', true, 4), 'mask')).toMatchObject({
        state: 'open',
        count: 4,
      });
      expect(port(masking('on', true, 4), 'mask').state).toBe('ok');
      expect(port(masking('off', true, 0), 'mask').state).toBe('ok');
    });

    it('does not apply to an API without columns', () => {
      expect(port({}, 'mask', 'score').idle).toBe('na');
    });
  });

  it('lights the MCP port of every API for a server without a list', () => {
    const mcp = (exposed: string[] | null) => [{ id: 7, name: 'mcp', exposed }];
    expect(port({ mcp: mcp(null) }, 'mcp').state).toBe('ok');
    expect(port({ mcp: mcp(['score']) }, 'mcp')).toMatchObject({
      state: 'open',
      link: { path: '/ai/mcp/7', query: { tab: 'tools' } },
    });
  });

  it('does not claim an API was never called when the list is cut off', () => {
    const three = ['a', 'b', 'c'].map(service => ({ service, requests: 9 }));
    expect(
      port({ usage: [{ name: 'app', topServices: three }] }, 'call').idle
    ).toBe('unknown');
    expect(
      port(
        {
          usage: [
            {
              name: 'admin',
              topServices: [{ service: 'claims', requests: 1 }],
            },
          ],
        },
        'call'
      ).state
    ).toBe('open');
  });

  it('leaves out what cannot be read and what the licence lacks', () => {
    expect(item({ limits: null }, 'limit')).toBeUndefined();
    const locked = item({ limits: null, locked: ['limit'] }, 'limit');
    expect(locked).toMatchObject({ locked: true, state: 'idle' });
    const total = derive().total;
    expect(derive({ limits: null, locked: ['limit'] }).total).toBe(total - 1);
  });

  it('takes "not needed" for one API or for everything', () => {
    const one = new Set(['limit:claims']);
    expect(port({}, 'limit', 'claims', one).idle).toBe('dismissed');
    expect(port({}, 'limit', 'score', one).state).toBe('open');
    expect(item({}, 'limit', one)).toMatchObject({ state: 'open', of: 1 });
    expect(item({}, 'sso', new Set(['sso']))).toMatchObject({
      state: 'idle',
      dismissed: true,
    });
  });

  it.each<[SetupId, Partial<SetupFacts>]>([
    ['admin', { admins: 2 }],
    ['catalog', { catalog: 1 }],
    ['script', { scripts: 1 }],
    ['task', { tasks: 1 }],
    ['aauth', { aauth: { enabled: true } }],
    ['baseline', { baselines: [{ adopted: false }, { adopted: true }] }],
    ['alert', { channels: [{ target: 'https://example.com/hook' }] }],
    ['ai', { services: [{ id: 3, name: 'llm', type: 'ai_connection' }] }],
    ['sso', { services: [{ id: 3, name: 'ad', type: 'ldap' }] }],
  ])('sees that %s is in place', (id, over) => {
    expect(item({}, id)?.state).toBe('open');
    expect(item(over, id)?.state).toBe('ok');
  });

  it('links an open step to the form that finishes it', () => {
    expect(item({}, 'admin')?.link.path).toBe('/admin-settings/admins/create');
    expect(item({ admins: 2 }, 'admin')?.link.path).toBe(
      '/admin-settings/admins'
    );
    expect(item({}, 'alert')?.link.path).toBe('/alerts');
  });

  it('knows when no role or key exists at all', () => {
    const apps = [{ id: 1, name: 'admin', roleId: null }];
    expect(item({ services: [], apps }, 'key')?.none).toBe(true);
    expect(item({ services: [], roles: [{ id: 1 }], apps }, 'role')?.none).toBe(
      false
    );
  });

  it('does not count the default alert channel without a target', () => {
    const channels = [{ isActive: true, target: 'not configured' }];
    expect(item({ channels }, 'alert')?.state).toBe('open');
  });
});
