import { HttpInterceptorFn } from '@angular/common/http';
import { BASE_URL } from '../constants/urls';

const SYSTEM = `${BASE_URL}/system/`;
/** They change nothing that is written down. */
const NO_CHANGE = /\/(session|password|rehearsal)$/;

let current: string | null = null;

/** A new press: what is written from here on is another action. */
const pressed = () => (current = null);

if (typeof window !== 'undefined') {
  // First of all listeners, so that the write of the same press comes after it.
  for (const event of ['click', 'keydown', 'change']) {
    window.addEventListener(event, pressed, { capture: true, passive: true });
  }
}

const fresh = () =>
  [...crypto.getRandomValues(new Uint8Array(12))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

/** The id that goes with what is written now, to find the entry again. */
export const pressId = (): string => (current ??= fresh());

/**
 * Every write that follows from one press carries the same `change_id`, so the
 * history shows one entry with one Undo, however many records it touched. A
 * write that brings its own id keeps it; older servers ignore the parameter.
 */
export const changeIdInterceptor: HttpInterceptorFn = (req, next) => {
  if (
    req.method === 'GET' ||
    !req.url.startsWith(SYSTEM) ||
    NO_CHANGE.test(req.url.split('?')[0]) ||
    /[?&]change_id=/.test(req.urlWithParams)
  ) {
    return next(req);
  }
  return next(req.clone({ setParams: { change_id: pressId() } }));
};
