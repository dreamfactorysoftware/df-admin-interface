import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import {
  Decided,
  NOTHING_DECIDED,
  withOpened,
  withUnlimited,
} from '../decisions/decisions.logic';
import { SetupFacts, deriveSetup, followedOf } from './setup.logic';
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
  masking: {
    values: realValues(),
    services: { claims: { scanned: false, masked: 0 } },
  },
  baselines: [{ adopted: false }],
  mcp: [],
  admins: 1,
  catalog: 0,
  alerts: false,
  scripts: 0,
  tasks: 0,
  aauth: { enabled: false },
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
    const masking = (
      gets: Array<'real' | 'masked'>,
      scanned: boolean,
      masked: number
    ) => ({
      masking: {
        values: realValues(
          gets.map((values, i) =>
            valuesCaller('key', i, {
              values,
              reads: [reads('claims', 'members', { ssn: values })],
            })
          )
        ),
        services: { claims: { scanned, masked } },
      },
    });

    it('is done when a scan found nothing or nobody gets real values', () => {
      expect(port(masking([], false, 0), 'mask').state).toBe('open');
      expect(port(masking(['real'], true, 4), 'mask').state).toBe('open');
      expect(port(masking(['masked'], true, 4), 'mask').state).toBe('ok');
      expect(port(masking([], true, 0), 'mask').state).toBe('ok');
    });

    it('is open as long as one caller gets real values', () => {
      const row = (gets: Array<'real' | 'masked'>) =>
        derive(masking(gets, true, 4)).rows[0];
      expect(row(['masked', 'real']).personal).toMatchObject({
        readable: 1,
        readers: 2,
        line: { state: 'real' },
      });
      expect(row(['masked', 'real']).ports.mask.state).toBe('open');
      expect(row(['masked', 'masked']).personal).toMatchObject({
        readable: 0,
        line: { state: 'masked' },
      });
      expect(row(['masked', 'masked']).ports.mask.state).toBe('ok');
    });

    /** "web" may read the members of claims, and nothing else. */
    const web = (
      gets: { ssn: 'real' | 'masked'; name: 'real' | 'masked' },
      service = 'claims',
      waiting: string[] = []
    ): Partial<SetupFacts> => ({
      roles: [
        {
          id: 5,
          roleServiceAccessByRoleId: [access(11, 1, '_table/members/*')],
        },
      ],
      apps: [{ id: 9, name: 'web', roleId: 5 }],
      masking: {
        values: realValues([
          {
            ...valuesCaller('key', 9, {
              values: gets.ssn,
              reads: [reads(service, 'members', gets)],
            }),
            waiting: waiting.map(column => ({
              service,
              table: 'members',
              column,
            })),
          },
        ]),
        services: { claims: { scanned: true, masked: 2 } },
      },
    });
    const claims = (over: Partial<SetupFacts>) => derive(over).rows[0];

    it('counts what a key gets as it is stored, and nothing once it comes masked', () => {
      const real = claims(web({ ssn: 'real', name: 'real' }));
      expect(real.ports.mask.state).toBe('open');
      expect(real.personal).toMatchObject({ undecided: 2, readable: 2 });
      const masked = claims(web({ ssn: 'masked', name: 'masked' }));
      expect(masked.ports.mask.state).toBe('ok');
      expect(masked.personal).toMatchObject({ undecided: 0, readable: 0 });
    });

    it('counts only the columns that somebody reads as they are', () => {
      const one = claims(web({ ssn: 'masked', name: 'real' }));
      expect(one.ports.mask.state).toBe('open');
      expect(one.personal?.readable).toBe(1);
    });

    it('says what is left to decide where all that is known comes masked', () => {
      const all = { ssn: 'masked', name: 'masked' } as const;
      expect(claims(web(all, 'claims', ['id'])).personal?.line).toMatchObject({
        state: 'check',
        check: 1,
      });
    });

    it('counts nothing without a key, or for one that reads another API', () => {
      const real = { ssn: 'real', name: 'real' } as const;
      const { masking } = web(real);
      const quiet = {
        masking: { ...masking!, values: realValues() },
      };
      expect(claims(quiet).personal?.undecided).toBe(0);
      expect(claims(web(real, 'other')).personal?.undecided).toBe(0);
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

  it('names every agent that reads an API, whatever it was set up as', () => {
    const roles = [
      {
        id: 3,
        isActive: true,
        roleServiceAccessByRoleId: [access(11)],
      },
    ];
    const { rows } = derive({
      roles,
      apps: [
        { id: 4, name: 'Helper', roleId: 3, description: 'For an AI agent' },
        { id: 5, name: 'Portal', roleId: 3 },
      ],
      agents: [{ id: 2, name: 'reporter', roleId: 3 }],
    });
    expect(rows[0].agents).toEqual([
      { name: 'Helper', path: '/api-connections/api-keys/4' },
      { name: 'reporter', path: '/agents' },
    ]);
  });

  it('takes only calls from outside for a first call, where they are known', () => {
    const usage = [
      { name: 'web', topServices: [{ service: 'claims', requests: 3 }] },
    ];
    expect(port({ usage, outside: [] }, 'call').state).toBe('open');
    expect(port({ usage, outside: ['claims'] }, 'call').state).toBe('ok');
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
    ['alert', { alerts: true }],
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

  it('is content with one limited key, and counts them', () => {
    const roles = [1, 2].map(id => ({
      id,
      roleServiceAccessByRoleId: [access(11)],
    }));
    const apps = [
      { id: 1, name: 'web', roleId: 1 },
      { id: 2, name: 'app', roleId: 2 },
    ];
    const limit = { type: 'instance.role', roleId: 1 };
    const state = (limits: SetupFacts['limits']) => {
      const row = derive({ roles, apps, limits } as Partial<SetupFacts>)
        .rows[0];
      return [row.limitedKeys, row.ports.limit.state];
    };
    expect(state([limit])).toEqual([1, 'ok']);
    expect(state([])).toEqual([undefined, 'open']);
    expect(state([{ ...limit, roleId: 3 }])[1]).toBe('open');
    expect(state([limit, { ...limit, roleId: 2 }])).toEqual([2, 'ok']);
    expect(state([limit, { type: 'instance' }])).toEqual([undefined, 'ok']);
  });

  it('does not ask for what somebody decided on purpose', () => {
    const by = { by: 1, byName: 'Ann' };
    const web = valuesCaller('key', 9, {
      name: 'web',
      values: 'real',
      reads: [reads('claims', 'members', { ssn: 'real' })],
    });
    const over: Partial<SetupFacts> = {
      roles: [{ id: 5, roleServiceAccessByRoleId: [access(11)] }],
      apps: [{ id: 9, name: 'web', roleId: 5 }],
      masking: {
        values: realValues([web]),
        services: { claims: { scanned: true, masked: 1 } },
      },
    };
    const row = (decided?: Decided) =>
      deriveSetup(facts(over), none, decided).rows[0];
    expect(row().ports.mask.state).toBe('open');
    expect(row().ports.limit.state).toBe('open');
    const decided = withUnlimited(
      withOpened(NOTHING_DECIDED, web, ['claims.members.ssn'], by),
      { who: 'key:9', name: 'web' },
      by
    );
    expect(row(decided).ports.mask.idle).toBe('decided');
    expect(row(decided).ports.limit.idle).toBe('decided');
    expect(row(decided).personal).toMatchObject({
      readable: 1,
      undecided: 0,
      onPurpose: ['claims.members.ssn'],
    });
  });

  it('knows when no role or key exists at all', () => {
    const apps = [{ id: 1, name: 'admin', roleId: null }];
    expect(item({ services: [], apps }, 'key')?.none).toBe(true);
    expect(item({ services: [], roles: [{ id: 1 }], apps }, 'role')?.none).toBe(
      false
    );
  });

  it('goes by the chosen baseline before the applied one', () => {
    const list = [
      { id: 'gdpr', adopted: true },
      { id: 'hipaa', chosen: true },
    ];
    expect(followedOf(list)?.id).toBe('hipaa');
    expect(followedOf(list.slice(0, 1))?.id).toBe('gdpr');
    expect(item({ baselines: list.slice(1) }, 'baseline')?.state).toBe('ok');
  });
});
