import type { Decisions } from 'src/app/adf-rules/questions.service';
import {
  RULE_FIXTURES,
  RuleFixture,
  bookOf,
} from 'src/app/shared/rules/rules.fixture';
import { sayIn } from 'src/app/shared/rules/say';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import type { BaselineControl } from '../compliance.types';
import { AuditFacts, auditOf, commonStart, recordedOf } from './audit-lines';

/* eslint-disable @typescript-eslint/no-var-requires */
const own = require('../../../assets/i18n/compliance/en.json');
const rules = require('../../../assets/i18n/rules/en.json');
/* eslint-enable @typescript-eslint/no-var-requires */

function flat(part: object, start: string): Array<[string, string]> {
  return Object.entries(part).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${start}.${key}`, value] as [string, string]]
      : flat(value, `${start}.${key}`)
  );
}
const texts = new Map([...flat(own, 'compliance'), ...flat(rules, 'rules')]);
const say = sayIn('en', key => texts.get(key));

const audit = (
  fixture: RuleFixture,
  over: Partial<AuditFacts> = {}
): ReturnType<typeof auditOf> => {
  const book = bookOf(fixture);
  return auditOf(
    {
      book,
      decisions: null,
      personal: new Map([
        ['orders', ['customer', 'card_vault', 'address']],
        ['lending', ['borrower']],
      ]),
      service: null,
      at: 'NOW',
      since: null,
      record: 'all',
      unexplained: [],
      health: [],
      withoutKey: api => book.withoutKey(api),
      canTry: () => false,
      when: at => (at === 'NOW' ? 'now' : 'then'),
      day: day => `${day}`,
      ...over,
    },
    say
  );
};
const { small } = RULE_FIXTURES;
const untried = { ...small, tries: null };

describe('The first sheet for an auditor', () => {
  it('leaves no text without its words', () => {
    const { headline, holds, open } = audit(small);
    const all = [headline, ...[...holds, ...open].map(l => l.text + l.known)];
    for (const text of all) {
      expect(text).not.toMatch(/compliance\.|rules\.|\{\{|undefined/);
    }
  });

  it('never says tried where nothing was tried', () => {
    const { holds, open } = audit(untried);
    const known = [...holds, ...open].map(line => line.known);
    expect(known.filter(text => /^Tried/.test(text))).toEqual([]);
    expect(known).toContain('Worked out now');
    expect(open.find(({ id }) => id === 'no-key')?.known).toBe('Not tried');
    expect(holds.some(({ mark }) => mark === 'on')).toBe(false);
  });

  it('says of a call without a key what a try from a page found', () => {
    const { holds, open } = audit(untried, {
      withoutKey: () => ({ at: 'NOW', result: 'as-said' }),
    });
    expect(open.some(({ id }) => id === 'no-key')).toBe(false);
    expect(holds.some(({ id }) => id === 'no-key-refused')).toBe(true);
  });

  it('offers the try only where a press can do it', () => {
    const line = (canTry: boolean) =>
      audit(untried, { canTry: () => canTry }).open.find(
        ({ id }) => id === 'no-key'
      );
    expect(line(true)?.canTry).toBe(true);
    expect(line(false)?.canTry).toBeUndefined();
  });

  it('says of the record what the check of the baseline says', () => {
    const check = (over: object) =>
      recordedOf([{ id: 'platform.audit', ...over } as BaselineControl]);
    expect(check({ status: 'pass', code: 'logstash' })).toBe('all');
    expect(check({ status: 'fail', code: 'request_log_inside' })).toBe('calls');
    expect(check({ status: 'fail', code: 'request_log_stopped' })).toBe('gaps');
    expect(recordedOf([])).toBe('calls');

    const ids = (record: AuditFacts['record']) => {
      const { holds, open } = audit(small, { since: '2026-12-01', record });
      return [holds, open].map(lines =>
        lines.map(({ id }) => id).filter(id => id.startsWith('record'))
      );
    };
    expect(ids('all')).toEqual([['record'], []]);
    // One sentence says both, as the check does.
    expect(ids('calls')).toEqual([['record'], []]);
    expect(ids('gaps')).toEqual([[], ['record', 'record-inside']]);
  });

  it('asks why a column is marked not personal without a reason', () => {
    const { open } = audit(untried, {
      unexplained: [
        {
          id: 'lending.loans.note',
          service: 'lending',
          table: 'loans',
          column: 'note',
          decidedBy: 'Ada',
          decidedAt: 'THEN',
        } as MaskedColumn,
      ],
    });
    const line = open.find(({ id }) => id.startsWith('marked-'));
    expect(line?.text).toContain('loans.note');
    expect(line?.known).toBe('Marked so by Ada, then, without a reason');
  });

  it('keeps to the API that the report is about', () => {
    const { holds, open } = audit(untried, { service: 'lending' });
    const text = [...holds, ...open].map(line => line.text).join(' ');
    expect(text).toContain('borrower');
    expect(text).not.toContain('customer');
  });

  it('says in its headline what it is about', () => {
    expect(audit(small).headline).toMatch(/^All APIs: /);
    expect(audit(small, { service: 'lending' }).headline).toMatch(
      /^Branch lending: /
    );
  });

  it('says who gets likely health data, whatever API it is about', () => {
    const health = ['customer_archive', 'card_vault'].map(
      table =>
        ({
          id: `orders.${table}.note`,
          service: 'orders',
          table,
          column: 'note',
        }) as MaskedColumn
    );
    for (const service of [null, 'orders']) {
      const { holds } = audit(small, { service, health });
      const text = (id: string) => holds.find(one => one.id === id)?.text;
      expect(text('health-orders-customer_archive')).toBe(
        'Likely health data in customer_archive (note) goes as stored to Order dashboard and Data agent.'
      );
      expect(text('health-nobody')).toBe(
        'No key gets the likely health data in card_vault as stored.'
      );
    }
    const { holds } = audit(small, { service: 'lending', health });
    expect(holds.some(({ id }) => id.startsWith('health'))).toBe(false);
  });

  it('gives a reason only for real values', () => {
    const yes = (answer: string, id: number) => ({
      id,
      who: 'role:7',
      service: 'lending',
      kind: 'tax_id',
      by: 'Ada',
      until: null,
      due: false,
      stillSo: true,
      answer,
      why: 'Credit checks',
      saidOn: '2026-12-12',
    });
    const { holds } = audit(untried, {
      decisions: {
        deciders: [],
        questions: [],
        yes: [yes('real', 1), yes('covered', 2)],
        meta: { mail: 'ready' },
      } as Decisions,
    });
    expect(holds.find(({ id }) => id === 'yes-1')).toMatchObject({
      quote: 'Credit checks',
      known: 'Yes from Ada, 2026-12-12',
    });
    expect(holds.some(({ id }) => id === 'yes-2')).toBe(false);
  });

  it('names the agents that come in with a key of the rule', () => {
    const agents = jest.fn(
      (_api: string, _table: string | null, keys: string[]) =>
        keys.length ? ['Night helper'] : []
    );
    const { holds, open } = audit(small, { agents });
    const all = [...holds, ...open].map(({ text }) => text).join(' ');
    expect(agents).toHaveBeenCalled();
    expect(all).toContain('Night helper');
  });

  it('counts them among those who read real values, as every page does', () => {
    const plain = audit(small).headline;
    const agents = () => ['Night helper'];
    const said = audit(small, { agents }).headline;
    const callers = (text: string) => +(/(\d+) callers/.exec(text)?.[1] ?? 1);
    expect(callers(said)).toBe(callers(plain) + 1);
  });

  it('names what cannot be known, also without masking', () => {
    const { open, headline } = audit(RULE_FIXTURES.plain, {
      personal: new Map(),
    });
    expect(headline).toBe('All APIs: No personal data is known here yet.');
    expect(open.map(({ id }) => id)).toContain('outside');
  });
});

describe('commonStart', () => {
  it('is said once, and never takes the number itself', () => {
    expect(commonStart(['45 CFR 164.502(b)', '45 CFR 164.312(b)'])).toBe(
      '45 CFR'
    );
    expect(commonStart(['GDPR Art. 5(2)', 'PCI DSS 3.4'])).toBe('');
    expect(commonStart(['45 CFR 164.312(b)'])).toBe('45 CFR');
    expect(commonStart([])).toBe('');
  });
});
