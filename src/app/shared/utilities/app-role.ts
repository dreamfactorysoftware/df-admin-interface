import { UserSession } from '../types/user';

/**
 * True for a signed-in user who is not an admin and has no role in this
 * session. The admin UI calls the API with the built-in `admin` app's key, so
 * such a user has no role assigned for the `admin` app and the app has no
 * default role: every page that loads data is refused until an administrator
 * assigns one.
 */
export function hasNoAdminAppRole(
  user: UserSession | null | undefined
): boolean {
  return !!user && !user.isSysAdmin && !user.roleId && !user.role_id;
}
