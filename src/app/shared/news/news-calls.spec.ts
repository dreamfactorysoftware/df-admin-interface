import { Call, LoggedChange, Used } from '../calls/calls.types';
import { inOrder } from './news.logic';
import {
  KeyNow,
  Period,
  Rights,
  Trouble,
  causeOf,
  joinRefusals,
  periodOf,
  troubleNews,
  troubles,
  unseen,
} from './news-calls';

const NOON = new Date('2026-12-25T12:00:00Z').getTime();
const at = (minutes: number) => new Date(NOON + minutes * 60_000);
const call = (id: number, extra: Partial<Call> = {}): Call =>
  ({
    id,
    at: at(id),
    appId: 4,
    caller: 'Portal',
    user: null,
    agent: null,
    roleId: 3,
    role: 'Lending',
    service: 'lending',
    table: 'loan',
    resource: '_table/loan',
    verb: 'GET',
    status: 403,
    outcome: 'refused',
    reason: 'not_allowed',
    error: null,
    console: false,
    clientIp: '10.0.0.7',
    ...extra,
  }) as Call;
const key = (extra: Partial<KeyNow> = {}): KeyNow => ({
  name: 'Portal',
  active: true,
  builtIn: false,
  ...extra,
});
const keys = (extra: Partial<KeyNow> = {}) => new Map([[4, key(extra)]]);
/** Newest first, as the log gives them. */
const only = (calls: Call[], now = keys()): Trouble =>
  troubles([...calls].reverse(), true, now)[0];
/** Seven days before noon; `read` since the last visit. */
const span = (used: Partial<Used>[] | null = null): Period => ({
  start: at(-7 * 1440),
  words: 'in 7 days',
  used: used as Used[] | null,
  atLeast: false,
  read: at(-5),
});

