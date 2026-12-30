import type { UserSession } from '../types/user';

export type Who = 'admin' | 'limited' | 'user' | 'nobody';

/** `limited`: an administrator whose role narrows the pages. */
export function whoIs(user: UserSession | null | undefined): Who {
  if (!user) return 'nobody';
  if (!user.isSysAdmin) return 'user';
  return user.isRootAdmin || !user.roleId ? 'admin' : 'limited';
}

/** Rules lists callers, their roles and the APIs; whoever may not see one of
 *  the three gets Everything as the first page. */
export const rulesFor = (who: Who, tabs?: readonly string[] | null): boolean =>
  who === 'admin' ||
  (who === 'limited' &&
    ['roles', 'apps', 'services'].every(tab => tabs?.includes(tab)));
