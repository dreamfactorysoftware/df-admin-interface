import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import { SeenCaller } from '../adf-data-masking/masking-impact';
import { checkFix, grantHours, isOnServer } from './check-fix';
import { control, detail } from './compliance-testing';

const NOW = Date.parse('2026-10-01T00:00:00Z');
const facts = {
  people: {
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
  },
  impact: {
    callers: [
      {
        name: 'Portal',
        roleName: 'Billing',
        masked: [],
        real: [{ tier: 'restricted', class: 'date_of_birth' }],
      },
      {
        name: 'Other',
        roleName: 'Read',
        masked: [{ tier: 'identity', class: 'email' }],
        real: [],
      },
    ],
  },
} as unknown as MaskingFacts;
const seen = [
  { kind: 'key', name: 'Bot', viaAi: true },
  { kind: 'person', name: 'Ada', viaAi: false },
] as SeenCaller[];
const formats = { year: 'Year only', token: 'Token' };

const fix = (id: string, title = '', changes = detail().changes) =>
  checkFix(
    control({ id, title, status: 'fail' }),
    detail({ changes }),
    facts,
    seen,
    formats,
    NOW
  );

describe('fix of one check', () => {
  it('AI and admins: one setting, and who Preview saw', () => {
    expect(fix('access.ai')).toEqual(
      expect.objectContaining({ access: { ai: 'masked' }, affected: ['Bot'] })
    );
    expect(fix('access.admins_all')).toEqual(
      expect.objectContaining({
        access: { admins: { mode: 'selected' } },
        affected: ['Ada'],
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
    const text = 'Date of birth: mask as Year only (now Token).';
    const got = fix('masking.format', '', [
      { id: 'rule:0', text: 'Add a detection rule' },
      { id: 'format:date_of_birth', text },
    ]);
    expect(got?.masks).toEqual([{ class: 'date_of_birth', format: 'year' }]);
    expect(got?.affected).toEqual(['Portal']);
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