describe('calls without an answer', () => {
  it('names the role that a refusal comes from', () => {
    const item = troubleNews(only([call(1)]), {}, 'Lending', key(), span());
    expect(item.detail).toContain('Its role Lending does not allow it.');
  });

  it('names the agent that called with the key', () => {
    const text = (calls: Call[]) =>
      troubleNews(only(calls), {}, 'Lending', key(), span());
    const by = (id: number, byAgent?: string) => call(id, { byAgent });
    const news = text([by(1, 'Data agent'), by(2, 'Data agent')]);
    expect(news.text).toBe(
      'Data agent, with the key Portal, was refused reading loan'
    );
    expect(news.detail).toMatch(/^2 calls with this key refused since /);
    // An app uses it as well, or the two have one name.
    for (const calls of [
      [by(1, 'Data agent'), by(2)],
      [by(1, 'Portal')],
      [by(1)],
    ]) {
      expect(text(calls).text).toBe('Portal was refused reading loan');
    }
  });

  it('names the key alone where only a part was the agent', () => {
    const line = (second?: string) =>
      joinRefusals(
        troubles(
          [
            call(2, { verb: 'DELETE', byAgent: 'Data agent' }),
            call(1, { byAgent: second }),
          ],
          true,
          keys()
        ).map(trouble => ({
          trouble,
          item: troubleNews(trouble, {}, 'Lending', key(), span()),
        })),
        span()
      ).map(({ text }) => text);
    expect(line('Data agent')).toEqual([
      'Data agent, with the key Portal, was refused deleting from loan',
    ]);
    expect(line()).toEqual(['Portal was refused deleting from loan']);
  });

  it('keeps apart a deleted key whose number was given again', () => {
    const now = keys({ createdAt: at(5) });
    const found = troubles([call(8), call(2, { caller: 'Trial' })], true, now);
    expect(found.map(({ name, count }) => [name, count])).toEqual([
      ['Portal', 1],
      ['Trial', 1],
    ]);
    const old = troubleNews(found[1], {}, 'Lending', undefined, span(), true);
    expect(old.tone).toBe('plain');
    expect(old.query).toMatchObject({ key: 4, until: '2026-12-25T12:05:00Z' });
    // The sums count both, so only what was read is counted.
    const used: Partial<Used>[] = [
      { appId: 4, service: 'lending', table: 'loan', verb: 'GET', refused: 9 },
    ];
    const own = troubleNews(found[0], {}, 'Lending', now.get(4), span(used));
    expect(own.detail).toContain('1 call refused');
  });

  it('puts equal ones together and leaves out what was tried from here', () => {
    const found = troubles(
      [
        call(9, { console: true }),
        call(8),
        call(7, { table: 'branch' }),
        call(6),
        call(5, { reason: 'signed_out' }),
      ],
      true,
      keys()
    );
    expect(found.map(t => [t.table, t.count])).toEqual([
      ['loan', 2],
      ['branch', 1],
    ]);
  });

  it('never says the same in two lines', () => {
    const calls = [
      call(9),
      call(8, { refusedTable: 'loan' }),
      call(7, { verb: 'PATCH' }),
      call(6, { verb: 'PUT' }),
      call(5, { table: null, resource: '_schema' }),
      call(4, { table: null, resource: '_proc/x', verb: 'POST' }),
      call(3, { outcome: 'failed', reason: null, status: 500 }),
      call(2, { outcome: 'failed', reason: null, status: 500, verb: 'POST' }),
    ];
    const lines = troubles(calls, true, keys()).map(
      t => [troubleNews(t, {}, 'Lending', key(), span()).text, t.count] as const
    );
    expect(lines).toEqual([
      ['Portal was refused reading loan', 2],
      ['Portal was refused changing loan', 2],
      ['Portal was refused on Lending', 2],
      ['Portal got errors from loan', 1],
      ['Portal got errors writing to loan', 1],
    ]);
  });

  it('leaves out what the person looking did, not what others did', () => {
    const by = (userId: number, user: string) =>
      call(userId, { appId: null, caller: null, userId, user });
    const found = troubles([by(8, 'Me'), by(7, 'Ann')], true, keys(), 8);
    expect(found.map(t => t.name)).toEqual(['Ann']);
  });

  it('counts the calls that its link opens, in 7 days', () => {
    const used = {
      appId: 4,
      service: 'lending',
      table: 'loan',
      verb: 'GET',
      refused: 13,
      failed: 4,
    } as Used;
    const sums = [
      used,
      { ...used, table: 'branch' },
      { ...used, verb: 'POST' as const },
      { ...used, appId: 5 },
    ];
    const news = (t: Trouble, now: Period) =>
      troubleNews(t, {}, 'Lending', key(), now);
    const refused = news(only([call(8)]), span(sums));
    expect(refused.detail).toBe(
      '26 calls refused in 7 days, Lending, 13 of them reads. Its role Lending does not allow it.'
    );
    expect(news(only([call(8)]), span([used])).detail).toBe(
      '13 calls refused in 7 days, Lending. Its role Lending does not allow it.'
    );
    expect(refused.query).toEqual({
      tests: 0,
      key: 4,
      api: 'lending',
      table: 'loan',
      outcome: 'refused',
    });
    const failing = only([call(8, { outcome: 'failed', status: 500 })]);
    expect(news(failing, span(sums)).detail).toBe(
      '4 errors in 7 days, Lending. The last answer was 500.'
    );
    const down = only([
      call(8, {
        outcome: 'failed',
        status: 500,
        error: 'SQLSTATE[HY000] […] Connection refused',
      }),
    ]);
    expect(news(down, span(sums))).toMatchObject({
      detail: '4 errors in 7 days, Lending. The last answer was 500.',
      reason: 'errors.dbUnreachable',
    });
    // Without the sums it is only known since the last visit, and the link
    // opens the same time.
    const own = news(only([call(8)]), span());
    expect(own.detail).toMatch(/^1 call refused since .+, Lending\. /);
    expect(own.query).toMatchObject({ since: '2026-12-25T11:55:00Z' });
  });

  it('counts longer than 7 days after a longer absence', () => {
    expect(periodOf(at(-60), at(-90))).toEqual({
      start: at(-90),
      words: 'in 7 days',
    });
    expect(periodOf(at(-90), at(-60))).toMatchObject({
      start: at(-90),
      words: expect.stringMatching(/^since /),
    });
  });

  it('finds what a busy caller pushed out of the newest calls', () => {
    const used = (over: object) =>
      ({
        appId: 5,
        service: 'lending',
        table: 'loan',
        verb: 'GET',
        refused: 3,
        failed: 0,
        limited: 0,
        lastAt: at(5),
        lastReason: 'not_allowed',
        ...over,
      }) as Used;
    const found = unseen(
      [
        used({ appId: 4, refused: 900 }),
        used({ lastRefusedAt: at(1) }),
        used({ appId: 6, refused: 0, failed: 2 }),
        used({ appId: 7, lastReason: 'signed_out' }),
        used({ appId: 8, refused: 0 }),
      ],
      [call(8), call(7)]
    );
    expect(found.map(u => [u.used.appId, u.outcome])).toEqual([
      [6, 'failed'],
      [5, 'refused'],
    ]);
  });

  it('needs somebody by the rule of the list of calls', () => {
    const once = only([call(1)]);
    const tables = ['Loan', 'branch'];
    const tone = (t: Trouble, proof: object) =>
      troubleNews(t, proof, 'Commercial lending', key(), span()).tone;
    expect(tone(once, { tables, look: false })).toBe('plain');
    const answered = call(0, { outcome: 'ok' });
    expect(tone(once, { answered, look: true })).toBe('needs');
    // Answered again since.
    const later = { ...answered, id: 5 };
    expect(tone(once, { answered: later, look: true })).toBe('plain');
    const often = only([call(1), call(3), call(9)]);
    expect(
      troubleNews(often, { tables: ['branch'] }, 'Lending', key(), span())
        .detail
    ).toMatch(/^3 calls refused since .+, Lending\. There is no table loan\.$/);
  });

  it('says how often a stopped key was refused, without alarm', () => {
    const calls = [
      call(2, { reason: 'key_off' }),
      call(1, { reason: 'key_off' }),
      call(0, { reason: 'not_allowed' }),
    ];
    const off = only(calls.slice(0, 2), keys({ active: false }));
    const news = (
      proof: object,
      now: KeyNow | undefined = key({ active: false }),
      gone = false
    ) =>
      troubleNews(
        off,
        { off: { rows: calls, before: null }, ...proof },
        '',
        now,
        span(),
        gone
      );
    expect(news({})).toMatchObject({
      kind: 'stopped',
      tone: 'plain',
      text: 'Portal is stopped. 2 calls refused in 7 days',
    });
    const cause = { who: 'Paula Reed', what: 'the key Portal', at: at(0.5) };
    expect(news({ cause })).toMatchObject({
      text: 'Portal is stopped. 2 calls refused since',
      query: { since: '2026-12-25T12:00:30Z' },
    });
    // One call is older than this stop.
    expect(news({ cause: { ...cause, at: at(1.5) } }).text).toBe(
      'Portal is stopped. 1 call refused since'
    );
    // Stopped before the time that was looked at.
    expect(news({ cause: { ...cause, at: at(-8 * 1440) } }).text).toBe(
      'Portal is stopped. 2 calls refused in 7 days'
    );
    expect(news({}, key()).text).toMatch(/^Portal runs again\. 2 calls/);
    // Without the list of keys nobody knows how it is now.
    expect(troubleNews(off, {}, '', undefined, span()).text).toMatch(
      /^Portal was stopped\. 2 calls refused since .+/
    );
    expect(troubleNews(off, {}, '', undefined, span(), true).text).toMatch(
      /^Portal was deleted\./
    );
  });

  it('says that a deleted key is used only when a call came after that', () => {
    const old = only([call(1, { reason: 'old_key' })], keys());
    const text = (gone: boolean, deletedAt?: Date) =>
      troubleNews(
        old,
        { deletedAt },
        '',
        gone ? undefined : key(),
        span(),
        gone
      ).text;
    expect(text(false)).toMatch(/^The old key of Portal is still being used\./);
    expect(text(true)).toMatch(/^Portal was deleted\. 1 call refused/);
    expect(text(true, at(2))).toMatch(/^Portal was deleted\. 1 call refused/);
    expect(text(true, at(0))).toMatch(
      /^Portal was deleted and is still being used\./
    );
  });

  it('gives no number for a key nobody knows', () => {
    const t = only([
      call(1, { appId: null, caller: null, reason: 'unknown_key' }),
    ]);
    const item = troubleNews(t, {}, 'Lending', undefined, span());
    expect(item.text).toBe('An unknown key was refused on Lending');
    expect(item.detail).toBe('From 10.0.0.7');
  });
});

