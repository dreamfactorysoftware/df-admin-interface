import { UserSession } from '../types/user';
import { Environment } from '../types/system';

/**
 * Who may manage Admin Settings > Admins (create, edit, delete).
 *
 * Root admins exist only when the df-compliance package is installed (Gold):
 * it adds is_root_admin to the session and the API then refuses admin
 * management to everyone else. Without df-compliance (Open Source, Silver) the
 * session has no is_root_admin at all and the API lets every sys admin manage
 * admins. So the presence of the field, not its value, says which rule
 * applies: present means root admins only, absent means any sys admin.
 */
export function canManageAdmins(user: UserSession | null | undefined): boolean {
  if (!user?.isSysAdmin) {
    return false;
  }
  return 'isRootAdmin' in user ? !!user.isRootAdmin : true;
}

/**
 * True for an admin who cannot manage admins but may still be allowed to view
 * them: df-compliance is installed and the root admin decides
 * (admins_visible_to_non_root). Whether they actually may is in the
 * environment, see canViewAdmins.
 */
export function viewDependsOnRootAdminSetting(
  user: UserSession | null | undefined
): boolean {
  return !!user?.isSysAdmin && 'isRootAdmin' in user && !user.isRootAdmin;
}

/**
 * Who may open the Admins list: everyone who can manage admins, plus, when
 * the root admin has turned on admins_visible_to_non_root, every other admin
 * (read only; the API refuses their writes).
 */
export function canViewAdmins(
  user: UserSession | null | undefined,
  environment: Environment | null | undefined
): boolean {
  if (canManageAdmins(user)) {
    return true;
  }
  return (
    viewDependsOnRootAdminSetting(user) &&
    environment?.platform?.adminsVisibleToNonRoot === true
  );
}
