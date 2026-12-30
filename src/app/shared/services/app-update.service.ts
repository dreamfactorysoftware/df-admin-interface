import { DOCUMENT } from '@angular/common';
import { Injectable, NgZone, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

const CHECK_EVERY_MS = 5 * 60 * 1000;
/** A page this young has nothing to lose, so it is replaced right away. */
const JUST_OPENED_MS = 8000;
const RELOADED_FOR_KEY = 'df-reloaded-for';

/** File names of the entry bundles; they carry a content hash. */
export function bundleId(html: string): string {
  return (html.match(/\b(?:main|runtime|styles)\.[\w-]+\.(?:js|css)/g) ?? [])
    .sort()
    .join();
}

/**
 * Keeps an open tab on the installed version of the interface. A tab can stay
 * open across an upgrade and then mixes old and new files. When the installed
 * index.html names other bundles than this page was loaded with, the next page
 * change loads the new version. Forms are never interrupted.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private document = inject(DOCUMENT);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private zone = inject(NgZone);
  private current = '';
  private openedAt = Date.now();
  private checkedAt = 0;
  private stale = '';

  start(): void {
    this.current = bundleId(this.document.documentElement.outerHTML);
    // Development builds have no hashes, so there is nothing to compare.
    if (!this.current) return;
    this.zone.runOutsideAngular(() =>
      this.document.addEventListener('visibilitychange', () => {
        if (this.document.visibilityState === 'visible') void this.check();
      })
    );
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        if (this.stale && !this.dialog.openDialogs.length) this.update();
        else void this.check();
      });
    // The browser may have opened this page from its cache.
    void this.check().then(() => {
      if (this.stale && Date.now() - this.openedAt < JUST_OPENED_MS) {
        this.update();
      }
    });
  }

  async check(): Promise<void> {
    if (this.stale || Date.now() - this.checkedAt < CHECK_EVERY_MS) return;
    this.checkedAt = Date.now();
    try {
      const response = await fetch(this.indexUrl(), { cache: 'no-store' });
      const installed = response.ok ? bundleId(await response.text()) : '';
      // Once per version: a proxy that keeps serving an old page must not
      // send the tab into a loop.
      if (
        installed &&
        installed !== this.current &&
        installed !== sessionStorage.getItem(RELOADED_FOR_KEY)
      ) {
        this.stale = installed;
      }
    } catch {
      // Offline or restarting; the next check tries again.
    }
  }

  /**
   * Drops this browser's copy of the interface and loads it fresh. Keeps the
   * session and the person's choices (theme, language, open sections).
   */
  async clearAndReload(): Promise<void> {
    try {
      sessionStorage.clear();
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map(name => caches.delete(name)));
      }
      const files = Array.from(
        this.document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
          'script[src], link[rel="stylesheet"]'
        )
      ).map(el => ('src' in el ? el.src : el.href));
      await Promise.all(
        [this.indexUrl(), ...files]
          .filter(url => url.startsWith(location.origin))
          .map(url => fetch(url, { cache: 'reload' }))
      );
    } catch {
      // Reload anyway: that alone fixes most stale states.
    }
    this.reload();
  }

  private update(): void {
    sessionStorage.setItem(RELOADED_FOR_KEY, this.stale);
    this.reload();
  }

  protected reload(): void {
    location.reload();
  }

  private indexUrl(): string {
    return location.href.split(/[?#]/)[0];
  }
}