it('asks nothing for a key that was deleted', () => {
  const found = only([call(1, { outcome: 'failed', status: 500 })]);
  const item = (gone: boolean) =>
    troubleNews(found, {}, '', undefined, span(), gone);
  expect([item(false).tone, item(true).tone]).toEqual(['needs', 'plain']);
  expect(item(true).query).toMatchObject({ key: 4, outcome: 'failed' });
});

it('puts what needs somebody before a refusal that does not', () => {
  const plain = troubleNews(only([call(5)]), {}, '', key(), span());
  const asks = { ...plain, kind: 'asks' as const, tone: 'needs' as const };
  expect(inOrder([plain, asks])).toEqual([asks, plain]);
});

it('puts everything else newest first, own changes last', () => {
  const line = (id: string, minutes: number, extra = {}) => ({
    ...troubleNews(only([call(5)]), {}, '', key(), span()),
    id,
    at: at(minutes),
    ...extra,
  });
  const items = [
    line('own', 9, { kind: 'changed', own: true }),
    line('refused', 1),
    line('later', 4),
    line('changed', 2, { kind: 'changed' }),
    line('needs', 0, { tone: 'needs' }),
    line('needs, newer', 3, { tone: 'needs' }),
  ];
  expect(inOrder(items).map(({ id }) => id)).toEqual([
    'needs, newer',
    'needs',
    'later',
    'changed',
    'refused',
    'own',
  ]);
});

