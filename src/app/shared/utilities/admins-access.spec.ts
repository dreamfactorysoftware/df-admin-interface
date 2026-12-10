import {
  canManageAdmins,
  canViewAdmins,
  viewDependsOnRootAdminSetting,
} from './admins-access';
import { UserSession } from '../types/user';
import { Environment } from '../types/system';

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

describe('canViewAdmins', () => {
  const withSetting = (adminsVisibleToNonRoot?: boolean) =>
    ({ platform: { adminsVisibleToNonRoot } }) as unknown as Environment;

  it('lets in everyone who can manage admins, whatever the setting', () => {
    expect(
      canViewAdmins(
        session({ isSysAdmin: true, isRootAdmin: true }),
        withSetting(false)
      )
    ).toBe(true);
    expect(canViewAdmins(session({ isSysAdmin: true }), null)).toBe(true);
  });

  it('lets another admin in on Gold only while the root admin allows it', () => {
    const other = session({ isSysAdmin: true, isRootAdmin: false });
    expect(canViewAdmins(other, withSetting(true))).toBe(true);
    expect(canViewAdmins(other, withSetting(false))).toBe(false);
    expect(canViewAdmins(other, withSetting(undefined))).toBe(false);
    expect(canViewAdmins(other, null)).toBe(false);
  });

  it('never lets a non-admin user in', () => {
    expect(
      canViewAdmins(
        session({ isSysAdmin: false, isRootAdmin: false }),
        withSetting(true)
      )
    ).toBe(false);
  });
});

describe('viewDependsOnRootAdminSetting', () => {
  it('is true only for a non-root admin on a backend with df-compliance', () => {
    expect(
      viewDependsOnRootAdminSetting(
        session({ isSysAdmin: true, isRootAdmin: false })
      )
    ).toBe(true);
    expect(
      viewDependsOnRootAdminSetting(
        session({ isSysAdmin: true, isRootAdmin: true })
      )
    ).toBe(false);
    expect(viewDependsOnRootAdminSetting(session({ isSysAdmin: true }))).toBe(
      false
    );
    expect(viewDependsOnRootAdminSetting(null)).toBe(false);
  });
});
