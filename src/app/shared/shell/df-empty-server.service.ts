import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  distinctUntilChanged,
  forkJoin,
  map,
  of,
  switchMap,
} from 'rxjs';
import { URLS } from '../constants/urls';
import { DfUserDataService } from '../services/df-user-data.service';
import { Kept } from '../state/kept';
import { isBuiltIn } from '../utilities/built-in-key';
import { silent } from '../utilities/http-contexts';
import { filterUserServices } from '../utilities/user-services';
import { whoIs } from './who';

const KEEP_MS = 60_000;

/** Whether somebody has put an API or a key on this server yet. */
@Injectable({ providedIn: 'root' })
export class DfEmptyServerService {
  private http = inject(HttpClient);
  private kept = new Kept(() => this.read(), KEEP_MS, 'apis', 'keys');

  /** Null while it is not known, and for everybody who cannot know it. */
  readonly empty = toSignal(
    inject(DfUserDataService).userData$.pipe(
      map(user => whoIs(user) === 'admin'),
      distinctUntilChanged(),
      switchMap(admin => (admin ? this.kept.live$ : of(null)))
    ),
    { initialValue: null }
  );

  private read() {
    const list = <T>(url: string, fields: string) =>
      this.http
        .get<{ resource?: T[] }>(url, {
          params: { fields, limit: 0 },
          context: silent(),
        })
        .pipe(map(answer => answer?.resource ?? []));
    return forkJoin([
      list<{ name: string; type: string; createdById: number | null }>(
        URLS.SYSTEM_SERVICE,
        'name,type,created_by_id'
      ),
      list<{ roleId: number | null; createdById: number | null }>(
        URLS.APP,
        'role_id,created_by_id'
      ),
    ]).pipe(
      map(
        ([services, keys]): boolean | null =>
          !filterUserServices(services).length && keys.every(isBuiltIn)
      ),
      catchError(() => of(null))
    );
  }
}
