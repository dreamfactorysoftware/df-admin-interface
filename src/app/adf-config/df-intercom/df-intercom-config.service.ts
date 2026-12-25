import { Injectable, Inject } from '@angular/core';
import { Observable, of, BehaviorSubject } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  filter,
  map,
  switchMap,
  tap,
} from 'rxjs/operators';
import { DfUserDataService } from '../../shared/services/df-user-data.service';
import { DfBaseCrudService } from '../../shared/services/df-base-crud.service';
import { LOOKUP_KEYS_SERVICE_TOKEN } from '../../shared/constants/tokens';

export interface IntercomConfig {
  intercomWidget?: boolean;
  intercomAppId?: string;
}

@Injectable({
  providedIn: 'root',
})
export class DfIntercomConfigService {
  private configSubject = new BehaviorSubject<IntercomConfig>({
    intercomWidget: true,
  });
  public config$ = this.configSubject.asObservable();
  private readonly INTERCOM_KEY = 'intercom_widget_enabled';

  constructor(
    @Inject(LOOKUP_KEYS_SERVICE_TOKEN) private lookupService: DfBaseCrudService,
    userData: DfUserDataService
  ) {
    // The setting can only be read with a session, so read it at each sign-in.
    userData.userData$
      .pipe(
        map(user => user?.id),
        distinctUntilChanged(),
        filter(Boolean),
        switchMap(() => this.getConfig())
      )
      .subscribe();
  }

  getConfig(): Observable<IntercomConfig> {
    // Silent by design: the widget falls back to defaults on failure; a toast
    // for a background config probe would be noise.
    return this.lookupService
      .getAll<any>({
        filter: `name="${this.INTERCOM_KEY}"`,
        errorHandling: 'silent',
      })
      .pipe(
        map(response => {
          const lookupKey = response?.resource?.[0];
          const config: IntercomConfig = {
            intercomWidget: lookupKey ? lookupKey.value === 'true' : true,
            intercomAppId: 'ymvqkyiw',
          };
          this.configSubject.next(config);
          return config;
        }),
        catchError(() => {
          const defaultConfig: IntercomConfig = {
            intercomWidget: true,
            intercomAppId: 'ymvqkyiw',
          };
          this.configSubject.next(defaultConfig);
          return of(defaultConfig);
        })
      );
  }

  updateConfig(config: IntercomConfig): Observable<any> {
    const value = config.intercomWidget ? 'true' : 'false';

    return (
      this.lookupService
        // Silent by design: a failed existence probe falls through to create.
        .getAll<any>({
          filter: `name="${this.INTERCOM_KEY}"`,
          errorHandling: 'silent',
        })
        .pipe(
          map(response => response?.resource?.[0]),
          catchError(() => of(null)),
          switchMap(existingKey => {
            if (existingKey) {
              return this.lookupService.patch(existingKey.id, { value }).pipe(
                tap(() => {
                  this.configSubject.next(config);
                })
              );
            } else {
              const payload = {
                resource: [
                  {
                    name: this.INTERCOM_KEY,
                    value,
                    private: false,
                  },
                ],
              };
              return this.lookupService.create(payload).pipe(
                tap(() => {
                  this.configSubject.next(config);
                })
              );
            }
          }),
          catchError(error => {
            console.error('Failed to update Intercom config:', error);
            throw error;
          })
        )
    );
  }

  get currentConfig(): IntercomConfig {
    return this.configSubject.value;
  }

  get isIntercomEnabled(): boolean {
    return this.configSubject.value.intercomWidget ?? true;
  }
}
