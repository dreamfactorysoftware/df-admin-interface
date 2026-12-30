import { aChange } from './calls-testing';
import {
  changeLines,
  changeRows,
  changeLink,
  changeTitle,
  changedBy,
} from './change-words';

const row = (component: string, verbMask: number, extra: object = {}) => ({
  serviceId: 10,
  service: 'claims',
  component,
  verbMask,
  requestorMask: 3,
  filters: [],
  ...extra,
});
const access = (...pairs: Array<[object | null, object | null]>) =>
  changeLines(
    aChange({
      changes: pairs.map(([old, now]) => ({ field: 'access', old, new: now })),
    })
  );

describe('words for a change', () => {
  it('shows the old and the new text of a meaning', () => {
    const change = aChange({
      type: 'meaning',
      name: 'Open claim',
      action: 'changed',
      changes: [
        { field: 'status', old: 'approved', new: 'draft' },
        { field: 'definition.meaning', old: 'Not paid', new: 'Not decided' },
      ],
    });
    expect(changeTitle(change)).toBe('Changed meaning');
    expect(changeLines(change)).toEqual([
      'Status: approved, now draft',
      'Means: Not paid, now Not decided',
    ]);
    expect(changeLink(change)).toBe('/ai/semantic-catalog');
    expect(
      changeLines(
        aChange({
          type: 'meaning',
          action: 'created',
          changes: [
            { field: 'kind', old: null, new: 'term' },
            { field: 'definition.meaning', old: null, new: 'Not paid' },
          ],
        })
      )
    ).toEqual(['Means: Not paid']);
  });

  it('writes the rights of a role the way people say them', () => {
    expect(
      access([row('_table/members/*', 1), row('_table/members/*', 13)])
    ).toEqual(['Can now change members in claims']);
    expect(access([null, row('_table/members/*', 1)])).toEqual([
      'Can now read members in claims',
    ]);
    expect(access([row('_table/*', 31), null])).toEqual([
      'Can no longer read, write and delete in every table in claims',
    ]);
    expect(
      access([null, row('*', 31, { service: null, serviceId: null })])
    ).toEqual(['Can now read, write and delete everything in every API']);
  });

  it('says that a role may use the tools of an MCP server', () => {
    const lines = (old: object | null, now: object | null) =>
      changeLines(aChange({ changes: [{ field: 'access', old, new: now }] }), {
        role: () => null,
        hasTools: api => api === 'claims',
      });
    expect(lines(null, row('*', 31))).toEqual([
      'Can now use the tools of claims',
    ]);
    expect(lines(row('*', 31), null)).toEqual([
      'Can no longer use the tools of claims',
    ]);
    expect(lines(null, row('*', 1, { service: 'crm' }))).toEqual([
      'Can now read everything in crm',
    ]);
  });

  it('says what a new role can do like the title of Give access', () => {
    const made = (...rows: object[]) =>
      changeLines(
        aChange({
          action: 'created',
          changes: rows.map(now => ({ field: 'access', old: null, new: now })),
        })
      );
    expect(
      made(
        row('_table/claims/*', 1),
        row('_table/members/*', 1),
        row('_table/', 1)
      )
    ).toEqual([
      'Can only read claims and members in claims',
      'Can also read the list of table names in claims',
    ]);
    expect(made(row('_table/*', 15))).toEqual([
      'Can read and write every table in claims',
    ]);
  });

  it('does not take the list of table names for the tables', () => {
    expect(access([null, row('_table/', 1)])).toEqual([
      'Can now read the list of table names in claims',
    ]);
    expect(access([null, row('_schema/members/*', 1)])).toEqual([
      'Can now read the structure of members in claims',
    ]);
  });

  it('says a place once, however many rows describe it', () => {
    expect(
      access(
        [null, row('_table/members', 1)],
        [null, row('_table/members/*', 1)]
      )
    ).toEqual(['Can now read members in claims']);
    expect(
      access(
        [row('_table/members/*', 1), null],
        [null, row('_table/members/*', 17)]
      )
    ).toEqual(['Can now delete in members in claims']);
  });

  it('knows the other ways to say every table, and the API description', () => {
    expect(
      access(
        [null, row('_table/*', 1)],
        [null, row('_table/*/*', 1)],
        [null, row('_spec', 1)]
      )
    ).toEqual([
      'Can now read every table in claims',
      'Can now read the API description in claims',
    ]);
  });

  it('uses the names that were noted with a number', () => {
    const role = { field: 'role_id', old: 2, new: 3 };
    expect(
      changeLines(
        aChange({
          type: 'key',
          changes: [{ ...role, oldName: 'Lending app', newName: 'Partner' }],
        })
      )
    ).toEqual(['Role: Lending app, now Partner']);
  });

  it('says that a role is always covered', () => {
    const masked = { roleId: 7, role: 'Reader' };
    const said = (old: object | null, now: object | null) =>
      changeLines(
        aChange({
          type: 'masking',
          changes: [{ field: 'role_masked', old, new: now }],
        })
      );
    expect(said(null, masked)).toEqual(['Reader: always covered now']);
    expect(said(masked, null)).toEqual(['Reader: no longer always covered']);
  });

  it('says who is covered always, AI included', () => {
    const said = (field: string, old: unknown, now: unknown) =>
      changeLines(
        aChange({ type: 'masking', changes: [{ field, old, new: now }] })
      );
    expect(said('ai_admins_masked', false, true)).toEqual([
      'AI signed in as an administrator: always covered now',
    ]);
    expect(said('admins_masked', true, false)).toEqual([
      'Administrators: no longer always covered',
    ]);
    expect(
      changeLines(
        aChange({
          type: 'masking',
          changes: [
            {
              field: 'column_format',
              id: 'claims.visits.seen_on',
              old: null,
              new: 'year_month',
            },
          ],
        })
      )
    ).toEqual(['visits.seen_on: now shown as year and month']);
    expect(said('role_ai_masked', null, { roleId: 7, role: 'Reader' })).toEqual(
      ['AI with the role Reader: covered values now']
    );
  });

  it('names who gets a column masked, and who gets the rest', () => {
    const said = (field: string, old: unknown, now: unknown) =>
      changeLines(
        aChange({
          type: 'masking',
          changes: [{ field, old, new: now } as never],
        })
      );
    const caller = 'Claims board';
    const column = 'claims.visits.ssn';
    expect(
      said(
        'caller_column',
        { caller, column, values: null },
        { caller, column, values: 'masked' }
      )
    ).toEqual([
      'claims.visits.ssn for Claims board: like the rest of Claims board, now covered values',
    ]);
    expect(
      said('caller', { caller, values: 'real' }, { caller, values: 'masked' })
    ).toEqual(['Claims board: real values, now covered values']);
    expect(said('new_keys', 'real', 'masked')).toEqual([
      'New keys: real values, now covered values',
    ]);
    expect(
      said('new_keys', { column, values: 'real' }, { column, values: 'masked' })
    ).toEqual([
      'claims.visits.ssn for new keys and scripts: real values, now covered values',
    ]);
  });

  it('says how one caller gets a column in the words of the choice', () => {
    const at = { caller: 'Board', column: 'claims.visits.note' };
    const now = (values: string) =>
      changeLines(
        aChange({
          type: 'masking',
          changes: [
            {
              field: 'caller_column',
              old: { ...at, values: 'real' },
              new: { ...at, values },
            } as never,
          ],
        })
      )[0].replace(/^.*, now /, '');
    expect(
      [
        'held',
        'format:nothing',
        'format:null',
        'format:redact',
        'format:token',
        'format:year_month',
      ].map(now)
    ).toEqual([
      'held back until decided',
      'nothing, an id covered',
      'nothing',
      'covered, a number as nothing',
      'covered values',
      'shown as year and month',
    ]);
  });

  it('says a decision for everybody once, without the kind that ended', () => {
    const changes = [
      { field: 'decision', old: null, new: 'not_sensitive' },
      { field: 'class', old: 'free_text_pii', new: null },
    ];
    expect(changeLines(aChange({ type: 'masking', changes }))).toEqual([
      'For everybody: what the scan says, now not personal',
    ]);
    expect(
      changeLines(
        aChange({
          type: 'masking',
          changes: [
            { field: 'decision', old: null, new: 'masked' },
            { field: 'class', old: null, new: 'free_text_pii' },
          ],
        })
      )
    ).toEqual([
      'For everybody: what the scan says, now personal',
      'Kind of data: now free text',
    ]);
  });

  it('tells a filter and a kind of caller from a right', () => {
    const filters = [{ name: 'state', operator: '=', value: 'TX' }];
    expect(
      access([
        row('_table/members/*', 1),
        row('_table/members/*', 1, { filters }),
      ])
    ).toEqual(['members in claims: now only some rows']);
    expect(
      access([
        row('_table/members/*', 1),
        row('_table/members/*', 1, { requestorMask: 1 }),
      ])
    ).toEqual(['members in claims: for apps and scripts, now for apps']);
  });

  it('writes old and new value', () => {
    const lines = (type: string, field: object) =>
      changeLines(aChange({ type, changes: [field as never] }), {
        role: id => (id === 3 ? 'Lending app' : null),
      });
    expect(lines('limit', { field: 'rate', old: 60, new: 600 })).toEqual([
      'Calls allowed: 60, now 600',
    ]);
    expect(lines('key', { field: 'role_id', old: 3, new: 9 })).toEqual([
      'Role: Lending app, now #9',
    ]);
    expect(lines('key', { field: 'is_active', old: true, new: false })).toEqual(
      ['Stopped']
    );
    expect(lines('api', { field: 'is_active', old: 0, new: 1 })).toEqual([
      'Switched on',
    ]);
    expect(lines('api', { field: 'description', old: null, new: 'x' })).toEqual(
      ['Description: now x']
    );
    expect(
      lines('script', { field: 'content', lines: true, old: 12, new: 14 })
    ).toEqual(['Content: 12 lines, now 14 lines']);
  });

  it('says who gets which values', () => {
    const role = { roleId: 8, role: 'Underwriters', enabled: true };
    const lines = (type: string, field: object) =>
      changeLines(aChange({ type, changes: [field as never] }));
    expect(
      lines('masking', {
        field: 'role',
        old: { ...role, scope: 'all' },
        new: null,
      })
    ).toEqual(['Underwriters: real values, now covered values']);
    expect(
      lines('masking', { field: 'decision', old: null, new: 'not_sensitive' })
    ).toEqual(['For everybody: what the scan says, now not personal']);
    expect(
      lines('user', {
        field: 'app_role',
        old: null,
        new: { app: 'Portal', role: 'Underwriters' },
      })
    ).toEqual(['Role for Portal: none, now Underwriters']);
  });

  it('says what new keys and administrators get now', () => {
    const lines = (field: object, byCaller = true) =>
      changeLines(aChange({ type: 'masking', changes: [field as never] }), {
        role: () => null,
        byCaller,
      });
    const mode = { field: 'mode', old: 'off', new: 'on' };
    expect(lines(mode)).toEqual(['New keys: real values, now covered values']);
    expect(lines(mode, false)).toEqual(['Mode: off, now on']);
    expect(lines({ field: 'admins', old: 'none', new: 'all' })).toEqual([
      'Administrators: covered values, now real values',
    ]);
    // Nothing is set for the role any more.
    const old = { role_id: 8, role: 'Web', enabled: true, scope: 'all' };
    expect(lines({ field: 'role', old, new: null })).toEqual([
      'Web: real values, now like new keys',
    ]);
  });

  it('never needs the value of a secret', () => {
    expect(
      changeLines(
        aChange({ type: 'key', changes: [{ field: 'api_key', secret: true }] })
      )
    ).toEqual(['Got a new key, the old one ended']);
    expect(
      changeLines(
        aChange({ type: 'api', changes: [{ field: 'password', secret: true }] })
      )
    ).toEqual(['Password changed']);
  });

  it('tells a one-time link from a change to the key', () => {
    const opened = aChange({
      type: 'key',
      actor: null,
      actorId: null,
      via: 'link',
      changes: [
        {
          field: 'link',
          id: 2,
          old: { state: 'open' },
          new: { state: 'opened' },
        },
      ],
    });
    expect(changeTitle(opened)).toBe('Opened one-time link to key');
    expect(changeLines(opened)).toEqual([]);
    expect(changedBy(opened)).toBe('Somebody with the link');
  });

  it('says how long the old key goes on', () => {
    const until = { field: 'old_key_until', old: null };
    const replaced = (at: string | null) =>
      changeLines(
        aChange({
          type: 'key',
          changes: [
            { field: 'api_key', secret: true },
            { ...until, new: at },
          ],
        })
      );
    const [line, ...others] = replaced('2026-12-27 16:08:56');
    expect(others).toEqual([]);
    expect(line).toMatch(/^Got a new key, the old one works until \w+/);
    expect(line).not.toContain('2026-12-27');
    expect(replaced(null)).toEqual(['Got a new key, the old one ended']);
    expect(
      changeLines(
        aChange({
          type: 'key',
          changes: [{ ...until, old: '2026-12-27 16:08:56', new: null }],
        })
      )
    ).toEqual(['The old key ended']);
    // Ended by hand: its end is the time of the change.
    expect(
      changeLines(
        aChange({
          type: 'key',
          at: new Date('2026-12-26T18:22:40Z'),
          changes: [
            {
              ...until,
              old: '2026-12-27 18:22:30',
              new: '2026-12-26 18:22:40',
            },
          ],
        })
      )
    ).toEqual(['The old key ended']);
  });

  it('keeps to what matters when something is new', () => {
    const change = aChange({
      type: 'limit',
      action: 'created',
      changes: [
        { field: 'rate', old: null, new: 60 },
        { field: 'key_text', old: null, new: 'x' },
      ],
    });
    expect(changeLines(change)).toEqual(['Calls allowed: 60']);
    expect(changeLines(change, undefined, true)).toHaveLength(2);
  });

  it('says what a deleted role allowed, and an object without its code', () => {
    const row = {
      service: 'claims',
      component: '_table/*',
      verbMask: 1,
      requestorMask: 3,
    };
    expect(
      changeLines(
        aChange({
          action: 'deleted',
          changes: [{ field: 'access', old: row, new: null }],
        })
      )
    ).toEqual(['Could only read every table in claims']);
    const rule = { match: 'name', pattern: 'tax', note: null };
    expect(
      changeLines(
        aChange({
          type: 'masking',
          changes: [{ field: 'rule', old: null, new: rule }],
        })
      )
    ).toEqual(['Rule: now match name, pattern tax']);
  });

  it('says what the server covered by itself, for whom and why', () => {
    const covered = (...pairs: Array<[string, string]>) =>
      aChange({
        type: 'masking',
        actor: null,
        origin: 'others_covered',
        changes: pairs.map(([caller, column]) => ({
          field: 'caller_column',
          old: { caller, column, values: 'real' },
          new: { caller, column, values: 'masked' },
        })),
      });
    const one = covered(['Dashboard', 'claims.members.phone']);
    expect(changedBy(one)).toBe('The server');
    expect(changeLines(one)).toEqual([
      'claims.members.phone is covered for Dashboard, because all other personal columns are',
    ]);
    // Opened, it is before and after like any other.
    expect(changeRows(one, { role: () => null })).toEqual([
      {
        what: 'claims.members.phone for Dashboard',
        before: 'real values',
        after: 'covered values',
      },
    ]);
    expect(
      changeLines(covered(['Dashboard', 'a'], ['Batch', 'a'], ['Batch', 'b']))
    ).toEqual([
      'a is covered for Dashboard, because all other personal columns are',
      'a and b are covered for Batch, because all other personal columns are',
    ]);
    expect(
      changeLines(
        covered(
          ...['a', 'b', 'c', 'd'].map((c): [string, string] => ['Batch', c])
        )
      )
    ).toEqual([
      'a, b and 2 more are covered for Batch, because all other personal columns are',
    ]);
  });

  it('names who did it', () => {
    expect(changedBy(aChange())).toBe('Rob Patel');
    expect(changedBy(aChange({ actorId: 3 }), 3)).toBe('You');
    const ai = aChange({ origin: 'ai_client', client: 'Claude', actorId: 3 });
    expect(changedBy(ai)).toBe('Claude, for Rob Patel');
    expect(changedBy(ai, 3)).toBe('Claude, for you');
    expect(changedBy({ ...ai, client: null })).toBe(
      'An AI client, for Rob Patel'
    );
    expect(changedBy(aChange({ actorId: 3 }), 4)).toBe('Rob Patel');
    // Among several administrators, "You" would say nothing to the others.
    expect(changedBy(aChange({ actorId: 3 }), 3, true)).toBe('Rob Patel (you)');
    expect(changedBy(aChange({ via: 'Deploy' }))).toBe(
      'Rob Patel, with the key Deploy'
    );
    expect(changedBy(aChange({ actor: null, via: 'console' }))).toBe(
      'The command line'
    );
    expect(changedBy(aChange({ actor: null, type: 'masking' }))).toBe('Scan');
    expect(changedBy(aChange({ via: 'scan' }))).toBe('Rob Patel, by a scan');
    expect(changedBy(aChange({ actor: null }))).toBeNull();
  });

  it('links to what still exists', () => {
    expect(changeTitle(aChange())).toBe('Changed role');
    expect(changeLink(aChange())).toBe('/api-connections/role-based-access/7');
    expect(changeLink(aChange({ action: 'deleted' }))).toBeNull();
    expect(changeTitle(aChange({ type: 'mcp', action: 'deleted' }))).toBe(
      'Deleted MCP server'
    );
  });

  it('gives an opened change as before and after', () => {
    const rows = (change: Parameters<typeof aChange>[0]) =>
      changeRows(aChange(change), { role: () => null });
    expect(
      rows({
        changes: [
          {
            field: 'access',
            old: row('_table/members/*', 1),
            new: row('_table/members/*', 15),
          },
          { field: 'description', old: 'a', new: 'x'.repeat(100) },
        ],
      })
    ).toEqual([
      {
        what: 'members in claims',
        before: 'read',
        after: expect.stringContaining('read'),
      },
      { what: 'Description', before: 'a', after: 'x'.repeat(100) },
    ]);
    expect(
      rows({
        action: 'deleted',
        changes: [{ field: 'rate', old: 60, new: null }],
      })
    ).toEqual([{ what: 'Calls allowed', before: '60', after: '' }]);
    expect(
      rows({
        type: 'key',
        changes: [{ field: 'is_active', old: false, new: true }],
      })
    ).toEqual([{ what: 'State', before: 'stopped', after: 'running' }]);
  });

  it('says in an opened change for whom and for which rows, too', () => {
    const rows = (old: object | null, now: object | null) =>
      changeRows(aChange({ changes: [{ field: 'access', old, new: now }] }), {
        role: () => null,
      }).map(({ before, after }) => [before, after]);
    const loan = (extra: object, mask = 1) => row('_table/loan/*', mask, extra);
    expect(rows(loan({ requestorMask: 1 }), loan({}))).toEqual([
      ['read, for apps', 'read, for apps and scripts'],
    ]);
    expect(rows(loan({}), loan({ filters: [{ name: 'a' }] }))).toEqual([
      ['read, every row', 'read, only some rows'],
    ]);
    expect(
      rows(
        loan({ filters: [{ name: 'a' }] }),
        loan({ filters: [{ name: 'b' }] })
      )
    ).toEqual([['read, only some rows', 'read, other rows than before']]);
    // What did not change is not said.
    expect(rows(loan({}), loan({}, 3))).toEqual([['read', 'read and add to']]);
    expect(rows(null, loan({ requestorMask: 1 }))).toEqual([
      ['nothing', 'read'],
    ]);
  });
});
