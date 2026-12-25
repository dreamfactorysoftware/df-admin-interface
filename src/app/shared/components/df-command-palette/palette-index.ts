import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import {
  PaletteGroup,
  PaletteItem,
  PaletteKind,
} from '../../services/action-registry.service';

/** An entry that does something here instead of opening a page. */
export interface PaletteCommand extends PaletteItem {
  run?: () => void;
}

/** What people type for a sidebar entry besides its name, by the last part of
 *  its path. Matching only, never shown. */
const SYNONYMS: Record<string, string> = {
  database: 'sql mysql postgres oracle mongodb api service',
  scripting: 'php python nodejs custom code api service',
  network: 'http rest soap remote web service proxy api',
  file: 'storage s3 azure sftp local upload api service',
  utility: 'email cache notification push api service',
  authentication:
    'authentication sso oauth oidc saml ldap active directory login',
  'data-explorer': 'browse rows tables records query',
  'api-builder': 'custom endpoint compose join',
  connections: 'ai llm model openai anthropic provider',
  'chat-services': 'ai assistant llm bot',
  chat: 'ai assistant conversations history',
  usage: 'ai cost spend tokens',
  budgets: 'ai cost spend cap tokens',
  mcp: 'agent tools model context protocol',
  agents: 'ai mcp clients',
  alerts: 'notifications email slack webhook channel',
  'system-info': 'version license php server about',
  'server-settings': 'env environment configuration',
  cors: 'origin cross domain browser',
  cache: 'flush clear redis memcached',
  'config-package': 'export import backup migrate package',
  'email-templates': 'mail message invite',
  'global-lookup-keys': 'variables secrets placeholders',
  'file-logs': 'log debug error trace',
  logs: 'logstash elk',
  reporting: 'report audit history who changed',
  'df-platform-apis': 'system user api',
  schema: 'tables columns fields relationships ddl',
  'schema-contracts': 'drift breaking change',
  files: 'browse upload storage',
};

const ORDER: PaletteKind[] = ['action', 'service', 'role', 'key', 'mcp', 'doc'];

/** The sidebar as palette entries, named as the sidebar names them. */
export function navEntries(
  nav: readonly Nav[],
  translate: (key: string) => string,
  section = ''
): PaletteItem[] {
  return nav.flatMap(entry => {
    // "Config" only groups its pages.
    if (entry.route === ROUTES.CONFIG) {
      return navEntries(entry.subRoutes ?? [], translate, section);
    }
    const key = (entry.labelPath ?? entry.path).slice(1).replace(/\//g, '.');
    const label = translate(`nav.${key}.nav`);
    const item: PaletteItem = {
      id: `nav.${entry.path}`,
      kind: 'doc',
      label,
      sublabel: section || undefined,
      path: entry.linkPath ?? entry.path,
      keywords:
        `${section} ${SYNONYMS[entry.path.split('/').pop() ?? ''] ?? ''}`.trim(),
    };
    return [item, ...navEntries(entry.subRoutes ?? [], translate, label)];
  });
}

/** 4: the name itself. 3: every word typed starts a word of the name. 2: the
 *  name contains it. 1: some words only start a synonym. 0: no match. */
export function rank(item: PaletteItem, query: string): 0 | 1 | 2 | 3 | 4 {
  const name = item.label.toLowerCase();
  if (name === query) return 4;
  const label = ` ${name}`;
  const words = query.split(/\s+/).map(word => ` ${word}`);
  if (words.every(word => label.includes(word))) return 3;
  if (label.includes(query)) return 2;
  const text = `${label} ${(item.keywords ?? '').toLowerCase()}`;
  return words.every(word => text.includes(word)) ? 1 : 0;
}

/**
 * Adds the sidebar and the commands to what the registry found. Pages carry
 * the sidebar's names, and pages the sidebar does not offer this person are
 * left out. Names come before synonyms; the registry's guesses, letters that
 * only occur in order, count when nothing else matches.
 */
export function mergeResults(
  found: PaletteGroup[],
  nav: PaletteItem[],
  commands: PaletteItem[],
  query: string
): PaletteGroup[] {
  // Roles and keys are listed in two sections; their own one comes first.
  const pages = new Map<string, PaletteItem>();
  for (const item of nav) {
    if (!pages.has(item.path)) pages.set(item.path, item);
  }
  const items = new Map<PaletteKind, PaletteItem[]>();
  for (const group of found) {
    items.set(group.kind, [...group.items]);
  }
  if (nav.length) {
    const jumps = (items.get('doc') ?? []).flatMap(jump => {
      const page = pages.get(jump.path);
      return page
        ? { ...page, keywords: `${page.keywords} ${jump.keywords ?? ''}` }
        : [];
    });
    const known = new Set(jumps.map(jump => jump.path));
    items.set('doc', [
      ...jumps,
      ...[...pages.values()].filter(
        item => !known.has(item.path) && rank(item, query)
      ),
    ]);
  }
  items.set('action', [
    ...(items.get('action') ?? []),
    ...commands.filter(command => rank(command, query)),
  ]);

  const groups = ORDER.map(kind => ({
    kind,
    labelKey: `commandPalette.groups.${GROUP_KEY[kind]}`,
    ranked: (items.get(kind) ?? [])
      .map(item => ({ item, rank: rank(item, query) }))
      .sort((a, b) => b.rank - a.rank),
  })).filter(group => group.ranked.length);
  const best = Math.max(0, ...groups.map(group => group.ranked[0].rank));
  return groups
    .sort((a, b) => b.ranked[0].rank - a.ranked[0].rank)
    .map(({ kind, labelKey, ranked }) => ({
      kind,
      labelKey,
      items: ranked.filter(r => !best || r.rank).map(r => r.item),
    }))
    .filter(group => group.items.length);
}

const GROUP_KEY: Record<PaletteKind, string> = {
  action: 'actions',
  service: 'services',
  role: 'roles',
  key: 'keys',
  mcp: 'mcp',
  doc: 'docs',
};
