import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/**
 * The control that opened a page is often gone with the page before it, which
 * leaves the focus nowhere. The title takes it then, so a screen reader reads
 * where one is. The first page of a visit starts at the top as usual.
 */
export function focusTitleAfterNavigation(router: Router, doc: Document): void {
  router.events
    .pipe(filter(event => event instanceof NavigationEnd && event.id > 1))
    .subscribe(() =>
      setTimeout(() => {
        if (doc.activeElement && doc.activeElement !== doc.body) return;
        const title = doc.querySelector<HTMLElement>('h1');
        title?.setAttribute('tabindex', '-1');
        title?.focus({ preventScroll: true });
      })
    );
}
