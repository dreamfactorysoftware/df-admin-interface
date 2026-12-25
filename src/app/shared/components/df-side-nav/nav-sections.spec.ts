import { routes } from 'src/app/routes';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { accessibleRoutes, transformRoutes } from '../../utilities/route';
import { SECTIONS, isWithin, navPages, navSections } from './nav-sections';

/** Groups and second addresses: never a page of their own in the list. */
const NOT_LISTED = new Set([
  ...SECTIONS.map(section => section.path),
  '/system-settings/config',
  '/api-builder',
  '/api-security/role-based-access',
  '/api-security/api-keys',
  '/admin-settings/logs',
]);
const all = (nav: readonly Nav[]): string[] =>
  nav.flatMap(entry => [entry.path, ...all(entry.subRoutes ?? [])]);
const listed = (nav: readonly Nav[]) =>
  navPages(navSections(nav)).map(page => page.path);

describe('navSections', () => {
  it('has seven entries in the order of the work', () => {
    expect(navSections(transformRoutes(routes)).map(e => e.path)).toEqual([
      '/home',
      '/activity',
      '/api-connections',
      '/admin-settings',
      '/api-security',
      '/ai',
      '/system-settings',
    ]);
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

  it('puts keys, roles, sign-in and CORS together', () => {
    const access = navSections(transformRoutes(routes)).find(
      entry => entry.path === '/admin-settings'
    );
    expect(access?.subRoutes?.map(page => page.path)).toEqual([
      '/api-connections/api-keys',
      '/api-connections/role-based-access',
      '/admin-settings/users',
      '/admin-settings/admins',
      '/api-security/authentication',
      '/api-security/aauth',
      '/system-settings/config/cors',
    ]);
  });

  it('keeps a page it does not know in the section of its address', () => {
    const [ai] = navSections([
      {
        path: '/ai',
        route: ROUTES.AI,
        subRoutes: [{ path: '/ai/brand-new', route: ROUTES.AI }],
      },
    ]);
    expect(ai.subRoutes?.map(page => page.path)).toEqual(['/ai/brand-new']);
  });

  it('compares addresses by whole segments', () => {
    expect(isWithin('/a/schema/1', '/a/schema')).toBe(true);
    expect(isWithin('/a/schema-contracts', '/a/schema')).toBe(false);
  });
});
