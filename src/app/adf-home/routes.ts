import { inject } from '@angular/core';
import { CanMatchFn, Routes } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { DfAuthService } from '../adf-user-management/services/df-auth.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { rulesFor, whoIs } from '../shared/shell/who';
import { ROUTES } from '../shared/types/routes';
import { withTexts } from '../shared/utilities/with-texts';

const draftPage = () =>
  import('../adf-draft/df-draft-page.component').then(
    m => m.DfDraftPageComponent
  );
const liveSheet = () =>
  import('../adf-draft/df-live-sheet.component').then(
    m => m.DfLiveSheetComponent
  );
const livePage = () =>
  import('../adf-draft/df-live-page.component').then(
    m => m.DfLivePageComponent
  );
const stopPage = () =>
  import('../adf-stop/df-stop-page.component').then(m => m.DfStopPageComponent);
const everythingPage = () =>
  import('../adf-everything/df-everything-page.component').then(
    m => m.DfEverythingPageComponent
  );

/** Rules for whoever sees them; for everybody else the first page is
 *  Everything, with what they may open. After a reload nobody is known yet, and
 *  the guard that asks who it is comes later. */
const hasNoRules: CanMatchFn = () => {
  const users = inject(DfUserDataService);
  const known$ = users.isLoggedIn
    ? of(true)
    : inject(DfAuthService)
        .checkSession()
        .pipe(catchError(() => of(false)));
  return known$.pipe(
    switchMap(() => {
      const user = users.userData;
      const who = whoIs(user);
      // Signed out: the guard of the page leads to the sign-in.
      if (who === 'nobody' || who === 'admin') return of(false);
      if (who === 'user') return of(true);
      return users.accessibleTabs(user).pipe(map(tabs => !rulesFor(who, tabs)));
    })
  );
};

export const HomeRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canMatch: [hasNoRules],
    loadComponent: everythingPage,
    ...withTexts('everything'),
  },
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('../adf-rules/df-rules-page.component').then(
        m => m.DfRulesPageComponent
      ),
    ...withTexts('rules'),
  },
  // Nobody drafts rules they may not see.
  {
    path: ROUTES.DRAFT,
    canMatch: [hasNoRules],
    loadComponent: everythingPage,
    ...withTexts('everything'),
  },
  {
    path: ROUTES.DRAFT,
    // Whoever leaves it finds it again, so nothing is asked.
    loadComponent: draftPage,
    ...withTexts('rules', 'draft'),
  },
  {
    path: ROUTES.LIVE,
    children: [
      { path: 'sheet/:change', loadComponent: liveSheet },
      { path: ':keyId', loadComponent: livePage },
    ],
    ...withTexts('rules', 'draft'),
  },
  {
    path: ROUTES.STOP,
    children: [
      { path: '', loadComponent: stopPage },
      { path: ':keyId', loadComponent: stopPage },
    ],
    ...withTexts('rules', 'stop', 'apps'),
  },
  {
    path: ROUTES.REASON,
    loadComponent: () =>
      import('../adf-rules/df-reason-page.component').then(
        m => m.DfReasonPageComponent
      ),
    ...withTexts('rules'),
  },
  {
    path: ROUTES.SHOW,
    loadComponent: () =>
      import('../adf-show/df-show-page.component').then(
        m => m.DfShowPageComponent
      ),
    ...withTexts('rules'),
  },
];
