import {
  PaletteEntry,
  PaletteKind,
  closest,
  normalize,
  search,
} from './palette-index';
import { ROUTES } from '../../types/routes';
import { visitAddress } from '../visits';
import { PAGE_NAMES, PAGE_WORDS } from './palette-words';

const entry = (
  kind: PaletteKind,
  label: string,
  over: Partial<PaletteEntry> = {}
): PaletteEntry => ({ id: `${kind}.${label}`, kind, label, ...over });
const page = (label: string, route: string) =>
  entry('page', label, { words: PAGE_WORDS[route], names: PAGE_NAMES[route] });

const ENTRIES = [
  page('Logs', 'file-logs'),
  { ...page('Activity', 'activity'), order: -1 },
  page('All APIs', 'api-types'),
  page('API docs', 'api-docs'),
  page('Keys', 'api-keys'),
  page('Roles', 'role-based-access'),
  page('Rate limits', 'rate-limiting'),
  page('Data masking', 'data-masking'),
  page('Compliance', 'compliance'),
  page('Single sign-on', 'authentication'),
  page('CORS', 'cors'),
  page('Alerts', 'alerts'),
  page('Config import / export', 'config-package'),
  page('Global lookup keys', 'global-lookup-keys'),
  page('Agents', 'mcp'),
  entry('action', 'Connect Claude, ChatGPT or Cursor'),
  entry('action', 'Check health', {
    names: ['Health', 'Status', 'OK'],
    words: 'everything ok',
  }),
  entry('action', 'Create key', { words: 'new key' }),
  entry('action', 'Create rate limit'),
  entry('action', 'Stop Lending portal', { names: ['Stop key'], low: true }),
  entry('setting', 'Keys hidden'),
  entry('api', 'Commercial lending', { names: ['lending'] }),
  entry('key', 'Lending portal'),
  entry('table', 'members'),
  entry('table', 'active_members'),
  entry('column', 'member_id'),
  entry('person', 'José Núñez', { names: ['jose@example.com'] }),
];
const labels = (text: string) => search(ENTRIES, text).map(e => e.label);

