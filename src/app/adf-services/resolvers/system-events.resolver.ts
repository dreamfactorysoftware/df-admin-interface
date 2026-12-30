import { Injector } from '@angular/core';
import { Observable } from 'rxjs';
import { EVENTS_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { GenericListResponse } from 'src/app/shared/types/generic-http';

/** Every event there is. The server asks every database for it, which can take
 *  long, so no page waits for it. */
export const systemEvents = (
  injector: Injector
): Observable<GenericListResponse<string>> =>
  injector.get(EVENTS_SERVICE_TOKEN).getAll<GenericListResponse<string>>({
    additionalParams: [{ key: 'as_list', value: true }],
  });
