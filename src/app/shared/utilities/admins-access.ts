import { UserSession } from '../types/user';

/**
 * Who may open Admin Settings > Admins.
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
