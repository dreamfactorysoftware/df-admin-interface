import type { AlertChannel, AlertRule } from './df-alert-channels.service';

/** Apart from the service, so that what is set up can be told without it. */
export const ALERTS_API = '/_internal/alerts';
export const STOPPED_CALLED = 'key.stopped_called';
/** What the API returns as the target of a channel without an address. */
const NO_TARGET = 'not configured';

type Channel = Pick<AlertChannel, 'id' | 'target' | 'is_active'> &
  Partial<Pick<AlertChannel, 'state' | 'last_ok'>>;
type Rule = Pick<
  AlertRule,
  'event_pattern' | 'is_active' | 'channel_id' | 'conditions'
>;

export const isSetUp = ({ target }: Pick<Channel, 'target'>): boolean =>
  !!target && target !== NO_TARGET;

export const isReady = (channel: Channel): boolean =>
  isSetUp(channel) && channel.is_active;

/** The last message to it did not arrive, or not to everybody. */
export const isFailing = (channel: Channel): boolean =>
  isReady(channel) &&
  (channel.state
    ? channel.state === 'fails' || channel.state === 'partly'
    : channel.last_ok === false);

/** A message arrived there and the last one did as well. An older server does
 *  not say, so being set up has to do. */
export const delivers = (channel: Channel): boolean =>
  isReady(channel) &&
  (channel.state ? channel.state === 'delivers' : !isFailing(channel));

/** What an admin should not have to find out alone: an API that fails, and a
 *  key that is refused again and again. */
export const BASICS = ['api.failing', 'key.refused_repeatedly'];

/** What is offered once an alert works: these, every key that is used after it
 *  was stopped, not only the one somebody looked at, and the server itself. */
export const OFFERED = [...BASICS, STOPPED_CALLED, 'server.problem'];

/** Which of them no rule tells anybody about, for all keys and APIs. */
export function missingBasics(
  channels: Channel[],
  rules: Rule[],
  events = BASICS
): string[] {
  const ready = new Set(channels.filter(isReady).map(({ id }) => id));
  return events.filter(
    event =>
      !rules.some(
        ({ event_pattern, is_active, channel_id, conditions }) =>
          event_pattern === event &&
          is_active &&
          ready.has(channel_id) &&
          !conditions?.app_id &&
          !conditions?.service_id
      )
  );
}
