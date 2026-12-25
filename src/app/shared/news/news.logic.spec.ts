import {
  Names,
  changesFromLog,
  changesFromRecords,
  changesFromReport,
  creditKeys,
  joinRepeats,
  listed,
  mergeChanges,
  newsFromChanges,
} from './news.logic';

const PRIYA = { ref: 'priya@example.org', name: 'Priya Shah' };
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
          name: 'Dana',
          email: 'dana@example.org',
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
    expect(item.text).toBe('Priya Shah changed the role Underwriting');
    expect(item.link).toBe('/api-connections/role-based-access/3');
  });

  it('counts several and leads to the filtered list', () => {
    const [item] = newsFromChanges(
      changesFromLog(
        ['A', 'B', 'C', 'D'].map((n, i) => role(i, `10:0${i}:00`, n)),
        names
      )
    );
    expect(item.text).toBe('Priya Shah changed 4 roles');
    expect(item.link).toBe('/activity');
    expect(item.query).toEqual({
      view: 'changes',
      type: 'role',
      by: PRIYA.ref,
    });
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
