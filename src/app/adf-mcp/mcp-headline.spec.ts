import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { RuleBook } from '../shared/rules/rule-book';
import { sayIn, textOf } from '../shared/rules/say';
import { McpBackendService, parseMcpConfig } from './mcp-effective';
import { headlineOf } from './mcp-headline';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en: object = require('../../assets/i18n/rules/en.json');
function flat(node: object, path = 'rules'): Array<[string, string]> {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${path}.${key}`, value] as [string, string]]
      : flat(value as object, `${path}.${key}`)
  );
}
const texts = new Map(flat((en as { default?: object }).default ?? en));
const say = sayIn('en', key => texts.get(key));
const db = (name: string): McpBackendService => ({
  id: 1,
  name,
  label: name,
  kind: 'db',
  active: true,
});

describe('the headline of an agent', () => {
  const book = bookOf(RULE_FIXTURES.small);
  const said = (role: number, apis: string[], config: object = {}) => {
    const cfg = parseMcpConfig({ exposed_services: apis, ...config });
    const found = headlineOf(book, role, apis.map(db), cfg, 'Helper', say);
    return found && textOf(found.words);
  };
  const values = (role: number, apis: string[]) => {
    const cfg = parseMcpConfig({ exposed_services: apis });
    return headlineOf(book, role, apis.map(db), cfg, 'Helper', say)?.values;
  };

  it('is the rule of its role, with the API by name', () => {
    expect(said(4, ['orders'])).toMatch(/^Helper reads .* of Orders$/);
  });

  it('names few tables, and beside them those it does not read', () => {
    const [api] = book.apis.filter(({ name }) => name === 'orders');
    const { names } = book.tables(api);
    const reads = names.filter(table =>
      book.rule('role:4', api, table)?.verbs.includes('read')
    );
    const left = names.filter(table => !reads.includes(table));
    // As many as fit in a line, however short it is to say what is left out.
    const few = new RuleBook({
      ...book.facts,
      tables: new Map([
        ['orders', { state: 'ready', names: [...reads.slice(0, 3), left[0]] }],
      ]),
      rights: {
        ...book.facts.rights,
        reach: (role, on, table) => book.facts.rights.reach(role, on, table),
        span: (role, on) => {
          const span = book.facts.rights.span(role, on);
          return (
            span && { ...span, of: 4, counts: { ...span.counts, read: 3 } }
          );
        },
      },
    });
    const cfg = parseMcpConfig({ exposed_services: ['orders'] });
    const found = headlineOf(few, 4, [db('orders')], cfg, 'Helper', say);
    expect(found && textOf(found.words)).toBe(
      `Helper reads ${say.list(reads.slice(0, 3))} of Orders`
    );
    expect(found?.leaves).toBe(`Not ${left[0]}.`);
    expect(
      headlineOf(book, 9, ['orders', 'lending'].map(db), cfg, 'Helper', say)
        ?.leaves
    ).toBe('');
  });

  it('says beside it which personal data is real and which is covered', () => {
    expect(values(4, ['orders'])).toMatch(
      /^With real names and birth dates, .* covered\.$/
    );
    expect(values(7, ['orders'])).toBe('');
  });

  it('leaves out what the server does not pass on', () => {
    expect(said(7, ['lending'])).toMatch(/adds to|changes/);
    const off = ['create_records', 'update_records', 'delete_records'].map(
      verb => `lending_${verb}`
    );
    const held = said(7, ['lending'], { disabled_tools: off });
    expect(held).toMatch(/^Helper reads /);
    expect(held).not.toMatch(/adds to|changes/);
  });

  it('names several APIs in one clause where they are alike', () => {
    expect(said(9, ['orders', 'lending'])).toBe(
      'Helper reads Orders and Branch lending'
    );
  });

  it('names the one it reaches where others are closed to it', () => {
    expect(said(7, ['orders', 'lending'])).toContain('of Branch lending');
  });

  it('says that it gets nothing, and nothing where the rules do not know', () => {
    expect(said(7, ['orders'])).toBe('Helper gets nothing of Orders');
    expect(said(99, ['orders'])).toBeNull();
    expect(said(4, ['unheard_of'])).toBeNull();
    expect(said(4, [])).toBeNull();
  });
});
