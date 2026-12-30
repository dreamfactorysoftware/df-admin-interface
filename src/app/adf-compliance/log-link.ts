import { Params } from '@angular/router';
import { activityParams } from '../shared/calls/activity-params';
import { Outcome } from '../shared/calls/calls.types';
import { parseDfDate } from '../shared/utilities/access-usage';
import { LogFilter } from './compliance.types';

/** The address of Activity that lists the calls behind a number, from the
 *  filter the server sent with it. */
export function logLink(filter: LogFilter): Params {
  const text = (name: string) =>
    filter[name] === undefined ? undefined : String(filter[name]);
  const flag = (name: string) => filter[name] as boolean | undefined;
  const id = (name: string) => filter[name] as number | undefined;
  return {
    ...activityParams({
      appId: id('app_id'),
      userId: id('user_id'),
      roleId: id('role_id'),
      service: text('service'),
      table: text('table'),
      column: text('column'),
      outcome: text('outcome')?.split(',') as Outcome[] | undefined,
      console: flag('console'),
      admins: flag('admins'),
      agents: flag('agents'),
      since: parseDfDate(text('since')) ?? undefined,
    }),
    personal: text('personal'),
  };
}

/** The same calls, but those where nobody knows how the values went out. */
export const notKnownOf = (filter: LogFilter): LogFilter => ({
  ...filter,
  personal: 'not_known',
});
