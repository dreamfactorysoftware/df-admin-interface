import { KeyFacts, keyState, refusalOpen, tablesWithout } from './key-state';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);
const key = (more: Partial<KeyFacts> = {}): KeyFacts => ({
  active: true,
  roleId: 1,
  roleActive: true,
  usageKnown: true,
  lastUsedAt: ago(5),
  lastDeniedAt: null,
  changedAt: ago(500),
  roleChangedAt: ago(400),
  ownRefusalAt: null,
  ...more,
});

describe('keyState', () => {
  it.each<[string, Partial<KeyFacts>, string]>([
    ['working', {}, 'ok'],
    ['waiting', { lastUsedAt: null }, 'warn'],
    ['working', { lastUsedAt: null, usageKnown: false }, 'ok'],
    ['refused', { lastDeniedAt: ago(3) }, 'open'],
    ['stopped', { active: false }, 'idle'],
    ['stoppedCalled', { active: false, lastDeniedAt: ago(3) }, 'open'],
    ['roleOff', { roleActive: false }, 'idle'],
    ['roleOff', { roleActive: false, lastDeniedAt: ago(3) }, 'open'],
    ['noRole', { roleId: null, lastDeniedAt: ago(3) }, 'idle'],
  ])('is %s for %j', (word, more, light) => {
    expect(keyState(key(more), NOW)).toEqual({ word, light });
  });
});

describe('refusalOpen', () => {
  const open = (more: Partial<KeyFacts>) => refusalOpen(key(more), NOW);

  it('ends when the key or its role was changed since', () => {
    const lastDeniedAt = ago(30);
    expect(open({ lastDeniedAt })).toBe(true);
    expect(open({ lastDeniedAt, changedAt: ago(20) })).toBe(false);
    expect(open({ lastDeniedAt, roleChangedAt: ago(20) })).toBe(false);
  });

  it('does not count for a stopped key whether its role was changed', () => {
    expect(
      open({ active: false, lastDeniedAt: ago(3), roleChangedAt: ago(1) })
    ).toBe(true);
  });

  it('ends after a week', () => {
    expect(open({ lastDeniedAt: ago(8 * 24 * 60), changedAt: null })).toBe(
      false
    );
  });

  it('leaves out the check of this page', () => {
    const at = ago(3);
    expect(open({ active: false, lastDeniedAt: at, ownRefusalAt: at })).toBe(
      false
    );
    expect(open({ active: false, lastDeniedAt: at, changedAt: at })).toBe(
      false
    );
  });
});

describe('tablesWithout', () => {
  const rows = [
    ['_table/claims/*', 1],
    ['_table/members', 1],
  ].map(([component, verbMask]) => ({
    service: 'claims',
    component: component as string,
    verbMask: verbMask as number,
    requestorMask: 1,
  }));

  it('lists what cannot be read in full', () => {
    const tables = ['claims', 'members', 'plans'];
    expect(tablesWithout(rows, 'claims', tables, 1)).toEqual([
      'members',
      'plans',
    ]);
    expect(tablesWithout(rows, 'claims', tables, 2)).toEqual(tables);
  });
});
