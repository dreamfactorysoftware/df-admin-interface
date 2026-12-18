import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { URLS } from '../constants/urls';
import { GenericListResponse } from '../types/generic-http';
import { silent } from '../utilities/http-contexts';

/**
 * Script engines available on this instance (system/script_type). The server
 * lists only the engines that DF_SCRIPTING_DISABLE leaves on, so the editors
 * offer those. The setting can change while the app is open, so every editor
 * asks again each time it opens.
 */
@Injectable({ providedIn: 'root' })
export class DfScriptEnginesService {
  private http = inject(HttpClient);

  /**
   * Lower case engine names, e.g. ["nodejs", "php"]. Null when the list
   * cannot be read (for example a role without access to it); callers then
   * offer every script type and the server still decides on save.
   */
  available(): Observable<string[] | null> {
    return this.http
      .get<GenericListResponse<{ name: string }>>(URLS.SCRIPT_TYPE, {
        headers: { 'Cache-Control': 'no-cache, private' },
        context: silent(),
      })
      .pipe(
        map(response =>
          Array.isArray(response?.resource)
            ? response.resource
                .map(type => String(type?.name ?? '').toLowerCase())
                .filter(name => name !== '')
            : null
        ),
        catchError(() => of(null))
      );
  }
}
