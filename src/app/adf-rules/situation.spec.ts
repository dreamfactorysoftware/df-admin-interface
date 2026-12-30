import { RULE_FIXTURES, bookOf } from '../shared/rules/rules.fixture';
import { sayIn } from '../shared/rules/say';
import type { Api } from '../shared/rules/rules.types';
import type { RuleBook } from '../shared/rules/rule-book';
import { foundText, headlineOf } from './situation';
import type { Decisions, Question } from './questions.service';
import { Waiting, askedText, othersOf, waitingOf } from './waiting';

/* eslint-disable @typescript-eslint/no-var-requires */
const EN = require('../../assets/i18n/en.json');
const RULES = require('../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

function flat(texts: object, at = ''): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(texts).map(([key, value]) =>
      typeof value === 'string'
        ? { [`${at}${key}`]: value }
        : flat(value, `${at}${key}.`)
    )
  );
}
const TEXTS = flat({ ...EN, rules: RULES });
const say = sayIn('en', key => TEXTS[key]);

const small = bookOf(RULE_FIXTURES.small);
const plain = bookOf(RULE_FIXTURES.plain);
const check = {
  down: [],
  parts: [],
  answered: 3,
  skipped: '',
  time: 'today 14:02',
};
const down = (api: Api) => ({ api, error: 'No answer', since: 'yesterday' });
const without = (book: RuleBook): RuleBook =>
  bookOf({ ...RULE_FIXTURES.small, tries: null }) ?? book;

describe('the first sentence', () => {
  it('claims nothing before anybody was asked', () => {
    const head = headlineOf({ book: without(small), check: null }, say);
    expect(head).toMatchObject({ text: 'Rules', tone: null, again: false });
  });

  it('says that everything answers only when all did', () => {
    const head = headlineOf({ book: without(small), check }, say);
    expect(head.text).toBe('Everything answers');
    expect(head.then).toContain('3 APIs answered');
    // Nothing was tried, so nothing is said to hold.
    expect(head.then).not.toContain('Tried');
  });

  it('does not say everything where something was left out', () => {
    const skipped = 'Warehouse was not checked: each call can cost money.';
    const head = headlineOf(
      { book: without(small), check: { ...check, skipped } },
      say
    );
    expect(head.text).toBe('3 APIs answer');
    expect(head.then).toContain(skipped);
  });

  it('names what does not answer and who is hit', () => {
    const [api] = small.apis;
    const head = headlineOf(
      { book: without(small), check: { ...check, down: [down(api)] } },
      say
    );
    expect(head.text).toBe(`${api.label} does not answer`);
    expect(head).toMatchObject({ tone: 'no', again: true });
    expect(head.then).toMatch(/calls? it\. Everything else answers\./);
  });

  it('does not vouch for what was not asked', () => {
    const [api] = small.apis;
    const skipped = 'Risk score was not checked: it is a script.';
    const { then } = headlineOf(
      { book: without(small), check: { ...check, down: [down(api)], skipped } },
      say
    );
    expect(then).toContain('3 others answer.');
    expect(then).toContain(skipped);
    expect(then).not.toContain('Everything else');
  });

  it('does not lead with an API that no key may call while others answer', () => {
    const idle = { ...small.apis[0], label: 'Old rates', name: 'x', id: 999 };
    const of = (list: Api[], more: object = {}) =>
      headlineOf(
        {
          book: without(small),
          check: { ...check, down: list.map(down), ...more },
        },
        say
      );
    const alone = of([idle]);
    expect(alone.text).toBe('Every API in use answers');
    // Nothing vouches for the one that is down, and it can be asked again.
    expect(alone).toMatchObject({ tone: null, again: true });
    expect(alone.then).toBe(
      'Old rates does not answer. No key may call it, so nobody is hit. Everything else answers.'
    );
    expect(of([idle], { skipped: 'One was not checked.' }).text).toBe(
      '3 APIs answer'
    );
    // The server itself is everybody's matter.
    const parts = [{ name: 'Cache', text: 'Does not answer' }];
    expect(of([idle], { parts })).toMatchObject({ tone: 'no' });
    const [used] = small.apis;
    const both = of([used, idle]);
    expect(both.text).toMatch(/ and .* do not answer$/);
    // Each with who is hit, whoever is hit first.
    expect(both.then.indexOf(`${used.label}: `)).toBe(0);
    expect(both.then).toContain('Old rates: No key may call it');
  });

  it('leads with what is down where nothing is in use', () => {
    const [api] = small.apis;
    const book = Object.create(without(small)) as RuleBook;
    Object.defineProperty(book, 'seats', { value: [] });
    const head = headlineOf(
      { book, check: { ...check, down: [down(api)] } },
      say
    );
    expect(head.text).toBe(`${api.label} does not answer`);
    expect(head.then).toContain('nobody is hit');
  });

  it('begins with a key stopped today, then with a caller that gets errors', () => {
    const line = (now: NonNullable<Waiting['now']>, text: string): Waiting => ({
      id: now,
      text,
      detail: `Why ${now}.`,
      door: null,
      action: 'Open',
      now,
    });
    const failing = line('failing', 'Portal got errors from loan');
    const stopped = line('stopped', 'Kiosk is stopped');
    const book = without(small);
    const of = (now: Waiting[], list: Api[] = []) =>
      headlineOf({ book, check: { ...check, down: list.map(down) }, now }, say);
    const first = of([failing, stopped], [book.apis[0]]);
    expect(first).toMatchObject({
      text: 'Kiosk is stopped',
      tone: null,
      lead: stopped,
    });
    // What is down is said right behind it.
    expect(first.then).toContain(
      `Why stopped. ${book.apis[0].label} does not answer.`
    );
    expect(of([failing])).toMatchObject({
      text: 'Portal got errors from loan',
      tone: 'no',
      lead: failing,
    });
    expect(of([failing], [book.apis[0]]).lead).toBeUndefined();
    // Turned down by a rule: it leads, and nothing is called broken.
    const refused = line('refused', 'Portal was refused reading loan');
    expect(of([refused])).toMatchObject({ tone: null, lead: refused });
    expect(of([refused, failing]).lead).toBe(failing);
    expect(of([]).text).toBe('Everything answers');
  });

  it('names a broken part of the server behind an API that is down', () => {
    const parts = [{ name: 'Cache', text: 'Does not answer' }];
    const book = without(small);
    const only = headlineOf({ book, check: { ...check, parts } }, say);
    expect(only.text).toBe('Cache: Does not answer');
    const both = headlineOf(
      { book, check: { ...check, parts, down: [down(small.apis[0])] } },
      say
    );
    expect(both.text).toContain(small.apis[0].label);
    expect(both.then).toContain('Cache: Does not answer.');
  });

  it('puts somebody who got in before everything else', () => {
    const { tries } = RULE_FIXTURES.small;
    const [first] = tries!.results;
    const book = bookOf({
      ...RULE_FIXTURES.small,
      tries: {
        ...tries!,
        results: [{ ...first, result: 'not_refused', rights: undefined }],
      },
    });
    const head = headlineOf(
      { book, check: { ...check, down: [down(book.apis[0])] } },
      say
    );
    expect(head.tone).toBe('no');
    expect(head.text).toMatch(/against its role|without a key/);
    expect(head.then).toContain('does not answer');
  });
});

