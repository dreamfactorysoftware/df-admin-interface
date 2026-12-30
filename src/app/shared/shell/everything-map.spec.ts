import { routes } from 'src/app/routes';
import { Nav } from '../types/nav';
import { ROUTES } from '../types/routes';
import {
  accessibleRoutes,
  transformRoutes,
  withoutRoute,
} from '../utilities/route';
import {
  OLD_OVERVIEWS,
  SECTIONS,
  isWithin,
  navPages,
  navSections,
} from './everything-map';

/** Groups and second addresses: never a page of their own in the list. */
const NOT_LISTED = new Set([
  ...SECTIONS.map(section => section.path),
  '/ai',
  '/system-settings/config',
  '/api-builder',
  '/agents',
  '/api-security/role-based-access',
  '/api-security/api-keys',
  '/admin-settings/logs',
]);
const all = (nav: readonly Nav[]): string[] =>
  nav.flatMap(entry => [entry.path, ...all(entry.subRoutes ?? [])]);
const listed = (nav: readonly Nav[]) =>
  navPages(navSections(nav)).map(page => page.path);

describe('navSections', () => {
  it('opens the servers in the list of agents, for those who may', () => {
    const pages = navPages(navSections(transformRoutes(routes)));
    expect(pages.find(e => e.path === '/ai/mcp')?.linkPath).toBe('/agents');
    expect(pages.some(e => e.path === '/agents')).toBe(false);
    const less = navPages(
      navSections(withoutRoute(transformRoutes(routes), ROUTES.AGENTS))
    );
    expect(less.find(e => e.path === '/ai/mcp')?.linkPath).toBeUndefined();
  });

  it('puts every page of the route table into a group, the menu words apart', () => {
    const groups = navSections(transformRoutes(routes));
    expect(groups.map(e => e.path)).toEqual([
      '/home',
      '/activity',
      ...SECTIONS.map(({ path }) => path),
    ]);
    // Named here, not only kept by its address.
    const named = new Set(SECTIONS.flatMap(({ pages }) => pages));
    expect(
      listed(transformRoutes(routes)).filter(
        path =>
          !named.has(path) &&
          // The kinds of APIs belong to their list.
          !path.startsWith('/api-connections/api-types/')
      )
    ).toEqual(['/home', '/activity']);
  });

  it('names no page twice, and each old overview has a group', () => {
    const named = SECTIONS.flatMap(({ pages }) => pages);
    expect(new Set(named).size).toBe(named.length);
    for (const [, group] of OLD_OVERVIEWS) {
      expect(SECTIONS.some(({ id }) => id === group)).toBe(true);
    }
  });

  it.each([
    ['everything', undefined],
    ['no tab', []],
    ['keys and roles', ['apps', 'roles']],
    ['config', ['config']],
    ['one section only', ['limits']],
    [
      'many',
      ['users', 'services', 'apidocs', 'schema/data', 'files', 'scripts'],
    ],
  ])('only moves pages: %s', (_, tabs) => {
    const allowed = tabs
      ? accessibleRoutes(transformRoutes(routes), tabs)
      : transformRoutes(routes);
    const pages = listed(allowed);
    expect(new Set(pages).size).toBe(pages.length);
    expect([...pages].sort()).toEqual(
      [...new Set(all(allowed))].filter(path => !NOT_LISTED.has(path)).sort()
    );
  });

  it('puts everybody who calls together', () => {
    const callers = navSections(transformRoutes(routes)).find(
      entry => entry.path === '/admin-settings'
    );
    expect(callers?.subRoutes?.map(page => page.path)).toEqual([
      '/api-connections/api-keys',
      '/api-connections/role-based-access',
      '/ai/mcp',
      '/admin-settings/users',
      '/admin-settings/admins',
      '/api-security/authentication',
      '/api-security/aauth',
    ]);
  });

  it('keeps a page it does not know in the group of its address', () => {
    const [server] = navSections([
      {
        path: '/system-settings',
        route: ROUTES.SYSTEM_SETTINGS,
        subRoutes: [
          { path: '/system-settings/brand-new', route: ROUTES.CONFIG },
        ],
      },
    ]);
    expect(server.subRoutes?.map(page => page.path)).toEqual([
      '/system-settings/brand-new',
    ]);
  });

  it('compares addresses by whole segments', () => {
    expect(isWithin('/a/schema/1', '/a/schema')).toBe(true);
    expect(isWithin('/a/schema-contracts', '/a/schema')).toBe(false);
  });
});