describe('palette search', () => {
  it.each([
    ['keys', 'Keys'],
    ['API key', 'Keys'],
    ['consumer', 'Keys'],
    ['subscription', 'Keys'],
    ['app', 'Keys'],
    ['credential', 'Keys'],
    ['policy', 'Roles'],
    ['permissions', 'Roles'],
    ['RLS', 'Roles'],
    ['throttle', 'Rate limits'],
    ['quota', 'Rate limits'],
    ['rate limit', 'Rate limits'],
    ['postman', 'API docs'],
    ['Swagger', 'API docs'],
    ['OpenAPI', 'API docs'],
    ['claude', 'Connect Claude, ChatGPT or Cursor'],
    ['okta', 'Single sign-on'],
    ['entra', 'Single sign-on'],
    ['saml', 'Single sign-on'],
    ['preflight', 'CORS'],
    ['metrics', 'Activity'],
    ['traffic', 'Activity'],
    ['usage', 'Activity'],
    ['logs', 'Activity'],
    ['alert', 'Alerts'],
    ['health', 'Check health'],
    ['status', 'Check health'],
    ['ok', 'Check health'],
    ['is everything ok', 'Check health'],
    ['backup', 'Config import / export'],
    ['export', 'Config import / export'],
    ['pii', 'Data masking'],
    ['mask', 'Data masking'],
    ['stop key', 'Stop Lending portal'],
    ['members', 'members'],
    ['jose', 'José Núñez'],
    ['lending', 'Commercial lending'],
  ])('%s opens %s', (text, label) => expect(labels(text)[0]).toBe(label));

  it('takes a word for a page before a column that is called so', () => {
    const all = [
      ...ENTRIES,
      page('Mail', 'utility'),
      entry('column', 'swagger'),
      entry('column', 'smtp'),
    ];
    expect(search(all, 'swagger')[0].label).toBe('API docs');
    expect(
      search(all, 'smtp')
        .slice(0, 2)
        .map(e => e.label)
    ).toEqual(['Mail', 'Alerts']);
  });

  it('has Stop on the line below a key found by a part of its name', () => {
    const key = (name: string, id: number) => [
      entry('key', name, { id: `key.${id}`, words: 'api key' }),
      entry('action', `Duplicate ${name}`, { low: true, order: 1 }),
      entry('action', `Stop ${name}`, {
        low: true,
        order: 3,
        careful: name,
        under: `key.${id}`,
      }),
    ];
    const all = [...key('Lending portal', 1), ...key('Lending app', 2)];
    const labels = (text: string) => search(all, text).map(e => e.label);
    expect(labels('lending')).toEqual([
      'Lending app',
      'Stop Lending app',
      'Lending portal',
      'Stop Lending portal',
      'Duplicate Lending app',
      'Duplicate Lending portal',
    ]);
    expect(labels('Lending port').slice(0, 2)).toEqual([
      'Lending portal',
      'Stop Lending portal',
    ]);
    expect(labels('api key').join()).not.toContain('Stop');
    expect(labels('stop lending portal')[0]).toBe('Stop Lending portal');
  });

  it('offers to stop or delete only for the name or the verb', () => {
    const stop = entry('action', 'Stop Claims portal', {
      names: ['Stop key'],
      words: 'revoke key',
      careful: 'Claims portal',
    });
    const offers = (text: string) => search([stop], text).length > 0;
    expect(
      ['stop', 'revoke', 'stop claims', 'claims portal'].map(offers)
    ).toEqual([true, true, true, true]);
    expect(['key', 'claims', 'portal'].map(offers)).toEqual([
      false,
      false,
      false,
    ]);
    expect(closest([stop], 'clams portl')).toEqual([]);
  });

  it('keeps the given order among equals', () => {
    const offer = (label: string, order: number) =>
      entry('action', `${label} Portal`, { low: true, order });
    const found = search(
      [offer('Stop', 3), offer('Delete', 4), offer('Replace', 2)],
      'portal'
    );
    expect(found.map(e => e.order)).toEqual([2, 3, 4]);
  });

  it('keeps a setting below pages and records of the same name', () => {
    expect(labels('keys')).toContain('Keys hidden');
    expect(labels('keys').indexOf('Keys hidden')).toBeGreaterThan(
      labels('keys').indexOf('Create key')
    );
  });

  it('puts whole names before names that contain the word', () => {
    const found = labels('members');
    expect(found.indexOf('members')).toBeLessThan(
      found.indexOf('active_members')
    );
  });

  it('counts letters inside a word only when nothing else matches', () => {
    expect(labels('port')).not.toContain('All APIs');
    expect(labels('ending')[0]).toBe('Lending portal');
  });

  it('shows a few of a kind, so one kind cannot fill the list', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      entry('column', `member ${i}`)
    );
    expect(search([...many, ...ENTRIES], 'member')).toHaveLength(5);
  });

  it('ignores the small words of a question', () => {
    expect(labels('who can read')).toEqual(['Roles']);
    expect(labels('where are my keys')[0]).toBe('Keys');
    expect(search(ENTRIES, '  ')).toEqual([]);
  });

  it('offers the closest when nothing matches', () => {
    const near = (text: string) => closest(ENTRIES, text)[0]?.label;
    expect(labels('roels')).toEqual([]);
    expect(near('roels')).toBe('Roles');
    expect(near('postmna')).toBe('API docs');
    expect(near('members invoices')).toBe('members');
    expect(closest(ENTRIES, 'xyzzy')).toEqual([]);
  });

  it('reads one form of a word', () => {
    expect(normalize('API-Keys')).toBe('api key');
    expect(normalize('Émail_templates')).toBe('email template');
  });
});

describe('visitAddress', () => {
  it('keeps the page and, for the explorer, the table', () => {
    expect(visitAddress('/activity?days=30&q=x')).toBe('/activity');
    expect(
      visitAddress('/api-connections/data-explorer?table=t&service=s&page=2')
    ).toBe('/api-connections/data-explorer?service=s&table=t');
    expect(visitAddress('/api-connections/data-explorer?service=s')).toBe(
      '/api-connections/data-explorer'
    );
  });

  it('takes "apps" as the word it is, not as the beginning of another', () => {
    const entries = [
      page('Keys', 'api-keys'),
      entry('table', 'Appeal Letters'),
      entry('key', 'Portal', { words: 'app' }),
      entry('action', 'Theme', { words: 'appearance' }),
    ];
    const labels = (text: string) => search(entries, text).map(e => e.label);
    expect(labels('apps')).toEqual(['Keys', 'Portal']);
    expect(labels('appea')).toEqual(['Appeal Letters', 'Theme']);
  });
});

describe('the words people have for a page', () => {
  const pages = [
    page('Who may call', ROUTES.ADMIN_SETTINGS),
    page('Activity', ROUTES.ACTIVITY),
    page('Agents', ROUTES.AI_MCP),
    page('AI usage', ROUTES.AI_USAGE),
    page('Data masking', ROUTES.DATA_MASKING),
    page('Schema', ROUTES.SCHEMA),
    page('Semantic catalog', ROUTES.AI_SEMANTIC_CATALOG),
  ];
  it.each([
    ['calls', 'Activity'],
    ['agents', 'Agents'],
    ['MCP', 'Agents'],
    ['AI', 'Agents'],
    ['meaning', 'Semantic catalog'],
    ['column meanings', 'Semantic catalog'],
    ['description', 'Semantic catalog'],
    ['glossary', 'Semantic catalog'],
    ['comments', 'Semantic catalog'],
  ])('%s leads to %s', (text, label) =>
    expect(search(pages, text)[0].label).toBe(label)
  );
});
