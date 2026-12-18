import { hasNoAdminAppRole } from './app-role';
import { UserSession } from '../types/user';

const session = (over: Partial<UserSession>) =>
  ({ id: 7, sessionToken: 'tok', ...over }) as UserSession;

describe('hasNoAdminAppRole', () => {
  it('is true for a user with no role for the admin app', () => {
    expect(hasNoAdminAppRole(session({ isSysAdmin: false }))).toBe(true);
  });

  it('is false for a user with a role', () => {
    expect(hasNoAdminAppRole(session({ isSysAdmin: false, roleId: 3 }))).toBe(
      false
    );
    expect(hasNoAdminAppRole(session({ isSysAdmin: false, role_id: 3 }))).toBe(
      false
    );
  });

  it('is false for admins, with or without a role', () => {
    expect(hasNoAdminAppRole(session({ isSysAdmin: true }))).toBe(false);
    expect(hasNoAdminAppRole(session({ isSysAdmin: true, roleId: 5 }))).toBe(
      false
    );
  });

  it('is false when nobody is signed in', () => {
    expect(hasNoAdminAppRole(null)).toBe(false);
    expect(hasNoAdminAppRole(undefined)).toBe(false);
  });
});
