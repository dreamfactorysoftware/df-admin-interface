import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { routes } from 'src/app/routes';
import { RouterTestingModule } from '@angular/router/testing';
import { navSections } from './everything-map';
import { DfMayOpenService } from './may-open.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { URLS } from '../constants/urls';
import { Nav } from '../types/nav';
import { ROUTES } from '../types/routes';
import { UserSession } from '../types/user';
import { canManageAdmins } from '../utilities/admins-access';
import {
  accessibleRoutes,
  transformRoutes,
  withoutRoute,
} from '../utilities/route';

const SERVER_SETTINGS = '/system-settings/config/server-settings';
const SYSTEM_INFO = '/system-settings/config/system-info';
const CORS = '/system-settings/config/cors';

const paths = (items: Array<Nav>): string[] =>
  items.flatMap(i => [i.path, ...(i.subRoutes ? paths(i.subRoutes) : [])]);

const session = (over: Partial<UserSession>) =>
  ({ id: 7, sessionToken: 'tok', ...over }) as UserSession;

const OLD_BACKEND = { resource: [{ name: 'admin' }, { name: 'cache' }] };
const NEW_BACKEND = {
  resource: [{ name: 'admin' }, { name: 'server_setting' }],
};

// The list is driven end to end here: real user data service, real server
// settings service, HTTP answered by the test.
describe('DfMayOpenService: Server Settings entry', () => {
  let may: DfMayOpenService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
    });
    http = TestBed.inject(HttpTestingController);
    may = TestBed.inject(DfMayOpenService);
    may.nav();
  });

  const signIn = (user: UserSession, tabs?: string[]) => {
    TestBed.inject(DfUserDataService).userData = user;
    http
      .match(r => r.url === `${URLS.ROLES}/${user.roleId}`)
      .forEach(r => r.flush({ id: user.roleId, accessibleTabs: tabs }));
  };

  /** Answers the system resource list lookup; returns how many were pending. */
  const answerSystemList = (body: object) => {
    const pending = http.match(r => r.url === URLS.SYSTEM);
    pending.forEach(r => r.flush(body));
    return pending.length;
  };

  const listed = () => may.nav();
  const navPaths = () => paths([...listed()]);

  // Pages come in their groups, so expectations go through the same step.
  // The AI Budgets and Semantic Catalog entries stay hidden until their APIs
  // answer, which no test here does, so they are never part of the expected nav.
  const built = (all: Array<Nav>) =>
    paths(
      navSections(
        withoutRoute(
          withoutRoute(all, ROUTES.AI_BUDGETS),
          ROUTES.AI_SEMANTIC_CATALOG
        )
      )
    );

  // The Admins entry follows canManageAdmins: an admin who is not root, on a
  // backend with df-compliance (isRootAdmin in the session), does not get it.
  const forUser = (all: Array<Nav>, user: UserSession) =>
    canManageAdmins(user) ? all : withoutRoute(all, ROUTES.ADMINS);

  // What develop builds for an admin: the whole route table. Server Settings
  // is the only route this feature adds, so without it the two are equal.
  const allOf = (user: UserSession, tabs?: string[]) =>
    forUser(
      user.roleId
        ? accessibleRoutes(transformRoutes(routes), tabs ?? [])
        : transformRoutes(routes),
      user
    );
  const fullNavWithoutServerSettings = (user: UserSession, tabs?: string[]) =>
    built(withoutRoute(allOf(user, tabs), ROUTES.SERVER_SETTINGS));

  const rootAdmin = session({ isSysAdmin: true, isRootAdmin: true });
  const fullAdmin = session({ isSysAdmin: true, isRootAdmin: false });
  const restricted = session({
    isSysAdmin: true,
    isRootAdmin: false,
    roleId: 5,
  });
  const plainUser = session({
    isSysAdmin: false,
    isRootAdmin: false,
    roleId: 6,
  });

  describe('on a backend without system/server_setting', () => {
    it.each([
      ['root admin', rootAdmin, undefined],
      ['full admin', fullAdmin, undefined],
      ['restricted admin with the Config tab', restricted, ['apps', 'config']],
    ])('%s: no entry, the rest of the nav is unchanged', (_, user, tabs) => {
      signIn(user, tabs);
      expect(answerSystemList(OLD_BACKEND)).toBe(1);

      expect(navPaths()).not.toContain(SERVER_SETTINGS);
      expect(navPaths()).toEqual(fullNavWithoutServerSettings(user, tabs));
      expect(navPaths()).toContain(SYSTEM_INFO);
      expect(navPaths()).toContain(CORS);
    });
  });

  describe('on a backend with system/server_setting', () => {
    it.each([
      ['root admin', rootAdmin, undefined],
      ['full admin', fullAdmin, undefined],
      ['restricted admin with the Config tab', restricted, ['apps', 'config']],
    ])('%s: the entry appears once the lookup answers', (_, user, tabs) => {
      signIn(user, tabs);
      // The nav is already built and usable before the lookup answers.
      expect(navPaths()).toEqual(fullNavWithoutServerSettings(user, tabs));

      expect(answerSystemList(NEW_BACKEND)).toBe(1);

      expect(navPaths()).toEqual(built(allOf(user, tabs)));
      expect(navPaths()).toContain(SERVER_SETTINGS);
    });
  });

  // Pins what the nav showed each kind of user before this feature, so a
  // change to the shared tab logic that alters another screen's nav fails here.
  describe('nav per user kind, unchanged by this feature', () => {
    it('signed out: only the always-allowed routes', () => {
      expect(navPaths()).toEqual(
        built(accessibleRoutes(transformRoutes(routes), []))
      );
      expect(navPaths()).toContain(SYSTEM_INFO);
      expect(navPaths()).not.toContain(CORS);
    });

    // The server refuses the pages whose tab is not ticked, so they are not
    // offered either.
    it.each([
      ['with the Config tab', ['apps', 'config']],
      ['without the Config tab', ['apps']],
    ])('restricted admin %s: the pages of the tabs', (_, tabs) => {
      signIn(restricted, tabs);
      answerSystemList(OLD_BACKEND);
      expect(navPaths()).toEqual(
        built(
          withoutRoute(
            accessibleRoutes(transformRoutes(routes), tabs),
            ROUTES.SERVER_SETTINGS
          )
        )
      );
      expect(navPaths()).toContain('/api-connections/api-keys');
      expect(navPaths()).not.toContain('/activity');
      expect(navPaths().includes(CORS)).toBe(tabs.includes('config'));
    });

    it('non-admin user: the fixed tab list, which has no Config pages', () => {
      signIn(plainUser);
      expect(navPaths()).toEqual(
        built(
          accessibleRoutes(transformRoutes(routes), [
            'apps',
            'users',
            'roles',
            'services',
            'apidocs',
            'schema/data',
            'files',
            'scripts',
            'systemInfo',
            'limits',
            'scheduler',
          ])
        )
      );
      expect(navPaths()).toContain(SYSTEM_INFO);
      expect(navPaths()).toContain('/admin-settings/users');
      expect(navPaths()).not.toContain(CORS);
      expect(navPaths()).not.toContain('/admin-settings/admins');
    });
  });
});

