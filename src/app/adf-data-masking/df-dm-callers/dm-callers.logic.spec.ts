import { reads, valuesCaller } from 'src/app/shared/access/real-values.fixture';
import { column } from '../dm-testing';
import { callerRows, whoOf } from './dm-callers.logic';

describe('callerRows', () => {
  const real = valuesCaller('key', 1, {
    name: 'Web',
    reads: [reads('crm', 'users', { ssn: 'real' })],
  });
  const masked = valuesCaller('key', 2, {
    name: 'Batch',
    values: 'masked',
    reads: [reads('crm', 'users', { ssn: 'masked' })],
  });
  const known = new Map([['crm.users.ssn', column()]]);

  it('has those with real values first, and the quiet ones apart', () => {
    const idle = valuesCaller('key', 3);
    const stopped = { ...real, id: '4', active: false };
    const { reading, quiet } = callerRows([masked, idle, stopped, real], known);
    expect(reading.map(r => r.id)).toEqual(['key:1', 'key:2']);
    expect(quiet.map(r => r.id)).toEqual(['key:3', 'key:4']);
  });

  it('has administrators and AI in their name as one while they get the same', () => {
    const of = (kind: 'admins' | 'agent_as_admin', own = {}) =>
      valuesCaller(kind, 'admins', { reads: real.reads, ...own });
    const [both, ...rest] = callerRows(
      [of('agent_as_admin'), of('admins')],
      known
    ).reading;
    expect(rest).toEqual([]);
    expect(both.caller.kind).toBe('admins');
    expect(both.ai?.caller.kind).toBe('agent_as_admin');
    const apart = callerRows(
      [of('agent_as_admin', { values: 'masked' }), of('admins')],
      known
    ).reading;
    expect(apart).toHaveLength(2);
  });

  it('has the administrators after the apps, and AI in their name last', () => {
    const of = (kind: 'admins' | 'agent_as_admin') =>
      valuesCaller(kind, 'admins', {
        reads: real.reads,
        ...(kind === 'admins' && { values: 'masked' as const }),
      });
    const { reading } = callerRows(
      [of('agent_as_admin'), of('admins'), real],
      known
    );
    expect(reading.map(({ caller }) => caller.kind)).toEqual([
      'key',
      'admins',
      'agent_as_admin',
    ]);
  });

  it('says what a real value would come as', () => {
    const [row] = callerRows([real], known).reading;
    expect(row.columns).toEqual([
      {
        id: 'crm.users.ssn',
        service: 'crm',
        table: 'users',
        column: 'ssn',
        gets: 'real',
        format: 'last4',
        example: '•••-••-4821',
      },
    ]);
  });

  it('knows how to ask for each kind of caller again', () => {
    expect(whoOf(real)).toEqual({ key: 1 });
    expect(whoOf(valuesCaller('agent', 'mcp:9:key:1'))).toEqual({
      agent: 'mcp:9:key:1',
    });
    expect(whoOf(valuesCaller('person', '3:7'))).toEqual({
      person: 3,
      role: 7,
    });
    expect(whoOf(valuesCaller('agent_as_admin', 'admins'))).toEqual({
      admin: null,
      ai: true,
    });
  });
});
