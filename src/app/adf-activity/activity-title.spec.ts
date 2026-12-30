import { sayIn, textOf } from '../shared/rules/say';
import { TitleFacts, titleOf } from './activity-title';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en: object = require('../../assets/i18n/stop/en.json');

const flat = (value: unknown, at: string): Array<[string, string]> =>
  typeof value === 'string'
    ? [[at, value]]
    : Object.entries(value as object).flatMap(([key, one]) =>
        flat(one, `${at}.${key}`)
      );
const texts = new Map(flat(en, 'stop'));
const say = sayIn('en', key => texts.get(key));
const NOW = new Date(2026, 11, 28, 12);

const title = (facts: Partial<TitleFacts>) =>
  titleOf(
    {
      view: 'calls',
      from: null,
      since: new Date(2026, 11, 21, 12),
      who: '',
      api: '',
      table: '',
      number: '',
      what: ['calls'],
      count: '1,204',
      ...facts,
    },
    say,
    NOW
  );
const said = (facts: Partial<TitleFacts>) => textOf(title(facts));

describe('The headline of Calls and Changes', () => {
  it('is what the filters say', () => {
    expect(said({})).toBe('Since Dec 21, 1,204 calls by everybody.');
    expect(said({ count: '1', who: 'Batch', what: ['refused'] })).toBe(
      'Since Dec 21, 1 refused call by Batch.'
    );
    expect(said({ view: 'changes', what: ['changes'], count: '50+' })).toBe(
      'Since Dec 21, 50+ changes by everybody.'
    );
    expect(said({ api: 'Claims', table: 'members' })).toBe(
      'Since Dec 21, 1,204 calls to members in Claims by everybody.'
    );
  });

  it('counts calls to tools of agents apart from those to APIs', () => {
    const who = 'AI agents';
    expect(said({ who, count: '40', tools: { n: 31, text: '31' } })).toBe(
      'Since Dec 21, 31 tool calls and 40 API calls by AI agents.'
    );
    expect(said({ who, count: '1', tools: { n: 1, text: '1' } })).toBe(
      'Since Dec 21, 1 tool call and 1 API call by AI agents.'
    );
  });

  it('has the number of all that gave real values', () =>
    expect(said({ count: '14', what: ['real'] })).toBe(
      'Since Dec 21, 14 calls with real personal data by everybody.'
    ));

  it('says that there is nothing, and no number that is not known', () => {
    expect(said({ count: '0' })).toBe('Since Dec 21, no calls by anybody.');
    expect(said({ count: null, what: ['refused', 'failed'] })).toBe(
      'Since Dec 21, refused calls and failed calls by everybody.'
    );
  });

  it('names the time that a link asked for', () =>
    expect(
      said({
        from: {
          at: new Date(2026, 11, 27, 9, 12),
          until: new Date(2026, 11, 27, 10),
        },
      })
    ).toBe(
      'From yesterday 09:12 to yesterday 10:00, 1,204 calls by everybody.'
    ));

  it('leads to the filters by the words that can be chosen', () =>
    expect(
      title({ api: 'Claims' })
        .filter(({ slot }) => slot)
        .map(({ slot, text }) => [slot, text])
    ).toEqual([
      ['rows', 'Dec 21'],
      ['what', 'Claims'],
      ['who', 'everybody'],
    ]));

  it('says one thing about one request', () =>
    expect(said({ number: '7f3a' })).toBe('One call, by its request number.'));
});