describe('withoutRoute', () => {
  const navs = (): Nav[] => [
    { path: '/a', route: ROUTES.HOME },
    {
      path: '/system-settings',
      route: ROUTES.SYSTEM_SETTINGS,
      subRoutes: [
        {
          path: '/system-settings/config',
          route: ROUTES.CONFIG,
          subRoutes: [
            { path: SYSTEM_INFO, route: ROUTES.SYSTEM_INFO },
            { path: SERVER_SETTINGS, route: ROUTES.SERVER_SETTINGS },
          ],
        },
      ],
    },
  ];

  it('removes the route at any depth and keeps everything else', () => {
    expect(paths(withoutRoute(navs(), ROUTES.SERVER_SETTINGS))).toEqual([
      '/a',
      '/system-settings',
      '/system-settings/config',
      SYSTEM_INFO,
    ]);
  });
});

// Admin Settings > Admins follows canManageAdmins, the same rule as the
// route guard, so the link never leads somewhere that sends the user Home.
describe('DfMayOpenService: Admins entry', () => {
  const ADMINS = '/admin-settings/admins';
  let may: DfMayOpenService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
    });
    may = TestBed.inject(DfMayOpenService);
    may.nav();
  });

  const navFor = (user: UserSession) => {
    TestBed.inject(DfUserDataService).userData = user;
    return paths([...may.nav()]);
  };

  it('root admin with df-compliance: shown', () => {
    expect(navFor(session({ isSysAdmin: true, isRootAdmin: true }))).toContain(
      ADMINS
    );
  });

  it('other admin with df-compliance: hidden', () => {
    expect(
      navFor(session({ isSysAdmin: true, isRootAdmin: false }))
    ).not.toContain(ADMINS);
  });

  it('sys admin without df-compliance (no isRootAdmin): shown', () => {
    expect(navFor(session({ isSysAdmin: true }))).toContain(ADMINS);
  });
});

