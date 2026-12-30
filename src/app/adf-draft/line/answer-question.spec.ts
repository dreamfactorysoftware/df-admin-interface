import type { WhoReads } from 'src/app/shared/access/who-reads.service';
import { RULE_FIXTURES, bookOf } from 'src/app/shared/rules/rules.fixture';
import { sayIn } from 'src/app/shared/rules/say';
import { agentAnswer, answersOf } from './answer-question';
import type { Names } from './read-text';
import { readLine } from './read-text';

/* eslint-disable @typescript-eslint/no-var-requires */
const RULES: object = require('../../../assets/i18n/rules/en.json');
const DRAFT: object = require('../../../assets/i18n/draft/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

function flat(node: object, path: string): Array<[string, string]> {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${path}.${key}`, value] as [string, string]]
      : flat(value as object, `${path}.${key}`)
  );
}
const own = (file: object) => (file as { default?: object }).default ?? file;
const texts = new Map([
  ...flat(own(RULES), 'rules'),
  ...flat(own(DRAFT), 'draft'),
]);
const say = sayIn('en', key => texts.get(key));

function ask(text: string, more: { full?: boolean; admins?: boolean } = {}) {
  const book = bookOf(RULE_FIXTURES.small);
  const names: Names = {
    apis: book.apis.map(api => ({
      name: api.name,
      label: api.label,
      kind: api.kind,
      tables: book.tables(api).names,
    })),
    callers: book.facts.sheet.roles.flatMap(({ id: role, callers }) =>
      callers.map(({ id, name }) => ({ id, name, role }))
    ),
    roles: book.facts.sheet.roles.map(({ id, name }) => ({ id, name })),
  };
  const { about } = readLine(text, names);
  return about ? answersOf(about, { book, say, full: true, ...more }) : null;
}

describe('a question about who gets what', () => {
  it('says no, and what the caller gets instead', () => {
    const [no, tried, ...rest] = ask('can the dashboard read card_vault')!;
    expect(rest).toEqual([]);
    expect(no.label).toMatch(/^No\. Order dashboard reads .+\.$/);
    expect(no.label).not.toMatch(/reads card_vault/);
    expect(no).toMatchObject({
      path: '/home',
      query: { caller: 'key:12', api: 'orders', table: 'card_vault' },
    });
    expect(tried).toMatchObject({
      label: 'Try it as Order dashboard',
      path: '/home/show',
      query: { caller: 'key:12', api: 'orders', table: 'card_vault' },
    });
  });

  it('says yes, with what arrives covered', () => {
    const [yes] = ask('does Order dashboard read address?')!;
    expect(yes.label).toMatch(/^Yes\. Order dashboard reads address/);
    expect(yes.label).toContain('covered');
  });

  it('knows reading from changing', () => {
    const label = (text: string) => ask(text)![0].label;
    expect(label('can Branch portal change loan')).toMatch(/^Yes\./);
    expect(label('can Branch portal delete loan')).toMatch(
      /^No\. Branch portal reads, adds to and changes loan/
    );
  });

  it('says all that somebody gets', () => {
    const [all] = ask('what does the dashboard get')!;
    expect(all.label).toMatch(/^Order dashboard reads/);
    expect(all.query).toEqual({ caller: 'key:12' });
  });

  it('names who can change something', () => {
    expect(ask('who can change loan')![0].label).toBe(
      'Branch portal can change loan in Branch lending. So can administrators.'
    );
    expect(ask('who can delete loan')![0].label).toBe(
      'Only administrators can delete from loan in Branch lending.'
    );
  });

  it('answers for administrators', () => {
    const [mine] = ask('can I read customer', { admins: true })!;
    expect(mine.label).toContain('First administrator');
    expect(ask('can I read customer', { admins: true, full: false })).toEqual(
      []
    );
  });

  it('leaves the rest to others', () => {
    // Every way to read a table has an answer of its own.
    expect(ask('who can read customer')).toEqual([]);
    expect(ask('can anybody read customer')).toEqual([]);
    expect(ask('Kiosk reads customer')).toBeNull();
  });

  it('says when nobody has that name', () => {
    expect(ask('can Kiosk read customer')).toEqual([
      expect.objectContaining({
        label: 'Nobody here is called Kiosk.',
        query: { api: 'orders', table: 'customer' },
      }),
    ]);
    expect(ask('can Kiosk read customer', { full: false })).toEqual([]);
  });

  it('names the tables where they are few', () => {
    const [all] = ask('what does Underwriting get')!;
    expect(all.label).toContain('item');
    expect(all.label).toContain('branch and loan');
  });

  it('offers no try to whoever may not', () => {
    expect(
      ask('can the dashboard read card_vault', { full: false })
    ).toHaveLength(1);
  });
});

describe('an agent without a role of its own', () => {
  const answer = (agents: object[] | null) =>
    agentAnswer(
      'Data agent',
      { service: 'orders', table: 'item', agents } as unknown as WhoReads,
      'Orders',
      say
    ).label;

  it('reads with the keys it comes in with', () => {
    const way = { by: 'key', name: 'Portal', sight: 'clear' };
    expect(answer([{ name: 'Data agent', ways: [way] }])).toBe(
      'Yes. Data agent reads item in Orders with the key Portal.'
    );
    expect(
      answer([{ name: 'Data agent', ways: [{ ...way, by: 'admin' }] }])
    ).toMatch(/^Only for an administrator/);
    expect(answer([])).toBe('No. Data agent does not read item in Orders.');
    expect(answer(null)).toContain('could not be looked up');
  });
});
