import { ErrorHandler, Injectable } from '@angular/core';

const RELOAD_KEY = 'df-chunk-reload-at';
const RELOAD_WINDOW_MS = 10000;

export function isChunkLoadError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return (
    /ChunkLoadError/i.test(e?.name ?? '') ||
    /Loading (?:CSS )?chunk [\w-]+ failed/i.test(e?.message ?? String(error))
  );
}

/**
 * Loads the page again, at most once per window, so a file that is missing for
 * good cannot loop the page. Returns whether it does. `prepare` runs first.
 */
export function reloadOnce(prepare?: () => void): boolean {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? '0');
  if (Date.now() - last <= RELOAD_WINDOW_MS) return false;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  prepare?.();
  window.location.reload();
  return true;
}

/**
 * Global error handler that self-heals stale lazy chunks. When the app is
 * rebuilt (a deploy, or an active dev rebuild) while a tab is open, the loaded
 * main bundle references chunk hashes that no longer exist on disk, so the next
 * lazy load throws ChunkLoadError. Instead of a dead error, reload once to
 * fetch the current index.html and chunk set. AppComponent does the same for a
 * failed page change, where the address to open is known.
 */
@Injectable()
export class ChunkErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    if (isChunkLoadError(error) && reloadOnce()) return;
    // eslint-disable-next-line no-console
    console.error(error);
  }
}