describe('cause', () => {
  const grant = (verbMask = 1) => ({
    service: 'lending',
    component: '_table/loan/*',
    verbMask,
    requestorMask: 1,
  });
  const change = (
    id: number,
    changes: LoggedChange['changes'],
    extra: Partial<LoggedChange> = {}
  ): LoggedChange =>
    ({
      id,
      at: at(id),
      actorId: 2,
      actor: 'Paula Reed',
      via: null,
      type: 'role',
      recordId: 3,
      name: 'Lending',
      action: 'changed',
      changes,
      ...extra,
    }) as LoggedChange;
  const now = (rows = [] as ReturnType<typeof grant>[]): Rights => ({
    roleOf: new Map([[4, 3]]),
    roles: new Map([[3, { active: true, rows }]]),
  });
  const cause = (changes: LoggedChange[], rights = now()) =>
    causeOf(call(9), at(0), at(9), rights, changes, c => c.actor);
  const removed = { field: 'access', id: 1, old: grant(), new: null };

  it('names the change that took the call away', () => {
    expect(
      cause([
        change(6, [{ field: 'description', old: 'a', new: 'b' }]),
        change(4, [removed]),
      ])
    ).toEqual({ who: 'Paula Reed', what: 'the role Lending', at: at(4) });
  });

  it('says nothing about a change that did not', () => {
    const other = { ...grant(), component: '_table/branch/*' };
    expect(
      cause([change(4, [{ field: 'access', id: 1, old: other, new: null }])])
    ).toBeNull();
    // Outside the time between the last answer and the first refusal.
    expect(
      causeOf(call(9), at(5), at(9), now(), [change(4, [removed])], () => null)
    ).toBeNull();
  });

  it('says nothing when the log and the role do not add up', () => {
    const added = { field: 'access', id: 2, old: null, new: grant(31) };
    expect(cause([change(6, [added]), change(4, [removed])])).toBeNull();
  });

  it('follows a key to the role it had', () => {
    const rights: Rights = {
      roleOf: new Map([[4, 5]]),
      roles: new Map([
        [3, { active: true, rows: [grant()] }],
        [5, { active: true, rows: [] }],
      ]),
    };
    const moved = change(4, [{ field: 'role_id', old: 3, new: 5 }], {
      type: 'key',
      recordId: 4,
      name: 'Portal',
    });
    expect(cause([moved], rights)?.what).toBe('the key Portal');
  });

  it('says every kind of refusal of a key in one line, a write first', () => {
    const calls = [
      call(5, { table: 'ssn_vault', resource: '_table/ssn_vault' }),
      call(4, { table: 'ssn_vault', resource: '_table/ssn_vault' }),
      call(3, {
        table: 'ssn_vault',
        resource: '_table/ssn_vault',
        verb: 'POST',
      }),
      call(2, { table: null, resource: '_proc' }),
    ];
    const found = troubles(calls, true, keys()).map(trouble => ({
      trouble,
      item: troubleNews(trouble, {}, 'Lending', key(), span()),
    }));
    expect(found).toHaveLength(3);
    const [item, ...rest] = joinRefusals(found, span());
    expect(rest).toEqual([]);
    expect(item.text).toBe('Portal was refused adding to ssn_vault');
    expect(item.detail).toMatch(
      /^Also reading ssn_vault and GET lending\/_proc\. 4 calls refused .* in all\.$/
    );
    // It opens all of them, not only the first kind.
    expect(item.query).toMatchObject({ key: 4, api: 'lending' });
    expect(item.query).not.toHaveProperty('table');
  });

  it('names the number of one table inside that of the whole API', () => {
    const calls = [call(5, { verb: 'POST' }), call(4), call(3, { table: 'x' })];
    const row = (table: string, verb: string, refused: number) => ({
      appId: 4,
      service: 'lending',
      table,
      verb,
      refused,
    });
    const period = span([
      row('loan', 'GET', 5),
      row('loan', 'POST', 1),
      row('x', 'GET', 2),
    ] as Partial<Used>[]);
    const found = troubles(calls, true, keys()).map(trouble => ({
      trouble,
      item: troubleNews(trouble, {}, 'Lending', key(), period),
    }));
    expect(joinRefusals(found, period)[0].detail).toMatch(
      /8 calls refused in 7 days in all, 6 of them on loan\.$/
    );
  });
});
