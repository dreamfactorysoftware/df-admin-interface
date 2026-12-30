import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { ROUTES } from '../shared/types/routes';
import { parseDfDate } from '../shared/utilities/access-usage';
import { normalizeError } from '../shared/utilities/app-error';
import { silent, toastOff } from '../shared/utilities/http-contexts';
import {
  ALERTS_API,
  STOPPED_CALLED,
  delivers,
  isFailing,
  isReady,
} from './alert-basics';
import { EventOption } from './alert-text';

export {
  ALERTS_API,
  OFFERED,
  STOPPED_CALLED,
  delivers,
  isFailing,
  isReady,
  isSetUp,
  missingBasics,
} from './alert-basics';

export interface AlertChannel {
  id: number;
  name: string;
  type: string;
  is_active: boolean;
  target: string;
  /** Not sent by an older server, which cannot change a channel either. */
  last_test_at?: string | null;
  last_ok?: boolean | null;
  last_error?: string | null;
  recipients?: string[];
  /** Null where messages have the time of the server. */
  timezone?: string | null;
  /** How messages arrive; the rest below comes with it. */
  state?: 'untried' | 'delivers' | 'partly' | 'fails';
  last_delivered_at?: string | null;
  last_failed_at?: string | null;
  failing_since?: string | null;
  /** The mail server that was tried last. */
  last_server?: { service_id: number; label: string } | null;
  /** Messages that go out once one arrives again. */
  waiting?: number;
}

/** What messages say about the server. Not sent by an older one, whose
 *  messages have no links and no time zone. */
export interface AlertServer {
  address: string | null;
  name: string | null;
  timezone: string;
}

/** The time zone of this browser, as the server names it. */
export const hereZone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Whether this server can send e-mail. */
export interface MailState {
  ready: boolean;
  service_id: number | null;
  reason: string | null;
  /** The e-mail service that sends the messages. */
  service?: string | null;
}

/** Settings of a rule that watches calls and keys. */
export interface RuleConditions {
  count?: number;
  minutes?: number;
  app_id?: number;
  service_id?: number;
}

export interface AlertRule {
  id: number;
  name: string;
  event_pattern: string;
  channel: string;
  channel_id: number;
  severity: string;
  rate_limit_seconds: number;
  template_message: string;
  is_active: boolean;
  conditions?: RuleConditions | null;
}

export interface TestResult {
  ok: boolean;
  text: string;
}

const FOR_ONE_KEY = ': used after it was stopped or replaced';

const isForAllKeys = ({ event_pattern, conditions }: AlertRule): boolean =>
  event_pattern === STOPPED_CALLED &&
  !conditions?.app_id &&
  !conditions?.service_id;

/** The rules are checked every minute. */
const LATE_MS = 5 * 60_000;

/** The channel to offer: one that has delivered before one nobody tried, and
 *  one that failed only when there is no other. */