// Another admin on Gold sees Admins only while the root admin allows it; the
// flag comes from the environment.
describe('DfMayOpenService: Admins entry for other admins', () => {
  const ADMINS = '/admin-settings/admins';
  let may: DfMayOpenService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
    });
    http = TestBed.inject(HttpTestingController);
    may = TestBed.inject(DfMayOpenService);
    may.nav();
    TestBed.inject(DfUserDataService).userData = session({
      isSysAdmin: true,
      isRootAdmin: false,
    });
  });

  const loadEnvironment = (adminsVisibleToNonRoot: boolean) => {
    TestBed.inject(DfSystemConfigDataService)
      .fetchEnvironmentData()
      .subscribe();
    http
      .expectOne(URLS.ENVIRONMENT)
      .flush({ platform: { adminsVisibleToNonRoot } });
  };

  it('hidden while the setting is off', () => {
    loadEnvironment(false);
    expect(paths([...may.nav()])).not.toContain(ADMINS);
  });

  it('shown once the setting is on, hidden again when it goes off', () => {
    loadEnvironment(true);
    expect(paths([...may.nav()])).toContain(ADMINS);
    loadEnvironment(false);
    expect(paths([...may.nav()])).not.toContain(ADMINS);
  });
});

describe('DfMayOpenService: addresses', () => {
  let may: DfMayOpenService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
    });
    http = TestBed.inject(HttpTestingController);
    may = TestBed.inject(DfMayOpenService);
  });

  const signIn = (user: Partial<UserSession>, tabs: string[] = []) => {
    TestBed.inject(DfUserDataService).userData = session(user);
    http
      .match(r => r.url === `${URLS.ROLES}/${user.roleId}`)
      .forEach(r => r.flush({ id: user.roleId, accessibleTabs: tabs }));
  };

  it('the semantic catalog only where its API answers', () => {
    const CATALOG = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
    signIn({ isSysAdmin: true });
    expect(may.mayOpen(CATALOG)).toBe(false);
    TestBed.inject(DfSystemConfigDataService)
      .fetchEnvironmentData()
      .subscribe();
    http.expectOne(URLS.ENVIRONMENT).flush({ platform: {} });
    http
      .match(r => r.url.includes('/system/semantic'))
      .forEach(r => r.flush({ resource: [] }));
    expect(may.mayOpen(CATALOG)).toBe(true);
  });

  it('signed out: none', () => {
    expect(may.who()).toBe('nobody');
    expect(may.mayOpen('/home')).toBe(false);
    expect(may.mayOpen('/everything')).toBe(false);
  });

  it('an admin without a role: each page, its records and its groups', () => {
    signIn({ isSysAdmin: true });
    expect(may.who()).toBe('admin');
    for (const address of [
      '/home',
      '/home/stop/4',
      '/activity?view=changes',
      '/api-connections/api-types/database/12?view=settings',
      '/api-security/api-keys',
      '/api-security/deciders',
      '/admin-settings/logs',
      '/ai',
      '/everything?find=logs',
      '/profile',
    ]) {
      expect([address, may.mayOpen(address)]).toEqual([address, true]);
    }
    expect(may.mayOpen('/system-settings/config/server-settings')).toBe(false);
    expect(may.mayOpen('/nowhere')).toBe(false);
  });

  it('an admin with a role: Rules only with keys, roles and APIs', () => {
    signIn({ isSysAdmin: true, isRootAdmin: false, roleId: 5 }, [
      'roles',
      'apps',
      'services',
    ]);
    expect(may.who()).toBe('limited');
    expect(may.mayOpen('/home')).toBe(true);
    expect(may.mayOpen('/api-connections/api-keys/4')).toBe(true);
    expect(may.mayOpen('/api-security/deciders')).toBe(false);
    expect(may.mayOpen('/activity')).toBe(false);
    expect(may.mayOpen('/system-settings/scheduler')).toBe(false);
  });

  it('an admin with fewer tabs: Everything, and no Rules', () => {
    signIn({ isSysAdmin: true, isRootAdmin: false, roleId: 5 }, ['apps']);
    expect(may.seesRules()).toBe(false);
    expect(may.mayOpen('/home')).toBe(false);
    expect(may.mayOpen('/everything')).toBe(true);
    expect(may.mayOpen('/api-connections/api-keys')).toBe(true);
    expect(may.mayOpen('/api-connections/role-based-access')).toBe(false);
  });

  it('somebody who is no admin: no Rules, no calls', () => {
    signIn({ isSysAdmin: false, roleId: 6 });
    expect(may.who()).toBe('user');
    expect(may.mayOpen('/home')).toBe(false);
    expect(may.mayOpen('/activity')).toBe(false);
    expect(may.mayOpen('/everything')).toBe(true);
    expect(may.mayOpen('/api-connections/api-keys')).toBe(true);
  });
});
