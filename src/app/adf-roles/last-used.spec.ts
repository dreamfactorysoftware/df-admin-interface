import type { Used } from 'src/app/shared/calls/calls.types';
import { lastOfApi, lastUses } from './last-used';
import { EVERYTHING, EVERY_TABLE, RoleRow, tablePath } from './role-rows';

const at = new Date(2026, 11, 25, 17, 52);
const used = (table: string | null, verb: Used['verb'] = 'GET'): Used => ({
  appId: 4,
  caller: 'A',
  roleId: 7,
  service: 'claims',
  table,
  verb,
  ok: 1,
  refused: 0,
  limited: 0,
  failed: 0,
  rows: 1,
  lastAt: at,
});
const row = (component: string, verbMask = 1): RoleRow => ({
  service: 'claims',
  component,
  verbMask,
  requestorMask: 1,
});
const hit = { at, before: false };

describe('lastUses', () => {
  it('gives each right of a table its own date', () => {
    const rows = [row('_table/members/*', 3)];
    const line = (all: boolean) =>
      lastUses(rows, [used('Members')], 'claims', tablePath('members'), all);
    expect(line(true)).toEqual([hit, 'none', null, null]);
    // The server left some out, so nothing is said about what is missing.
    expect(line(false)).toEqual([hit, null, null, null]);
  });

  it('tells turned down from not called', () => {
    const refused = { ...used('members'), ok: 0, refused: 2 };
    const rows = [row('_table/members/*')];
    expect(
      lastUses(rows, [refused], 'claims', tablePath('members'), true)[0]
    ).toBe('unanswered');
    expect(lastOfApi([refused], 'claims', true)).toBe('unanswered');
  });

  it('gives a wider line the calls that needed it', () => {
    const rows = [row('_table/members/*'), row('_table/*')];
    const calls = [used('claims')];
    expect(lastUses(rows, calls, 'claims', EVERY_TABLE, true)[0]).toEqual(hit);
    expect(lastUses(rows, [], 'claims', EVERY_TABLE, true)[0]).toBe('none');
  });

  it('does not take the list of tables for no call', () => {
    const list = [used(null)];
    const rows = [row('_table/*')];
    expect(lastUses(rows, list, 'claims', EVERY_TABLE, true)[0]).toBeNull();
    const refused = [{ ...used(null), ok: 0, refused: 1 }];
    expect(lastUses(rows, refused, 'claims', EVERY_TABLE, true)[0]).toBe(
      'none'
    );
  });

  it('says nothing about everything while it may have been used', () => {
    const rows = [row('*'), row('_proc/*')];
    expect(
      lastUses(rows, [used(null)], 'claims', EVERYTHING, true)[0]
    ).toBeNull();
    expect(
      lastUses([row('*')], [used(null)], 'claims', EVERYTHING, true)[0]
    ).toEqual(hit);
  });
});

describe('lastOfApi', () => {
  it('takes any path', () => {
    expect(lastOfApi([used(null)], 'claims', true)).toEqual(hit);
    expect(lastOfApi([used(null)], 'lending', true)).toBe('none');
    expect(lastOfApi([], 'lending', false)).toBeNull();
  });
});