export function bestChannel(channels: AlertChannel[]): AlertChannel | null {
  const rank = (channel: AlertChannel) =>
    isFailing(channel) ? 2 : channel.last_ok && delivers(channel) ? 0 : 1;
  return channels.filter(isReady).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Rules on calls and keys have waited too long for their check. Null before
 *  the first one: then nothing is known. */
export function lateSince(
  checkedAt: string | null | undefined,
  now = Date.now()
): Date | null {
  const at = parseDfDate(checkedAt);
  return at && now - at.getTime() > LATE_MS ? at : null;
}

/** Where e-mail is set up: the service that lacks something, or a new one. */
export function mailLink(
  mail: Pick<MailState, 'service_id'> | null | undefined
): {
  path: string[];
  query: Record<string, string>;
} {
  const services = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.UTILITY}`;
  return mail?.service_id
    ? { path: [services, `${mail.service_id}`], query: {} }
    : { path: [services, ROUTES.CREATE], query: { type: 'smtp_email' } };
}

/** What a key page has to know to offer an alert. */
export interface KeyAlerts {
  channels: AlertChannel[];
  rules: AlertRule[];
  mail: MailState | null;
  server?: AlertServer | null;
  checkedAt: string | null;
}

/** Channels and the rule for one key, for the pages that offer an alert. */
@Injectable({ providedIn: 'root' })
export class DfAlertChannelsService {
  private http = inject(HttpClient);

  /** Null where this server cannot watch keys, or not for this admin. */
  forKeys(): Observable<KeyAlerts | null> {
    const get = <T>(name: string) =>
      this.http.get<{
        resource?: T[];
        mail?: MailState;
        server?: AlertServer;
        checked_at?: string;
      }>(`${ALERTS_API}/${name}`, { context: silent() });
    return get<EventOption>('events').pipe(
      switchMap(events =>
        events?.resource?.some(({ pattern }) => pattern === STOPPED_CALLED)
          ? forkJoin([get<AlertChannel>('channels'), get<AlertRule>('rules')])
          : of(null)
      ),
      map(
        both =>
          both && {
            channels: both[0]?.resource ?? [],
            mail: both[0]?.mail ?? null,
            server: both[0]?.server ?? null,
            rules: both[1]?.resource ?? [],
            checkedAt: both[1]?.checked_at ?? null,
          }
      ),
      catchError(() => of(null))
    );
  }

  /** Turns on ready rules for a channel. One that it has and that is off is
   *  turned on, too. */
  addReady(
    channelId: number,
    events: string[],
    rules: AlertRule[] = []
  ): Observable<unknown> {
    // The rule that a key page made for one key is from now on the one for
    // all: two rules would tell the same.
    const one =
      events.includes(STOPPED_CALLED) && !rules.some(isForAllKeys)
        ? rules.find(
            rule =>
              rule.event_pattern === STOPPED_CALLED &&
              rule.channel_id === channelId &&
              rule.name.endsWith(FOR_ONE_KEY)
          )
        : undefined;
    if (!one) return this.addPresets(channelId, events);
    return this.http
      .put(
        `${ALERTS_API}/rules/${one.id}`,
        {
          name: 'Stopped or replaced key is used',
          is_active: true,
          conditions: {},
        },
        { context: toastOff() }
      )
      .pipe(switchMap(() => this.addPresets(channelId, events)));
  }

  private addPresets(channelId: number, events: string[]): Observable<unknown> {
    const context = toastOff();
    return this.http
      .post<{
        resource?: Array<{ id: number; is_active: boolean }>;
      }>(
        `${ALERTS_API}/rules/presets`,
        { channel_id: channelId, events },
        { context }
      )
      .pipe(
        switchMap(({ resource = [] }) => {
          const off = resource.filter(rule => !rule.is_active);
          return off.length
            ? forkJoin(
                off.map(({ id }) =>
                  this.http.put(
                    `${ALERTS_API}/rules/${id}`,
                    { is_active: true },
                    { context }
                  )
                )
              )
            : of(null);
        })
      );
  }

  /** Fails with an AppError that says what the server did not accept. */
  createEmail(
    recipients: string,
    server?: AlertServer | null
  ): Observable<number> {
    return this.http
      .post<{
        id: number;
      }>(
        `${ALERTS_API}/channels`,
        {
          name: 'E-mail',
          type: 'email',
          recipients,
          ...(server && { timezone: hereZone() }),
        },
        { context: toastOff() }
      )
      .pipe(map(({ id }) => id));
  }

  /** Tells the channel when somebody calls with this key while it is stopped,
   *  or with one it had before. */
  watchKey(
    key: { id: number; name: string },
    channelId: number,
    rules: AlertRule[]
  ): Observable<unknown> {
    const context = toastOff();
    // The rule for all keys tells it already, once its messages arrive.
    const all = rules.find(rule => rule.is_active && isForAllKeys(rule));
    if (all) {
      return this.http.put(
        `${ALERTS_API}/rules/${all.id}`,
        { channel_id: channelId },
        { context }
      );
    }
    const own = rules.find(
      ({ event_pattern, conditions }) =>
        event_pattern === STOPPED_CALLED && conditions?.app_id === key.id
    );
    return own
      ? this.http.put(
          `${ALERTS_API}/rules/${own.id}`,
          { is_active: true, channel_id: channelId },
          { context }
        )
      : this.http.post(
          `${ALERTS_API}/rules`,
          {
            name: `${key.name}${FOR_ONE_KEY}`,
            event_pattern: STOPPED_CALLED,
            channel_id: channelId,
            severity: 'warning',
            conditions: { app_id: key.id },
          },
          { context }
        );
  }

  test(channelId: number): Observable<TestResult> {
    return this.http
      .post<{ status: string; code?: number; message?: string }>(
        `${ALERTS_API}/channels/${channelId}/test`,
        {},
        // The result is shown at the channel.
        { context: toastOff() }
      )
      .pipe(
        map(({ status, code, message }) => {
          if (status === 'sent') return { ok: true, text: 'Test sent' };
          const reason = plain(message) || (code ? `HTTP ${code}` : '');
          return {
            ok: false,
            text: reason ? `Test failed: ${reason}` : 'Test failed',
          };
        }),
        catchError(err =>
          of({
            ok: false,
            text: `The test could not be started. ${plain(normalizeError(err).message)}`.trim(),
          })
        )
      );
  }
}

/** The message as a sentence; empty where it is markup or the name of a text. */
function plain(message = ''): string {
  return /<[a-z!/]/i.test(message) || message.startsWith('errors.')
    ? ''
    : message;
}

/** The rule that already tells somebody about this key. */
export function watching(
  { channels, rules }: KeyAlerts,
  keyId: number
): AlertChannel | null {
  for (const rule of rules) {
    if (
      rule.event_pattern !== STOPPED_CALLED ||
      !rule.is_active ||
      ![undefined, null, keyId].includes(rule.conditions?.app_id)
    ) {
      continue;
    }
    const channel = channels.find(({ id }) => id === rule.channel_id);
    if (channel && isReady(channel)) return channel;
  }
  return null;
}
