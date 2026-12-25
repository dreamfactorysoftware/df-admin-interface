import {
  PaletteEntry,
  PaletteKind,
  closest,
  normalize,
  search,
  visitAddress,
} from './palette-index';
import { PAGE_NAMES, PAGE_WORDS } from './palette-words';

const entry = (
  kind: PaletteKind,
  label: string,
  over: Partial<PaletteEntry> = {}
): PaletteEntry => ({ id: `${kind}.${label}`, kind, label, ...over });
const page = (label: string, route: string) =>
  entry('page', label, { words: PAGE_WORDS[route], names: PAGE_NAMES[route] });

const ENTRIES = [
  page('Activity', 'activity'),
  page('All APIs', 'api-types'),
  page('API docs', 'api-docs'),
  page('Keys', 'api-keys'),
  page('Roles', 'role-based-access'),
  page('Rate limits', 'rate-limiting'),
  page('Data masking', 'data-masking'),
  page('Compliance', 'compliance'),
  page('Single sign-on', 'authentication'),
  page('CORS', 'cors'),
  page('Config import / export', 'config-package'),
  page('Global lookup keys', 'global-lookup-keys'),
  page('MCP servers', 'mcp'),
  entry('action', 'Connect Claude, ChatGPT or Cursor'),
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
    ['audit', 'Activity'],
    ['history', 'Activity'],
    ['who changed', 'Activity'],
    ['health', 'All APIs'],
    ['status', 'All APIs'],
    ['backup', 'Config import / export'],
    ['export', 'Config import / export'],
    ['pii', 'Data masking'],
    ['mask', 'Data masking'],
    ['stop key', 'Stop Lending portal'],
    ['members', 'members'],
    ['jose', 'José Núñez'],
    ['lending', 'Commercial lending'],
  ])('%s opens %s', (text, label) => expect(labels(text)[0]).toBe(label));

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
});
