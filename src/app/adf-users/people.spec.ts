import { UserProfile } from 'src/app/shared/types/user';
import { inviteState, rolesPerKey } from './people';

describe('inviteState', () => {
  it('tells an open invitation from one that ran out', () => {
    expect(inviteState({ confirmed: true, expired: false })).toBe('confirmed');
    expect(inviteState({ confirmed: false, expired: false })).toBe('invited');
    expect(inviteState({ confirmed: false, expired: true })).toBe('expired');
  });
});

describe('rolesPerKey', () => {
  const user = {
    userToAppToRoleByUserId: [
      { id: 1, userId: 2, appId: 5, roleId: 1 },
      { id: 2, userId: 2, appId: 9, roleId: 3 },
    ],
  } as UserProfile;

  it('names each key with its role, and falls back to the number', () => {
    const names = {
      keys: new Map([[5, 'Portal']]),
      roles: new Map([[1, 'Analyst']]),
    };
    expect(rolesPerKey(user, names)).toEqual(['Portal: Analyst', '#3']);
    expect(rolesPerKey({} as UserProfile, names)).toEqual([]);
  });
});
