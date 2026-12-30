import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { sayIn } from '../shared/rules/say';
import { reachLines } from './reach-lines';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en: object = require('../../assets/i18n/rules/en.json');

const flat = (value: unknown, at: string): Array<[string, string]> =>
  typeof value === 'string'
    ? [[at, value]]
    : Object.entries(value as object).flatMap(([key, one]) =>
        flat(one, `${at}.${key}`)
      );
const texts = new Map(flat(en, 'rules'));
const say = sayIn('en', key => texts.get(key));

describe('reachLines', () => {
  const book = bookOf(RULE_FIXTURES.small);

  it('says in the words of Rules what each caller reads and changes', () => {
    const callers = book.facts.sheet.roles.flatMap(({ callers }) => callers);
    const lines = callers.map(({ id }) => reachLines(book, id, say));
    expect(lines.every(Boolean)).toBe(true);
    // No text is missing.
    expect(JSON.stringify(lines)).not.toMatch(/rules\.|\{\{/);
    expect(lines.some(one => one?.reads.length)).toBe(true);
  });

  it('knows nothing of a caller who is not in the sheet', () =>
    expect(reachLines(book, 'key:9999', say)).toBeNull());
});
