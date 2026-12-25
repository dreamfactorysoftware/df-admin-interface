import {
  PaletteGroup,
  PaletteItem,
} from '../../services/action-registry.service';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { mergeResults, navEntries } from './palette-index';

const item = (
  kind: PaletteItem['kind'],
  label: string,
  path: string,
  keywords = ''
): PaletteItem => ({ id: `${kind}.${label}`, kind, label, path, keywords });
const group = (...items: PaletteItem[]): PaletteGroup => ({
  kind: items[0].kind,
  labelKey: '',
  items,
});
const labels = (groups: PaletteGroup[]) =>
  groups.map(g => [g.kind, ...g.items.map(i => i.label)]);

const NAV: Nav[] = [
  {
    path: '/system-settings',
    route: ROUTES.SYSTEM_SETTINGS,
    subRoutes: [
      {
        path: '/system-settings/config',
        route: ROUTES.CONFIG,
        subRoutes: [{ path: '/system-settings/cache', route: ROUTES.CACHE }],
      },
      {
        path: '/system-settings/file-logs',
        linkPath: '/admin-settings/logs',
        route: ROUTES.FILE_LOGS,
      },
    ],
  },
];
const NAMES: Record<string, string> = {
  'nav.system-settings.nav': 'System',
  'nav.system-settings.cache.nav': 'Cache',
  'nav.system-settings.file-logs.nav': 'Logs',
};
const pages = navEntries(NAV, key => NAMES[key] ?? key);
const reload = item('action', 'Reload with a clean cache', '', 'refresh stale');

describe('command palette index', () => {
  it('names sidebar pages as the sidebar does and follows their link', () => {
    expect(pages.map(p => [p.label, p.sublabel, p.path])).toEqual([
      ['System', undefined, '/system-settings'],
      ['Cache', 'System', '/system-settings/cache'],
      ['Logs', 'System', '/admin-settings/logs'],
    ]);
  });

  it('finds pages and actions by name and by synonym', () => {
    expect(labels(mergeResults([], pages, [reload], 'cache'))).toEqual([
      ['doc', 'Cache'],
      ['action', 'Reload with a clean cache'],
    ]);
    expect(labels(mergeResults([], pages, [reload], 'redis'))).toEqual([
      ['doc', 'Cache'],
    ]);
    expect(labels(mergeResults([], pages, [reload], 'refresh'))).toEqual([
      ['action', 'Reload with a clean cache'],
    ]);
  });

  it('puts name hits before synonym hits', () => {
    const found = [
      group(item('action', 'New service', '/x', 'create')),
      group(item('service', 'CRM', '/crm')),
    ];
    expect(labels(mergeResults(found, [], [], 'cr'))).toEqual([
      ['service', 'CRM'],
      ['action', 'New service'],
    ]);
  });

  it('puts the start of a word before letters inside one', () => {
    const found = [
      group(item('doc', 'Semantic Catalog', '/c'), item('doc', 'Logs', '/l')),
    ];
    expect(labels(mergeResults(found, [], [], 'log'))).toEqual([
      ['doc', 'Logs', 'Semantic Catalog'],
    ]);
  });

  it('shows loose matches only when nothing else matches', () => {
    const loose = group(item('role', 'Customer reader', '/r'));
    expect(labels(mergeResults([loose], pages, [], 'cache'))).toEqual([
      ['doc', 'Cache'],
    ]);
    expect(labels(mergeResults([loose], pages, [], 'cstmr'))).toEqual([
      ['role', 'Customer reader'],
    ]);
  });

  it('leaves out pages the sidebar does not offer', () => {
    const jump = group(item('doc', 'Cached reports', '/system-settings/other'));
    expect(labels(mergeResults([jump], pages, [], 'cache'))).toEqual([
      ['doc', 'Cache'],
    ]);
  });
});
