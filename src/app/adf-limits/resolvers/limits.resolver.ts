import { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { inject } from '@angular/core';
import { LimitType } from 'src/app/shared/types/limit';
import { LIMIT_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { DfPaywallService } from 'src/app/shared/services/df-paywall.service';
import { catchError, of, switchMap } from 'rxjs';
import { emptyListWithError } from 'src/app/shared/utilities/app-error';
import { LIMIT_RELATIONS } from '../types';

export const limitsResolver =
  (
    limit?: number
  ): ResolveFn<GenericListResponse<LimitType> | LimitType | string> =>
  (route: ActivatedRouteSnapshot) => {
    const paywallService = inject(DfPaywallService);
    const limitsService = inject(LIMIT_SERVICE_TOKEN);
    return paywallService.activatePaywall('limit').pipe(
      switchMap(activated => {
        if (activated) {
          return of('paywall');
        } else {
          const id = route.paramMap.get('id');
          if (!id) {
            // List branch only: complete navigation on failure so the table
            // shell renders the error state with Retry. The detail branch
            // below keeps its own error contract.
            return limitsService
              .getAll<GenericListResponse<LimitType>>({
                limit,
                sort: 'name',
                related: LIMIT_RELATIONS,
                errorHandling: 'toast-off',
              })
              .pipe(catchError(err => of(emptyListWithError(err))));
          }
          return limitsService.get<LimitType>(id);
        }
      })
    );
  };
