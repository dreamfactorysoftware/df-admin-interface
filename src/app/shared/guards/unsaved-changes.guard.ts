import { inject } from '@angular/core';
import { MatDialog, MatDialogState } from '@angular/material/dialog';
import {
  CanDeactivateFn,
  NavigationEnd,
  NavigationSkipped,
  Router,
} from '@angular/router';
import { filter, finalize, of, switchMap } from 'rxjs';
import { DfConfirmDialogComponent } from '../components/df-confirm-dialog/df-confirm-dialog.component';
import { DfUserDataService } from '../services/df-user-data.service';
import { ROUTES } from '../types/routes';

export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/** The app sends people there itself; there is no way to stay. */
const NO_WAY_BACK = [
  ROUTES.AUTH,
  ROUTES.LICENSE_EXPIRED,
  ROUTES.TRIAL_EXPIRED,
  ROUTES.ERROR,
];

/** The part of the browser's Navigation API used here; not every browser has it. */
interface PageHistory {
  readonly currentEntry: { readonly key: string } | null;
  traverseTo(key: string): { readonly finished: Promise<unknown> };
}
const pageHistory = () =>
  (window as { navigation?: PageHistory }).navigation ?? null;

/** The entry in the browser history that the open page stands on. */
let pageEntry: string | undefined;

/** Set while the browser returns to that entry, which is no page change. Heard
 *  from the start, so ahead of the router's own listener. */
let returned: ((event?: Event) => void) | undefined;
window.addEventListener('popstate', event => returned?.(event));

export function trackPageEntry(router: Router): void {
  const track = () => (pageEntry = pageHistory()?.currentEntry?.key);
  track();
  router.events
    .pipe(
      filter(
        event =>
          event instanceof NavigationEnd || event instanceof NavigationSkipped
      )
    )
    .subscribe(track);
}

/**
 * Back and Forward have moved the browser by the time the page is asked. When
 * it stays, the browser returns to its entry first; the router would write the
 * page over the entry it was moved to, and that one would be lost.
 */
function stay(): Promise<false> | [false] {
  const history = pageHistory();
  const entry = pageEntry;
  if (!history || !entry || history.currentEntry?.key === entry) return [false];
  return new Promise(resolve => {
    returned = event => {
      event?.stopImmediatePropagation();
      returned = undefined;
      resolve(false);
    };
    history.traverseTo(entry).finished.catch(() => returned?.());
  });
}

/** Asks before a form is left with input that was not saved. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges | null> = (
  page,
  _route,
  _state,
  next
) => {
  if (
    !page?.hasUnsavedChanges() ||
    !inject(DfUserDataService).isLoggedIn ||
    NO_WAY_BACK.some(path => next.url.startsWith(`/${path}`))
  ) {
    return true;
  }
  const question = inject(MatDialog).open(DfConfirmDialogComponent, {
    // The Back button that brought the question must not close it.
    closeOnNavigation: false,
    data: {
      title: 'unsavedChanges.title',
      message: 'unsavedChanges.message',
      confirm: 'unsavedChanges.leave',
      cancel: 'unsavedChanges.stay',
      destructive: true,
    },
  });
  return question.afterClosed().pipe(
    switchMap(leave => (leave ? of(true) : stay())),
    // Another page change took over and asks again.
    finalize(() => {
      if (question.getState() === MatDialogState.OPEN) question.close();
    })
  );
};
