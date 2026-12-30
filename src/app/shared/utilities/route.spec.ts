import { Router, Routes } from '@angular/router';
import { routes as appRoutes } from 'src/app/routes';
import { ROUTES } from '../types/routes';
import {
  accessibleRoutes,
  generateBreadcrumb,
  isLeaving,
  recordLabelFromRouteData,
  transformRoutes,
} from './route';

describe('Route Utilities', () => {
  it('should transform and filter Angular routes', () => {
    const routes: Routes = [
      { path: ROUTES.CREATE },
      { path: 'test', children: [{ path: 'child' }] },
    ];

    const result = transformRoutes(routes);

    expect(result).toEqual([
      {
        path: '/test',
        route: 'test',
        subRoutes: [{ path: '/test/child', route: 'child' }],
      },
    ]);
  });

  it('should filter and transform routes based on allowed tabs', () => {
    const navs = [
      { path: '/api-keys', route: ROUTES.API_KEYS },
      { path: '/users', route: ROUTES.USERS },
    ];

    const result = accessibleRoutes(navs, ['apps', 'users']);

    expect(result).toEqual([
      { path: '/api-keys', route: ROUTES.API_KEYS },
      { path: '/users', route: ROUTES.USERS },
    ]);
  });

  it('should generate breadcrumbs based on the current URL', () => {
    const routes: Routes = [{ path: 'test', children: [{ path: 'child' }] }];

    const result = generateBreadcrumb(routes, '/test/child');

    expect(result).toEqual([
      { label: 'test', path: 'test', translationKey: 'nav.test.header' },
      {
        label: 'child',
        translationKey: 'nav.test.child.header',
      },
    ]);
  });

  it('should keep a hyphenated dynamic segment whole', () => {
    const routes: Routes = [{ path: 'test', children: [{ path: ':name' }] }];

    const result = generateBreadcrumb(routes, '/test/my-mysql-db');

    expect(result[1]).toEqual({ label: 'my-mysql-db' });
  });

  it('should strip query params and fragments from the URL', () => {
    // The post-create MCP landing navigates to /ai/mcp/{id}?created=1; the
    // query is not part of the :id segment and must not leak into the crumb.
    const routes: Routes = [{ path: 'test', children: [{ path: ':id' }] }];

    const result = generateBreadcrumb(routes, '/test/26?created=1');

    expect(result[1]).toEqual({ label: '26' });
  });

  it('names the semantic catalog index and keeps a database name whole', () => {
    expect(generateBreadcrumb(appRoutes, '/ai/semantic-catalog')).toEqual([
      { label: 'ai', path: 'ai', translationKey: 'nav.ai.header' },
      {
        label: 'semantic-catalog',
        translationKey: 'nav.ai.semantic-catalog.header',
      },
    ]);
    const [, index, database] = generateBreadcrumb(
      appRoutes,
      '/ai/semantic-catalog/my-claims'
    );
    expect(index.path).toBe('ai/semantic-catalog');
    expect(database).toEqual({ label: 'my-claims' });
  });

  it.each([
    ['/alerts', ['alerts']],
    ['/agents', ['ai', 'agents']],
    ['/admin-settings/logs', ['system-settings', 'logs']],
    [
      '/admin-settings/logs/view/app.log',
      ['system-settings', 'logs', 'app.log'],
    ],
    ['/system-settings/config/cache', ['system-settings', 'cache']],
  ])('names the pages above %s', (url, labels) => {
    expect(generateBreadcrumb(appRoutes, url).map(c => c.label)).toEqual(
      labels
    );
  });

  describe('recordLabelFromRouteData', () => {
    it('should read the record name resolved under `data`', () => {
      expect(
        recordLabelFromRouteData({
          type: 'edit',
          data: { id: 7, name: 'my-limit' },
          services: { resource: [{ id: 1, name: 'db' }] },
        })
      ).toBe('my-limit');
    });

    it('should prefer the record keys over a co-resolved list', () => {
      expect(
        recordLabelFromRouteData({
          roles: { resource: [{ id: 1, name: 'role' }] },
          appData: { id: 3, name: 'my-api-key' },
        })
      ).toBe('my-api-key');
    });

    it('should fall back to email when the record has no name', () => {
      expect(
        recordLabelFromRouteData({ data: { id: 3, email: 'a@b.com' } })
      ).toBe('a@b.com');
    });

    it('should return undefined for list payloads and sentinels', () => {
      expect(
        recordLabelFromRouteData({ data: { resource: [{ name: 'db' }] } })
      ).toBeUndefined();
      expect(recordLabelFromRouteData({ data: 'paywall' })).toBeUndefined();
      expect(recordLabelFromRouteData(undefined)).toBeUndefined();
    });
  });
});

describe('isLeaving', () => {
  const router = (to: string | null) =>
    ({
      url: '/home/show?api=claims',
      getCurrentNavigation: () => (to ? { extractedUrl: to } : null),
      serializeUrl: (url: string) => url,
    }) as unknown as Router;

  it('knows another page from another state of this one', () => {
    expect(isLeaving(router('/api-security/deciders'))).toBe(true);
    expect(isLeaving(router('/home/show?api=loans'))).toBe(false);
    expect(isLeaving(router(null))).toBe(false);
  });
});
