import { Subject } from 'rxjs';

/**
 * Addresses whose answers changed because of something done in this browser.
 * What keeps such an answer listens, and reads it again.
 */
export const systemWrites$ = new Subject<string>();
