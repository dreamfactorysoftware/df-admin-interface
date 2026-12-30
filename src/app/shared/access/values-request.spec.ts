import { reads, realValues, valuesCaller } from './real-values.fixture';
import { ColumnRef, Values } from './real-values';
import { callerRequest, columnRequest } from './values-request';

const web = valuesCaller('key', 4, {
  name: 'Web',
  reads: [reads('crm', 'users', { email: 'real' })],
});
const email: ColumnRef = { service: 'crm', table: 'users', column: 'email' };
const refs = new Map([['crm.users.email', email]]);
const none = {
  general: 'real' as Values | null,
  picks: new Map<string, Values>(),
  links: null,
};

describe('callerRequest', () => {
  it('asks for nothing while nothing changes', () => {
    expect(callerRequest(web, none, refs)).toBeNull();
    expect(callerRequest(web, { ...none, general: 'masked' }, refs)).toEqual({
      changes: [{ kind: 'key', id: '4', values: 'masked' }],
    });
  });

  it('names a single column', () => {
    const picks = new Map<string, Values>([['crm.users.email', 'masked']]);
    expect(callerRequest(web, { ...none, picks }, refs)).toEqual({
      changes: [
        { kind: 'key', id: '4', columns: [{ ...email, values: 'masked' }] },
      ],
    });
  });

  it('sets the whole again where single columns differ', () => {
    const own = valuesCaller('key', 4, {
      exceptions: [{ ...email, class: null, values: 'masked', forLink: false }],
    });
    expect(callerRequest(own, none, refs)).toBeNull();
    expect(callerRequest(own, { ...none, whole: true }, refs)).toEqual({
      changes: [{ kind: 'key', id: '4', values: 'real' }],
    });
  });
});

describe('columnRequest', () => {
  it('is for everybody, for some of them, or for nobody', () => {
    const values = realValues([web]);
    const choice = { ...none, general: null };
    expect(columnRequest(values, email, choice)).toBeNull();
    expect(
      columnRequest(values, email, { ...choice, general: 'masked' })
    ).toEqual({ column: { ...email, values: 'masked' } });
    expect(
      columnRequest(values, email, {
        ...choice,
        picks: new Map<string, Values>([['key:4', 'masked']]),
      })
    ).toEqual({
      changes: [
        { kind: 'key', id: '4', columns: [{ ...email, values: 'masked' }] },
      ],
    });
  });
});
