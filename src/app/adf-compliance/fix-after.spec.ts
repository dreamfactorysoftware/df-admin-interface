import { MaskingFacts } from '../adf-data-masking/masking-impact.service';
import type { Gets, ValuesCaller } from '../shared/access/real-values';
import {
  reads,
  realValues,
  valuesCaller,
} from '../shared/access/real-values.fixture';
import { CheckFix } from './check-fix';
import { control, detail } from './compliance-testing';
import { fixAfter } from './fix-after';

const NOW = Date.parse('2026-10-01T00:00:00Z');
const reading = (kind: string, gets: Gets = 'real', exception = false) => {
  const table = reads('crm', 'people', { value: gets });
  Object.assign(table.columns[0], { class: kind, exception });
  return [table];
};
const portal = (over: Partial<ValuesCaller> = {}) =>
  valuesCaller('key', 1, {
    name: 'Portal',
    roleId: 7,
    reads: reading('national_id'),
    ...over,
  });
const bot = (over: Partial<ValuesCaller> = {}) =>
  valuesCaller('agent', 'mcp:1', {
    name: 'Bot',
    roleId: 8,
    reads: reading('email'),
    ...over,
  });
const admins = valuesCaller('admins', 'admins', {
  name: 'Administrators',
  reads: reading('email'),
});

const open = (id: string, over = {}) =>
  control({ id, title: id, status: 'fail', ...over });
const checks = detail({
  controls: [
    open('masking.mode', { code: 'real_without_reason' }),
    open('access.ai'),
    open('access.admins_all'),
    open('access.grant_expiry', { title: 'Grants expire within 8 hours' }),
    open('access.roles_restricted'),
    open('masking.format', { params: { classes: 2 } }),
    open('platform.https'),
  ],
});
const access = (over = {}) => ({
  ai: 'same_as_admins',
  admins: { mode: 'all', available: [], grants: [] },
  roles: [{ roleId: 7, name: 'Billing', enabled: true, scope: 'all' }],
  ...over,
});
const after = (
  fix: Partial<CheckFix>,
  callers: ValuesCaller[] | null,
  over = {},
  inForce = true,
  newKeys: 'real' | 'masked' = 'masked'
) =>
  fixAfter(
    { change: '', params: {}, affected: [], ...fix },
    checks,
    {
      access: access(over),
      values: callers && realValues(callers, { newKeys }),
    } as unknown as MaskingFacts,
    inForce,
    NOW
  );

describe('What the fix of one check does', () => {
  const ai: Partial<CheckFix> = { access: { ai: 'masked' } };

  it('covers AI, and names who keeps real values', () => {
    expect(after(ai, [portal(), bot(), admins])).toEqual({
      passes: ['access.ai'],
      left: ['Portal', 'Administrators'],
      newKeys: false,
    });
  });

  it('promises nothing while a single column stays real', () => {
    const own = bot({ reads: reading('email', 'real', true) });
    expect(after(ai, [own])).toEqual({
      passes: [],
      left: ['Bot'],
      newKeys: false,
    });
  });

  it('names other checks that pass with it', () => {
    const fix: Partial<CheckFix> = { access: { admins: { mode: 'selected' } } };
    expect(after(fix, [admins])).toEqual({
      passes: [
        'masking.mode',
        'access.admins_all',
        'Grants expire within 8 hours',
      ],
      left: [],
      newKeys: false,
    });
  });

  it('lets no grant pass that lasts too long', () => {
    const grants = [
      { adminId: 1, name: 'Ada', email: '', expiresAt: null },
      { adminId: 2, name: 'Ben', email: '', expiresAt: '2026-10-01T02:00:00Z' },
    ];
    const over = { admins: { mode: 'selected', available: [], grants } };
    const passes = (duration: '8h' | '24h') =>
      after(
        {
          access: {
            admins: { grants: [{ adminId: 1, duration }, { adminId: 2 }] },
          },
        },
        [portal()],
        over
      )?.passes;
    expect(passes('8h')).toContain('Grants expire within 8 hours');
    expect(passes('24h')).not.toContain('Grants expire within 8 hours');
  });

  it('covers only the strictest kinds of a role', () => {
    const fix: Partial<CheckFix> = {
      access: {
        roles: [{ roleId: 7, enabled: true, scope: 'except_restricted' }],
      },
    };
    expect(after(fix, [portal()])).toEqual({
      passes: ['masking.mode', 'access.roles_restricted'],
      left: [],
      newKeys: false,
    });
    const mail = portal({ reads: reading('email') });
    expect(after(fix, [mail])).toEqual({
      passes: ['access.roles_restricted'],
      left: ['Portal'],
      newKeys: false,
    });
    // Another role gets them still.
    const other = bot({ reads: reading('national_id') });
    expect(after(fix, [portal(), other])?.passes).toEqual([]);
  });

  it('knows forms only where all of them are changed', () => {
    const mask = { class: 'date_of_birth', format: 'year' as const };
    expect(after({ masks: [mask] }, [portal()])?.passes).toEqual([]);
    expect(after({ masks: [mask, mask] }, [portal()])?.passes).toEqual([
      'masking.format',
    ]);
  });

  it('changes nothing for anybody before it is in force', () => {
    expect(after(ai, [bot()], {}, false)).toEqual({
      passes: null,
      left: ['Bot'],
      newKeys: false,
    });
  });

  it('tells when keys made later still get real values', () => {
    expect(after(ai, [bot()], {}, true, 'real')?.newKeys).toBe(true);
  });

  it('says nothing where it is not known who gets what', () => {
    expect(after(ai, null)).toBeNull();
  });
});
