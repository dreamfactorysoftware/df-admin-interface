import type { KeyLink } from '../shared/key-link/df-key-links.service';
import { aCall, aCaller, aChange } from '../shared/calls/calls-testing';
import { Say } from '../shared/rules/say';
import { isWaiting, reportOf, stepsOf } from './stop-words';
import {
  KeyNow,
  pathToTry,
  proofsIn,
  stopBefore,
  triedIn,
  turnsOf,
} from './stop.service';

const at = (hour: number, minute = 0) => new Date(2026, 11, 25, hour, minute);
const now = (extra: Partial<KeyNow> = {}): KeyNow => ({
  key: aCaller(),
  owner: null,
  deputy: null,
  stop: null,
  replaced: null,
  link: null,
  links: extra.link ? [extra.link] : [],
  turns: [],
  proofs: [],
  answered: null,
  agents: [],
  running: [],
  tried: null,
  called: null,
  ...extra,
});
const nothing = { made: null, mailed: [], refused: null };
const link = (extra: Partial<KeyLink>) =>
  ({
    id: 1,
    madeAt: '2026-12-25 20:20:00',
    openedAt: null,
    endedAt: null,
    state: 'open',
    ...extra,
  }) as KeyLink;
const keys = (known: KeyNow, here: Parameters<typeof stepsOf>[1] = nothing) =>
  stepsOf(known, here).map(({ key }) => key);

describe('What happened to a key', () => {
  const replaced = aChange({ type: 'key', at: at(20, 20) });

  it('is waited for until something calls with the new one', () => {
    const time = +at(21);
    expect(isWaiting(now({ replaced }), time)).toBe(true);
    expect(isWaiting(now({ replaced, called: at(20, 40) }), time)).toBe(false);
    expect(isWaiting(now(), time)).toBe(false);
    expect(
      isWaiting(now({ replaced, key: aCaller({ active: false }) }), time)
    ).toBe(false);
    expect(isWaiting(now({ replaced }), time + 15 * 86_400_000)).toBe(false);
  });

  it('is said in order, and what has not happened is not marked as done', () => {
    const steps = stepsOf(
      now({ replaced, stop: aChange({ at: at(20, 13) }), link: link({}) }),
      nothing
    );
    expect(steps.map(({ key, mark }) => [key, mark])).toEqual([
      ['stopped', undefined],
      ['newKey', undefined],
      ['notOpened', 'un'],
      ['notCalled', 'un'],
    ]);
  });

  it('says "refused" only where the old key was really tried', () => {
    const known = now({ replaced, stop: aChange({ at: at(20, 13) }) });
    expect(keys(known)).not.toContain('refused');
    const refused = { at: at(20, 13), status: 403 };
    // Both stay: that it was stopped, and that it is refused.
    expect(keys(known, { ...nothing, refused }).slice(0, 3)).toEqual([
      'stopped',
      'refused',
      'newKey',
    ]);
    expect(keys({ ...known, proofs: [refused] })).toContain('refused');
  });

  it('says what the new key got, from the log or from this page', () => {
    const answered = { at: at(20, 21), status: 200 };
    expect(keys(now({ replaced, answered }))).toContain('newAnswered');
    const said = (status: number | null) =>
      keys(now({ replaced }), {
        ...nothing,
        fresh: { at: at(20, 21), status },
      })[1];
    expect([said(200), said(403), said(null)]).toEqual([
      'newAnswered',
      'newRefused',
      'newSilent',
    ]);
  });

  it('loses no line when something more happens', () => {
    const turns = [
      { what: 'stopped', at: at(20, 13) },
      { what: 'newKey', at: at(20, 20) },
    ] as const;
    const proof = { at: at(20, 14), status: 403 };
    const known = now({ replaced, turns: [...turns], proofs: [proof] });
    const before = keys({ ...known, link: link({}), links: [link({})] });
    expect(before).toEqual([
      'stopped',
      'refused',
      'newKey',
      'notOpened',
      'notCalled',
    ]);
    // Opened, called with, and stopped and started once more.
    const links = [link({ openedAt: '2026-12-25 20:30:00', state: 'opened' })];
    expect(
      keys({
        ...known,
        links,
        called: at(20, 40),
        turns: [
          ...turns,
          { what: 'stopped', at: at(21) },
          { what: 'started', at: at(21, 5) },
        ],
      })
    ).toEqual([
      'stopped',
      'refused',
      'newKey',
      'fetched',
      'called',
      'stopped',
      'started',
    ]);
  });

  it('waits for nothing once the new key is stopped, too', () => {
    const known = now({
      replaced,
      key: aCaller({ active: false }),
      turns: [
        { what: 'newKey', at: at(20, 20) },
        { what: 'stopped', at: at(21) },
      ],
      // It would have worked for longer, had the key.
      links: [link({ state: 'key_changed', expiresAt: '2099-01-01 00:00:00' })],
    });
    const steps = stepsOf(known, nothing);
    expect(steps.map(({ key }) => key)).toEqual([
      'newKey',
      'stopped',
      'linkOver',
    ]);
    expect(steps[2].at).toEqual(at(21));
  });

  it('says what could not be read, and not that nothing came', () => {
    const stepOf = (unread: KeyNow['unread']) =>
      stepsOf(now({ replaced, unread }), nothing)
        .slice(1)
        .map(({ key, mark }) => [key, mark]);
    expect(stepOf([])).toEqual([
      ['notSent', 'un'],
      ['notCalled', 'un'],
    ]);
    expect(stepOf(['calls', 'links'])).toEqual([
      ['linksNotKnown', undefined],
      ['callsNotKnown', undefined],
    ]);
  });

  it('has a line for each link of a team', () => {
    const links = [
      link({ id: 1, openedAt: '2026-12-25 20:30:00', state: 'opened' }),
      link({ id: 2 }),
    ];
    expect(keys(now({ replaced, links }))).toEqual([
      'newKey',
      'fetched',
      'notOpened',
      'notCalled',
    ]);
  });

  it('tells a link that was opened from one that ran out', () => {
    expect(
      keys(now({ replaced, link: link({ openedAt: '2026-12-25 20:30:00' }) }))
    ).toContain('fetched');
    expect(
      keys(
        now({
          replaced,
          link: link({
            state: 'ended',
            endedAt: '2026-12-26 20:20:00',
          } as never),
        })
      )
    ).toEqual(['newKey', 'linkOver', 'notFetched', 'notCalled']);
  });

  it('takes a link from before the replacement for none', () =>
    expect(
      keys(now({ replaced, link: link({ madeAt: '2026-12-20 08:00:00' }) }))
    ).toContain('notSent'));

  it('makes a text of it without any key', () => {
    const say = Object.assign(() => [], {
      text: (key: string, fill?: object) =>
        [key.replace('stop.', ''), ...Object.values(fill ?? {})].join(' '),
      list: (items: string[]) => items.join(', '),
      has: () => true,
    }) as unknown as Say;
    const text = reportOf({
      name: 'Branch portal',
      steps: stepsOf(now({ replaced }), nothing),
      reach: { reads: ['loan'], writes: [], calls: [] },
      rest: 'and 1 API more',
      from: 'one address',
      others: '',
      before: { day: { calls: 12, atLeast: false }, last: at(20, 12) },
      say,
    });
    expect(text).toContain('report.day 12');
    expect(text).toContain('report.last ');
    expect(text.split('\n')[0]).toBe('report.title Branch portal');
    expect(text).toContain('report.read loan');
    expect(text).toContain('and 1 API more');
    expect(text).toContain('one address');
    expect(text).not.toContain(aCaller().apiKey + '\n');
  });
});

