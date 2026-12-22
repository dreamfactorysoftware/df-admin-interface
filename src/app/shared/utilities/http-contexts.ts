import { HttpContext, HttpContextToken } from '@angular/common/http';

/**
 * How the error interceptor should surface a failed request.
 * - 'default': normalize + toast (severity-routed) + rethrow AppError.
 * - 'toast-off': normalize + rethrow AppError only; the caller owns display
 *   (table shells, detail forms, the /error page).
 * - 'silent': full opt-out; the raw error passes through untouched
 *   (deliberate graceful degradation: search autocomplete, analytics, ...).
 */
export const ERROR_HANDLING = new HttpContextToken<
  'default' | 'silent' | 'toast-off'
>(() => 'default');

/**
 * Set by errorInterceptor on the single retry it makes after dropping a dead
 * session token, so a request is never retried twice.
 */
export const SESSION_RETRY = new HttpContextToken<boolean>(() => false);

/**
 * Leave the response body's keys exactly as the server sent them. For reads of
 * database rows through /api, whose keys are column names (plan_code), not the
 * API's own fields.
 */
export const VERBATIM_KEYS = new HttpContextToken<boolean>(() => false);

/** Translation key for a success toast shown when the request succeeds. */
export const SUCCESS_TOAST = new HttpContextToken<string | null>(() => null);

export function silent(context: HttpContext = new HttpContext()): HttpContext {
  return context.set(ERROR_HANDLING, 'silent');
}

export function toastOff(
  context: HttpContext = new HttpContext()
): HttpContext {
  return context.set(ERROR_HANDLING, 'toast-off');
}
