import {
  changesFromChangeLog,
  Names,
  changesFromLog,
  changesFromRecords,
  changesFromReport,
  creditKeys,
  joinRepeats,
  listed,
  mergeChanges,
  newsFromChanges,
  stillThere,
} from './news.logic';
import type { LoggedChange } from '../calls/calls.types';
import type { Change } from './news.types';

const PRIYA = { ref: 'paula@example.org', name: 'Paula Reed' };
const names: Names = {
  person: ref => (ref === PRIYA.ref || ref === 2 ? PRIYA : null),
  service: name =>
    name === 'claims'
      ? { label: 'Health claims', link: '/api/10' }
      : { label: name, link: null },
};
const log = (id: number, event: string, at: string, extra: object) => ({
  id,
  event_name: event,
  status: 'skipped',
  created_at: `2026-12-25T${at}.000000Z`,
  payload_sent: JSON.stringify({
    text: `:x: Role *modified*\n_by ${PRIYA.ref} · 2026-12-25 ${at} UTC_`,
    ...extra,
  }),
});
const role = (id: number, at: string, name = 'Underwriting', extra = {}) =>
  log(id, 'system.role.modified', at, {
    role_id: 3,
    role_name: name,
    ...extra,
  });

describe('changes', () => {
  it('reads who, what and the old and new values from the alert log', () => {
    const [c] = changesFromLog(
      [
        role(1, '10:00:00', 'Underwriting', {
          changes: [
            '• is_active: `true` → `false`',
            '• description: `∅` → `x_y`',
            '• config: _changed_',
          ],
        }),
      ],
      names
    );
    expect(c).toMatchObject({
      type: 'role',
      action: 'changed',
      name: 'Underwriting',
      by: PRIYA,
      link: '/api-connections/role-based-access/3',
      details: ['Switched off', 'description: ∅ → x_y', 'config: changed'],
    });
  });

  it('leaves out the system service, other events and broken entries', () => {
    expect(
      changesFromLog(
        [
          log(1, 'system.service.modified', '10:00:00', { service: 'system' }),
          log(2, 'system.agent.action', '10:00:00', { agent: 'a' }),
          { ...role(3, '10:00:00'), payload_sent: '{' },
          { ...role(4, '10:00:00'), payload_sent: null },
        ],
        names
      )
    ).toEqual([]);
  });

  it('shows a change once when two rules or two sources noted it', () => {
    const report = changesFromReport(
      [
        {
          id: 7,
          serviceName: 'claims',
          userEmail: PRIYA.ref,
          action: 'Service modified',
          createdDate: '2026-12-25T10:00:01.000000Z',
        },
      ],
      names
    );
    const service = { service: 'claims', changes: ['• label: `a` → `b`'] };
    const merged = mergeChanges([
      changesFromLog(
        [
          log(2, 'system.service.modified', '10:00:00', service),
          log(1, 'system.service.modified', '10:00:00', service),
        ],
        names
      ),
      report,
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ name: 'Health claims', by: PRIYA });
  });

  it('gives a replaced key a line of its own', () => {
    const change = (id: number, field: string) => ({
      id,
      at: new Date(2026, 11, 25, 10, id),
      batch: `${id}`,
      actorId: 2,
      actor: PRIYA.ref,
      via: null,
      type: 'key',
      recordId: 5,
      name: 'Dashboard',
      action: 'changed' as const,
      changes: [{ field, old: null, new: null }],
    });
    const news = newsFromChanges(
      changesFromChangeLog(
        [change(2, 'description'), change(1, 'api_key')],
        names
      )
    );
    expect(news.map(({ text }) => text).sort()).toEqual([
      'Paula Reed changed the key Dashboard',
      'Paula Reed replaced the key Dashboard',
    ]);
  });

  it('says that a link to a key was opened, not that the key changed', () => {
    const opened = (id: number, name: string) => ({
      id,
      at: new Date(2026, 11, 25, 10, id),
      batch: `${id}`,
      actorId: null,
      actor: null,
      via: 'link',
      type: 'key',
      recordId: id,
      name,
      action: 'changed' as const,
      changes: [
        { field: 'link', old: { state: 'open' }, new: { state: 'opened' } },
      ],
    });
    const say = (...rows: Array<ReturnType<typeof opened>>) =>
      newsFromChanges(changesFromChangeLog(rows, names)).map(
        ({ text, detail }) => [text, detail]
      );
    expect(say(opened(1, 'Dashboard'))).toEqual([
      ['The link to the key Dashboard was opened', undefined],
    ]);
    expect(say(opened(2, 'Export'), opened(1, 'Dashboard'))[0][0]).toBe(
      'The links to 2 keys were opened'
    );
  });

  it('says what the server covered by itself, without a person', () => {
    const column = { caller: 'Dashboard', column: 'claims.members.phone' };
    const rows: LoggedChange[] = [
      {
        id: 1,
        at: new Date(2026, 11, 29, 10),
        batch: '1',
        actorId: null,
        actor: null,
        via: null,
        origin: 'others_covered',
        type: 'masking',
        recordId: 'role:4 claims.members.phone',
        name: column.column,
        action: 'changed',
        changes: [
          {
            field: 'caller_column',
            old: { ...column, values: 'real' },
            new: { ...column, values: 'masked' },
          },
        ],
      },
    ];
    const [news] = newsFromChanges(changesFromChangeLog(rows, names));
    expect(news.text).toBe(
      'claims.members.phone is covered for Dashboard, because all other personal columns are'
    );
    expect(news.by).toBeUndefined();
  });

  it('reads created and edited from a record, but not a sign-in', () => {
    const at = (time: string) => `2026-12-25T${time}.000000Z`;
    const key = changesFromRecords(
      'key',
      [
        {
          id: 5,
          name: 'Portal',
          isActive: false,
          createdDate: at('08:00:00'),
          lastModifiedDate: at('09:00:00'),
          createdById: null,
          lastModifiedById: 2,
        },
      ],
      names
    );
    expect(key.map(c => [c.action, c.by, c.details])).toEqual([
      ['created', null, []],
      ['changed', PRIYA, ['Stopped now']],
    ]);
    const admin = changesFromRecords(
      'admin',
      [
        {
          id: 1,
          name: 'Dora',
          email: 'dora@example.org',
          createdDate: at('08:00:00'),
          lastModifiedDate: at('09:00:00'),
          lastLoginDate: '2026-12-25 09:00:00',
        },
      ],
      names
    );
    expect(admin.map(c => c.action)).toEqual(['created']);
  });

  it('credits a key made together with its role', () => {
    const changes = mergeChanges([
      changesFromLog(
        [
          log(1, 'system.role.created', '10:00:00', {
            role_id: 3,
            role_name: 'R',
          }),
        ],
        names
      ),
      changesFromRecords(
        'key',
        [{ id: 5, name: 'K', createdDate: '2026-12-25T10:00:00.000000Z' }],
        names
      ),
    ]);
    creditKeys(changes, new Map([['K', 3]]));
    expect(changes.find(c => c.type === 'key')?.by).toEqual(PRIYA);
  });

  it('does not link to a record that was deleted later', () => {
    const [deleted, edited] = mergeChanges([
      changesFromLog(
        [
          log(2, 'system.role.deleted', '11:00:00', {
            role_id: 3,
            role_name: 'Underwriting',
          }),
          role(1, '10:00:00'),
        ],
        names
      ),
    ]);
    expect(deleted.action).toBe('deleted');
    expect(edited.link).toBeNull();
  });

  it('joins edits of one record that follow each other', () => {
    const rows = mergeChanges([
      changesFromLog(
        [role(3, '12:00:30'), role(2, '12:00:00'), role(1, '11:59:00', 'B')],
        names
      ),
    ]);
    expect(joinRepeats(rows).map(c => [c.name, c.count])).toEqual([
      ['Underwriting', 2],
      ['B', 1],
    ]);
  });
});