describe('a table somebody asked for', () => {
  const at = (book: RuleBook, table: string) => {
    const api = book.apis.find(one => book.tables(one).names.includes(table))!;
    return foundText(book, api, table, say);
  };
  it('counts who reads it and who gets real values', () => {
    expect(at(small, 'customer').text).toMatch(/read customer.*real names/);
    expect(at(small, 'card_vault').text).toBe('No key reads card_vault');
    expect(at(small, 'card_vault').open).toBe(false);
  });
  it('is open until somebody has said why they are real', () => {
    const book = (yes: boolean): RuleBook =>
      Object.assign(Object.create(small) as RuleBook, {
        rule: (...asked: Parameters<RuleBook['rule']>) => {
          const rule = small.rule(...asked);
          const values = rule?.values;
          return rule && values
            ? {
                ...rule,
                values: {
                  ...values,
                  reasons: true,
                  yes: yes ? values.real.map(kind => ({ kind })) : [],
                },
              }
            : rule;
        },
      });
    expect(at(book(false), 'customer').open).toBe(true);
    expect(at(book(true), 'customer').open).toBe(false);
  });
  it('has no word about values where nothing covers them', () => {
    expect(at(plain, 'customer').text).not.toMatch(/real|covered/);
  });
});

const question = (more: Partial<Question>): Question => ({
  id: 17,
  service: small.apis[0].name,
  contact: { contactId: 3, name: 'Anna Berg', deputy: null },
  state: 'open',
  whatFor: null,
  askedBy: 'Office',
  askedAt: '2026-12-26T09:00:00Z',
  answerBy: '2027-01-02',
  remindedAt: null,
  openedAt: null,
  answeredBy: null,
  waitsFor: null,
  items: [
    {
      item: 1,
      who: 'role:4',
      role: 'Dashboard',
      kind: 'email',
      columns: [{ table: 'customer', column: 'email' }],
      ask: 'real',
      answer: null,
      why: null,
      until: null,
      applied: null,
      lapsed: false,
    },
  ],
  ...more,
});
const decisions = (questions: Question[]): Decisions => ({
  deciders: [],
  questions,
  yes: [],
  meta: { mail: 'ready' },
});
const day = () => 'Saturday';

