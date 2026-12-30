import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { DfUserDataService } from '../services/df-user-data.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { catchError, filter, map, of, switchMap, take } from 'rxjs';
import { UserSession } from '../types/user';
import { ROUTES } from '../types/routes';
import { canManageServerSettings } from '../utilities/server-settings-access';
import {
  canManageAdmins,
  canViewAdmins,
  viewDependsOnRootAdminSetting,
} from '../utilities/admins-access';

// Root-admin gate for creating and editing admins (Admins > create, :id). userData$ is a
// BehaviorSubject seeded with null; on a hard navigation (e.g. the acceptance
// sweep deep-linking straight to the route) the guard used to read that initial
// null, evaluate `undefined`, and return a bare falsy value. Angular then
// cancels the navigation with no redirect, leaving a dead-blank main panel
// (no breadcrumb, title, or table) in every theme. Fix: wait for the session to
// actually resolve before deciding, and redirect a genuine non-root admin to
// Home instead of stranding them on a blank screen.
// Who counts as allowed is canManageAdmins: root admins where df-compliance
// is installed, any sys admin where it is not (no root admin exists there).
export const rootAdminGuard = () => {
  const userDataService = inject(DfUserDataService);
  const router = inject(Router);
  return userDataService.userData$.pipe(
    filter((user): user is UserSession => user !== null),
    take(1),
    map(user =>
      canManageAdmins(user) ? true : router.createUrlTree([ROUTES.HOME])
    )
  );
};

// The Admins list. Managers always get in. Another admin on a backend with
// df-compliance gets in only while the root admin lets other admins view the
// list; the guard reads that from a fresh environment so a change made a
// moment ago by the root admin applies without signing in again.
export const adminsListGuard = () => {
  const userDataService = inject(DfUserDataService);
  const systemConfigDataService = inject(DfSystemConfigDataService);
  const router = inject(Router);
  const home = () => router.createUrlTree([ROUTES.HOME]);
  return userDataService.userData$.pipe(
    filter((user): user is UserSession => user !== null),
    take(1),
    switchMap(user => {
      if (canManageAdmins(user)) {
        return of(true);
      }
      if (!viewDependsOnRootAdminSetting(user)) {
        return of(home());
      }
      return systemConfigDataService.fetchEnvironmentData().pipe(
        map(environment => (canViewAdmins(user, environment) ? true : home())),
        catchError(() => of(home()))
      );
    })
  );
};

/** The servers are part of the list of agents. A restricted admin may not open
 *  that one and gets the servers alone. */
export const agentsListGuard = () => {
  const router = inject(Router);
  return inject(DfUserDataService).userData$.pipe(
    filter((user): user is UserSession => user !== null),
    take(1),
    map(user =>
      user.isRootAdmin || !user.roleId
        ? router.createUrlTree([ROUTES.AGENTS])
        : true
    )
  );
};

// Waits for the real session and, for a restricted admin, the real tabs (not
// the seeded []); refusals go Home. accessibleTabs() joins the role request
// the user data service already made for this session, so no second GET. The
// guard checks permission only: on a backend without system/server_setting
// the page itself says the feature is not available.
export const serverSettingsGuard = () => {
  const userDataService = inject(DfUserDataService);
  const router = inject(Router);
  return userDataService.userData$.pipe(
    filter((user): user is UserSession => user !== null),
    take(1),
    switchMap(user =>
      userDataService.accessibleTabs(user).pipe(
        catchError(() => of([] as Array<string>)),
        map(tabs =>
          canManageServerSettings(user, tabs)
            ? true
            : router.createUrlTree([ROUTES.HOME])
        )
      )
    )
  );
};