describe('newsFromChanges', () => {
  it('names the one record and leads to it', () => {
    const [item] = newsFromChanges(
      changesFromLog([role(2, '10:10:00'), role(1, '10:00:00')], names)
    );
    expect(item.text).toBe('Paula Reed changed the role Underwriting');
    expect(item.link).toBe('/api-connections/role-based-access/3');
  });

  it('counts several and leads to the filtered list', () => {
    const [item] = newsFromChanges(
      changesFromLog(
        ['A', 'B', 'C', 'D'].map((n, i) => role(i, `10:0${i}:00`, n)),
        names
      )
    );
    expect(item.text).toBe('Paula Reed changed 4 roles');
    expect(item.link).toBe('/activity');
    expect(item.query).toEqual({
      view: 'changes',
      type: 'role',
      by: PRIYA.ref,
    });
  });

  it('names the changes of the reader as their own, in one line', () => {
    const changes = changesFromLog(
      [
        role(1, '10:00:00', 'A'),
        role(2, '10:05:00', 'B'),
        log(3, 'system.service.modified', '10:09:00', { service: 'claims' }),
      ],
      names
    );
    const own = (rows: Change[]) =>
      newsFromChanges(rows, PRIYA.ref).map(({ text }) => text);
    expect(own(changes)).toEqual(['3 changes by you']);
    // One press is one entry in the list of changes, too.
    const [first, ...rest] = changes;
    const press = rest.map(c => ({ ...c, press: 'p' }));
    expect(own([first, ...press])).toEqual(['2 changes by you']);
    expect(own([{ ...first, elsewhere: 'over the API' }, ...rest])).toEqual([
      '3 changes by you, 1 over the API',
    ]);
    const elsewhere = 'over the API';
    expect(
      newsFromChanges(
        changes.map(c => ({ ...c, elsewhere })),
        PRIYA.ref
      )
    ).toEqual([
      expect.objectContaining({
        text: '3 changes with your account over the API',
        detail: expect.stringContaining('Health claims'),
        own: true,
        at: new Date('2026-12-25T10:09:00Z'),
        query: { view: 'changes', by: PRIYA.ref },
      }),
    ]);
  });

  it('says nothing of what was taken back by the same person', () => {
    const row = (id: number, more: object) =>
      ({ id, actorId: 1, ...more }) as LoggedChange;
    const undone = { id: 2, at: new Date(), actorId: 1, actor: 'Dora' };
    const first = row(1, { undone });
    expect(stillThere([row(2, { undoes: 1 }), first, row(3, {})])).toEqual([
      row(3, {}),
    ]);
    const other = row(2, { undoes: 1, actorId: 7 });
    expect(stillThere([other, first])).toEqual([other]);
  });

  it('says what happened when nobody is named', () => {
    const [item] = newsFromChanges(
      changesFromRecords(
        'limit',
        [{ id: 1, name: 'Hourly', createdDate: '2026-12-25 10:00:00' }],
        names
      )
    );
    expect(item.text).toBe('The rate limit Hourly was created');
  });
});

it('lists names in one breath', () => {
  expect(listed(['A'])).toBe('A');
  expect(listed(['A', 'B', 'A'])).toBe('A and B');
  expect(listed(['A', 'B', 'C', 'D'])).toBe('A, B, C and D');
  expect(listed(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
});
