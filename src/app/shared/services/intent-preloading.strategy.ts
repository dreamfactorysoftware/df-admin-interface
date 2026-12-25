import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, inject } from '@angular/core';
import { Route, Routes, Router } from '@angular/router';

/** Pages most people open next; fetched once the first page is quiet. */
const COMMON = [
  '/api-connections/api-types/database',
  '/api-connections/api-types/database/create',
  '/api-connections/role-based-access',
  '/api-connections/role-based-access/create',
  '/api-connections/api-keys/create',
  '/api-connections/api-docs',
];
const IDLE_AFTER_MS = 2500;

/** The routes a URL passes through, from the outermost inwards. */
export function matchRoutes(routes: Routes, segments: string[]): Route[] {
  for (const route of routes) {
    if (route.path === undefined || route.path === '**') continue;
    const parts = route.path ? route.path.split('/') : [];
    const fits =
      parts.length <= segments.length &&
      parts.every((part, i) => part.startsWith(':') || part === segments[i]);
    if (!fits) continue;
    const rest = segments.slice(parts.length);
    const inner = route.children ? matchRoutes(route.children, rest) : [];
    if (inner.length || !rest.length) return [route, ...inner];
  }
  return [];
}

/**
 * Loads the code of a page when someone points at or focuses a link to it, so
 * it is there when they click. Nothing is loaded that nobody is heading for,
 * apart from a few common pages once the browser is idle.
 *
 * It only fetches the file. Going through the router's own preloading marks the
 * route as loaded while a navigation to it is running, and Angular 16 then
 * shows an empty page.
 */
@Injectable({ providedIn: 'root' })
export class IntentPreloadingStrategy {
  private document = inject(DOCUMENT);
  private zone = inject(NgZone);
  private requested = new Set<Route>();

  start(router: Router): void {
    this.zone.runOutsideAngular(() => {
      const onIntent = (event: Event) => {
        const link = (event.target as Element | null)?.closest?.('a[href]');
        const hash = link?.getAttribute('href')?.split('#/')[1];
        if (hash) this.intent(router, hash);
      };
      this.document.addEventListener('pointerover', onIntent, {
        passive: true,
      });
      this.document.addEventListener('focusin', onIntent);
    });
  }

  /** Fetch the common pages in the background, unless data saving is on. */
  whenIdle(router: Router): void {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (connection?.saveData) return;
    this.zone.runOutsideAngular(() =>
      setTimeout(() => {
        const run = () => COMMON.forEach(url => this.intent(router, url));
        if ('requestIdleCallback' in window) window.requestIdleCallback(run);
        else run();
      }, IDLE_AFTER_MS)
    );
  }

  intent(router: Router, url: string): void {
    const segments = url.split(/[?#]/)[0].split('/').filter(Boolean);
    for (const route of matchRoutes(router.config, segments)) {
      const load = route.loadComponent ?? route.loadChildren;
      if (!load || this.requested.has(route)) continue;
      this.requested.add(route);
      // The click itself retries and reports a real failure.
      Promise.resolve(load()).catch(() => this.requested.delete(route));
    }
  }
}