describe('turnsOf', () => {
  const change = (when: Date, field: string, value: unknown) =>
    aChange({
      type: 'key',
      at: when,
      changes: [{ field, old: null, new: value }],
    });

  it('says what was done to the key, oldest first, and nothing else', () => {
    const rows = [
      change(at(12), 'api_key', '***'),
      change(at(11), 'name', 'Branch portal'),
      change(at(10), 'is_active', true),
      change(at(9), 'is_active', false),
    ];
    expect(turnsOf(rows, +at(13)).map(({ what }) => what)).toEqual([
      'stopped',
      'started',
      'newKey',
    ]);
    expect(turnsOf(rows, +at(13) + 15 * 86_400_000)).toEqual([]);
  });
});

describe('pathToTry', () => {
  const row = (service: string, component: string, verbMask = 1) => ({
    service,
    component,
    verbMask,
    requestorMask: 1,
  });
  const api = (name: string, extra = {}) => ({
    id: 1,
    name,
    label: name,
    type: 'mysql',
    kind: 'tables' as const,
    on: true,
    tables: null,
    ...extra,
  });

  it('is a list the key could read, and never a row', () => {
    expect(pathToTry([row('db', '*')], [api('db')])).toBe('db/_schema');
    expect(pathToTry([row('db', '_table/loan/*')], [api('db')])).toBe(
      'db/_schema'
    );
  });

  it('is nothing that costs money, runs code, or is not its own', () => {
    const rows = [row('paid', '*'), row('script', '*')];
    expect(
      pathToTry(rows, [
        api('paid', { charged: true }),
        api('script', { kind: 'whole' }),
        api('db'),
      ])
    ).toBeNull();
  });
});

describe('proofsIn', () => {
  it('is the first refusal of the key itself after each stop', () => {
    const calls = [
      aCall({ at: at(15), status: 403, reason: 'key_off' }),
      aCall({ at: at(12), status: 403, reason: 'key_off' }),
      aCall({ at: at(11), status: 400, reason: 'old_key' }),
      aCall({ at: at(10), status: 403, reason: 'no_role' }),
    ];
    expect(proofsIn(calls, [at(9), at(14)])).toEqual([
      { at: at(11), status: 400 },
      { at: at(15), status: 403 },
    ]);
    expect(proofsIn(calls.slice(3), [at(9)])).toEqual([]);
  });
});

describe('triedIn', () => {
  it('counts calls and says each address once', () =>
    expect(
      triedIn([
        aCall({ at: at(9), clientIp: '10.0.0.4' }),
        aCall({ at: at(11), clientIp: '10.0.0.4' }),
        aCall({ at: at(10), clientIp: null }),
      ])
    ).toEqual({
      calls: 3,
      atLeast: false,
      lastAt: at(11),
      from: ['10.0.0.4'],
    }));

  it('says "at least" where one line stands for more', () =>
    expect(triedIn([aCall({ sampled: true })]).atLeast).toBe(true));
});

describe('stopBefore', () => {
  const stop = (when: Date) =>
    aChange({
      id: 1,
      type: 'key',
      at: when,
      changes: [{ field: 'is_active', old: true, new: false }],
    });
  const replaced = aChange({ id: 2, type: 'key', at: at(20, 20) });

  it('is the stop shortly before the new key', () => {
    expect(stopBefore([stop(at(20, 13))], replaced)?.at).toEqual(at(20, 13));
    expect(stopBefore([stop(new Date(2026, 11, 20))], replaced)).toBeNull();
    expect(stopBefore([stop(at(20, 13))], null)).toBeNull();
  });
});
