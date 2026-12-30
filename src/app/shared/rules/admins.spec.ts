import { reads, realValues, valuesCaller } from '../access/real-values.fixture';
import { adminsText } from './admins';
import { RuleBook } from './rule-book';
import { valuesFrom } from './rules-from-server';
import { RULE_FIXTURES, bookOf } from './rules.fixture';
import { sayIn } from './say';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const TEXTS = require('../../../assets/i18n/rules/en.json');
const say = sayIn('en', key =>
  key
    .split('.')
    .slice(1)
    .reduce((at, part) => at?.[part], TEXTS)
);
const { small } = RULE_FIXTURES;
const plain = bookOf(small);
const book = (own: 'real' | 'masked', ai: 'real' | 'masked') => {
  const holds = (gets: 'real' | 'masked') => [
    reads('orders', 'card_vault', { number: gets }),
  ];
  const values = realValues([
    valuesCaller('admins', 'admins', { reads: holds(own) }),
    valuesCaller('agent_as_admin', 'agent_as_admin', { reads: holds(ai) }),
  ]);
  return new RuleBook({
    ...plain.facts,
    values: valuesFrom(small.data!, values),
  });
};

describe('the sentence about administrators', () => {
  const who = 'First administrator and Second administrator';

  it('depends on what masking does for them and for AI tools', () => {
    expect(adminsText(book('real', 'real'), say)).toBe(
      `${who} read all of it, also in an AI tool`
    );
    expect(adminsText(book('real', 'masked'), say)).toBe(
      `${who} read all of it; an AI tool gets the personal data covered`
    );
    expect(adminsText(book('masked', 'masked'), say)).toContain(
      'the personal data covered, also in an AI tool'
    );
  });

  it('says the same of the table it is about', () => {
    const one = book('real', 'masked');
    const vault = adminsText(one, say, one.api('orders')!, 'card_vault');
    expect(vault).toBe(adminsText(one, say));
    // Nothing is covered where nothing is personal.
    expect(adminsText(one, say, one.api('orders')!, 'item')).toBe(
      `${who} read all of it, also in an AI tool`
    );
  });

  it('counts them where names are not shown, and leaves limited ones out', () => {
    const { sheet } = plain.facts;
    const with_ = (more: object) =>
      new RuleBook({ ...plain.facts, sheet: { ...sheet, ...more } });
    expect(adminsText(with_({ admins: [], adminCount: 4 }), say)).toMatch(
      /^4 administrators read/
    );
    const [first, second] = sheet.admins;
    expect(
      adminsText(with_({ admins: [first, { ...second, limited: true }] }), say)
    ).toMatch(/^First administrator reads/);
    expect(adminsText(with_({ admins: [], adminCount: null }), say)).toBe('');
  });
});
