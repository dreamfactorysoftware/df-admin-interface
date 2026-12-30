import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import type { Gets } from '../shared/access/real-values';
import {
  reads,
  realValues,
  valuesCaller,
} from '../shared/access/real-values.fixture';
import {
  backTo,
  checkFix,
  columnsOf,
  countLater,
  firstQuestion,
  grantHours,
  isOnServer,
} from './check-fix';
import { control, detail } from './compliance-testing';

const NOW = Date.parse('2026-10-01T00:00:00Z');
/** One table with one column of that class. */
const reading = (cls: string, gets: Gets) => {
  const table = reads('crm', 'people', { value: gets });
  table.columns[0].class = cls;
  return [table];
};
const facts = {
  access: {
    ai: 'same_as_admins',
    admins: {
      mode: 'selected',
      available: [],
      grants: [
        { adminId: 1, name: 'Ada', email: '', expiresAt: null },
        {
          adminId: 2,
          name: 'Ben',
          email: '',
          expiresAt: '2026-10-01T02:00:00Z',
        },
      ],
    },
    roles: [
      { roleId: 7, name: 'Billing', enabled: true, scope: 'all' },
      { roleId: 8, name: 'Old', enabled: false, scope: 'all' },
    ],
  },
  values: realValues([
    valuesCaller('key', 1, {
      name: 'Portal',
      role: 'Billing',
      reads: reading('national_id', 'real'),
    }),
    valuesCaller('key', 2, {
      name: 'Other',
      role: 'Read',
      values: 'masked',
      reads: reading('date_of_birth', 'masked'),
    }),
    valuesCaller('agent', 'mcp:9:key:1', {
      name: 'Bot',
      reads: reading('email', 'real'),
    }),
    valuesCaller('admins', 'admins', {
      name: 'Administrators',
      reads: reading('email', 'real'),
    }),
  ]),
} as unknown as MaskingFacts;
const formats = { year: 'Year, rest covered', token: 'Stand-in' };

const fix = (id: string, title = '', changes = detail().changes) =>
  checkFix(
    control({ id, title, status: 'fail' }),
    detail({ changes }),
    facts,
    formats,
    NOW
  );

describe('fix of one check', () => {
  it('AI and admins: one setting, and who gets real values', () => {
    expect(fix('access.ai')).toEqual(
      expect.objectContaining({ access: { ai: 'masked' }, affected: ['Bot'] })
    );
    expect(fix('access.admins_all')).toEqual(
      expect.objectContaining({
        access: { admins: { mode: 'selected' } },
        affected: ['Administrators'],
      })
    );
  });

  it('shortens only the grants that last too long', () => {
    const got = fix(
      'access.grant_expiry',
      'Admin grants expire within 8 hours'
    );
    expect(got?.access?.admins?.grants).toEqual([
      { adminId: 1, duration: '8h' },
      { adminId: 2 },
    ]);
    expect(got?.affected).toEqual(['Ada']);
    expect(grantHours('no number')).toBeNull();
  });

  it('narrows the roles that see everything and names their keys', () => {
    const got = fix('access.roles_restricted');
    expect(got?.access?.roles).toEqual([
      { roleId: 7, enabled: true, scope: 'except_restricted' },
    ]);
    expect(got?.affected).toEqual(['Portal']);
  });

  it('sets the format the baseline names, or offers nothing', () => {
    const text = 'Date of birth: mask as Year, rest covered (now Stand-in).';
    const got = fix('masking.format', '', [
      { id: 'rule:0', text: 'Add a detection rule' },
      { id: 'format:date_of_birth', text },
    ]);
    expect(got?.masks).toEqual([{ class: 'date_of_birth', format: 'year' }]);
    expect(got?.affected).toEqual(['Other']);
    expect(
      fix('masking.format', '', [{ id: 'format:age', text: 'Something else' }])
    ).toBeNull();
  });

  it('knows what only the server can change', () => {
    expect(isOnServer(control({ id: 'platform.https' }))).toBe(true);
    expect(isOnServer(control({ id: 'access.ai' }))).toBe(false);
    expect(fix('platform.https')).toBeNull();
  });
});

describe('what comes first for a check', () => {
  const people = (gets: Gets) => [reads('crm', 'people', { ssn: gets })];
  const values = (newKeys: 'real' | 'masked', byColumn = true) =>
    realValues(
      [
        valuesCaller('key', 4, { roleId: 7, reads: people('real') }),
        valuesCaller('admins', 'admins', { reads: people('real') }),
        valuesCaller('agent_as_admin', 'admins', { reads: people('real') }),
      ],
      { newKeys, byColumn }
    );
  const first = (id: string, code: string, given = values('real')) =>
    firstQuestion(control({ id, code, status: 'fail' }), given);

  it('is new keys, where a setting does nothing before', () => {
    expect(first('access.roles_restricted', 'waits_for_masking')).toEqual({
      defaults: 'newKeys',
      to: 'masked',
    });
    expect(first('access.ai', 'same_as_admins')).toEqual({
      defaults: 'both',
      to: 'masked',
    });
  });

  it('is the row of the administrators, whatever new keys get', () => {
    expect(first('access.admins_all', 'waits_for_masking')).toMatchObject({
      caller: { kind: 'admins' },
      to: 'masked',
    });
  });

  it('is the row whose single columns keep the check open', () => {
    expect(
      first('access.roles_restricted', 'some_columns', values('masked'))
    ).toMatchObject({ caller: { kind: 'key', id: '4' } });
  });

  it('is nothing on servers that cannot show the effect', () => {
    expect(
      first('access.ai', 'same_as_admins', values('real', false))
    ).toBeNull();
    expect(first('platform.https', 'no_https')).toBeNull();
  });

  it('tells which changes of a baseline count later', () => {
    const changes = ['ai', 'admins_mode', 'rule:0'].map(id => ({
      id,
      text: id,
    }));
    const later = (now: 'real' | 'masked') =>
      countLater(changes, values(now)).map(({ id }) => id);
    expect(later('real')).toEqual(['ai', 'admins_mode']);
    expect(later('masked')).toEqual([]);
  });

  it('knows the way back from a fix of roles', () => {
    const fix = checkFix(
      control({ id: 'access.roles_restricted', status: 'fail' }),
      detail(),
      facts,
      {}
    )!;
    expect(backTo(fix, facts.access)).toEqual({
      roles: [{ roleId: 7, enabled: true, scope: 'all' }],
    });
  });
});

describe('columnsOf', () => {
  const all = [
    { column: 'email', class: 'email', verdict: 'personal' },
    { column: 'plan', class: 'email', verdict: 'clear' },
    { column: 'ssn', class: 'ssn', verdict: 'personal' },
  ].map(c => ({ service: 'crm', table: 'people', ...c }));
  const of = (masks: object[]) =>
    columnsOf({ masks } as never, { all } as never);

  it('takes the personal columns of the kinds a fix masks', () => {
    expect(of([{ class: 'email', format: 'redact' }])).toEqual([
      {
        service: 'crm',
        table: 'people',
        column: 'email',
        class: 'email',
        format: 'redact',
      },
    ]);
  });

  it('is nothing to rehearse when no column has that kind', () => {
    expect(of([{ class: 'iban', format: 'redact' }])).toBeNull();
    expect(of([])).toBeNull();
  });
});