describe('what waits', () => {
  const nothing = { book: plain, news: [], stopped: [], decisions: null };

  it('is nothing where nothing does', () => {
    expect(waitingOf(nothing, say)).toEqual([]);
    expect(othersOf(null, day, say)).toBeNull();
  });

  it('keeps a question to somebody else out of my list', () => {
    const asked = decisions([question({})]);
    expect(waitingOf({ ...nothing, decisions: asked }, say)).toEqual([]);
    expect(othersOf(asked, day, say)).toEqual({
      text: 'Anna Berg has had a question since Saturday.',
      questions: [17],
      name: 'Anna',
    });
    expect(askedText(question({}).service, asked, day, say)).toBe(
      'Anna Berg was asked Saturday why real values are needed'
    );
  });

  it('puts an answer that waits for an administrator first', () => {
    const [{ items }] = [question({})];
    const answered = question({
      state: 'answered',
      waitsFor: 'administrator',
      answeredBy: 'Anna Berg',
      items: [{ ...items[0], answer: 'real', why: 'Letters' }],
    });
    const [first] = waitingOf(
      {
        ...nothing,
        decisions: decisions([answered]),
        stopped: [{ id: 4, name: 'Old portal', by: null }],
      },
      say
    );
    expect(first).toMatchObject({
      apply: 17,
      text: 'Anna Berg answered about mail addresses for Dashboard.',
      detail: '“Letters”',
    });
  });

  it('says last how many high points of the baseline are open', () => {
    const stopped = [{ id: 4, name: 'Old portal', by: null }];
    const lines = (n: number) =>
      waitingOf(
        { ...nothing, stopped, baseline: { name: 'HIPAA', n } },
        say
      ).map(({ text, door }) => [text, door?.path]);
    expect(lines(5)[1]).toEqual([
      'HIPAA: 5 high points not met',
      '/api-security/compliance',
    ]);
    expect(lines(1)[1][0]).toBe('HIPAA: 1 high point not met');
    expect(lines(0)).toHaveLength(1);
  });

  it('names columns that are held back from a caller who works', () => {
    const who = plain.facts.sheet.roles.find(({ callers }) =>
      callers.some(({ works }) => works)
    );
    const api = plain.apis[0];
    const held = (asked: boolean, role = `role:${who?.id}`) => {
      const book = Object.create(plain) as RuleBook;
      Object.defineProperty(book, 'facts', {
        value: {
          ...plain.facts,
          values: {
            toCheck: () => ({ now: [], later: [] }),
            waits: (service: string) =>
              service === api.name
                ? ['plan', 'city'].map(column => ({
                    who: role,
                    column: { service, table: 'claims', column },
                  }))
                : [],
          },
        },
      });
      book.about = () => ({ covered: true, deciders: [], asked }) as never;
      return waitingOf({ ...nothing, book }, say);
    };
    const [line, ...more] = held(false);
    expect(more).toEqual([]);
    expect(line.text).toContain('2 columns are held back from');
    expect(line.door?.query).toMatchObject({
      api: api.name,
      columns: 'claims',
    });
    // Somebody else has the question already.
    expect(held(true)).toEqual([]);
    // Nobody calls with that role.
    expect(held(false, 'role:999')).toEqual([]);
  });

  it('begins with a key that was stopped today, with who did it', () => {
    const by = (hours: number) => ({
      key: 'person',
      name: 'Rob Patel',
      at: new Date(Date.now() - hours * 3_600_000),
      note: 'leaked',
    });
    const answered = question({ waitsFor: 'administrator' });
    const told = {
      id: 'n',
      kind: 'stopped' as const,
      tone: 'plain' as const,
      text: 'Kiosk is stopped. 3 calls refused since',
      at: null,
      query: { key: 5 },
    };
    const lines = waitingOf(
      {
        ...nothing,
        decisions: decisions([answered]),
        news: [told],
        stopped: [
          { id: 5, name: 'Kiosk', by: by(2) },
          { id: 4, name: 'Old portal', by: by(90) },
        ],
        when: () => 'today 14:02',
      },
      say
    );
    expect(lines.map(({ id }) => id)).toEqual([
      'stopped-5',
      'answer-17',
      'stopped-4',
    ]);
    // Calls that came since are said with it and not in place of it.
    expect(lines[0]).toMatchObject({
      now: 'stopped',
      detail:
        'Stopped by Rob Patel, today 14:02. “leaked” 3 calls refused since.',
      door: { path: '/home/stop/5' },
    });
    expect(lines[2].now).toBeUndefined();
    expect(lines[2].door?.path).toContain('/4');
  });

  it('says a stopped key once', () => {
    const stopped = [{ id: 4, name: 'Old portal', by: null }];
    const item = {
      id: 's',
      kind: 'stopped' as const,
      tone: 'needs' as const,
      text: 'Old portal still calls',
      at: null,
      query: { key: 4 },
    };
    expect(waitingOf({ ...nothing, stopped }, say)).toHaveLength(1);
    expect(waitingOf({ ...nothing, stopped, news: [item] }, say)).toEqual([
      expect.objectContaining({ text: 'Old portal still calls', news: item }),
    ]);
  });
});
