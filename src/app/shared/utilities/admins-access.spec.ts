import { canManageAdmins } from './admins-access';
import { UserSession } from '../types/user';

const session = (over: Partial<UserSession>) =>
  ({ id: 7, sessionToken: 'tok', ...over }) as UserSession;

describe('canManageAdmins', () => {
  describe('with df-compliance (the session carries isRootAdmin)', () => {
    it('lets the root admin in', () => {
      expect(
        canManageAdmins(session({ isSysAdmin: true, isRootAdmin: true }))
      ).toBe(true);
    });

    it('keeps any other admin out, as the API does', () => {
      expect(
        canManageAdmins(session({ isSysAdmin: true, isRootAdmin: false }))
      ).toBe(false);
      expect(
        canManageAdmins(
          session({ isSysAdmin: true, isRootAdmin: false, roleId: 5 })
        )
      ).toBe(false);
    });
  });

  describe('without df-compliance (no isRootAdmin in the session)', () => {
    it('lets every sys admin in, as the API does', () => {
      expect(canManageAdmins(session({ isSysAdmin: true }))).toBe(true);
    });

    it('keeps a non-admin user out', () => {
      expect(canManageAdmins(session({ isSysAdmin: false }))).toBe(false);
    });
  });

  it('keeps everyone out before the session is known', () => {
    expect(canManageAdmins(null)).toBe(false);
    expect(canManageAdmins(undefined)).toBe(false);
  });
});
