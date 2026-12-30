import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { BASE_URL } from '../shared/constants/urls';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { ROUTES } from '../shared/types/routes';
import { normalizeError } from '../shared/utilities/app-error';
import { toastOff } from '../shared/utilities/http-contexts';
import { PersonalColumn } from './masking-impact';

/** Opens the comparison of who gets what of a table, on the page of its API. */
@Injectable({ providedIn: 'root' })
export class DfCompareLinkService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private snackbar = inject(DfSnackbarService);

  private from: { service: string; table: string; column?: string } | null =
    null;

  /** The column of this table that the comparison was last opened from. */
  columnOf(service: string, table: string): string | undefined {
    const { from } = this;
    return from?.service === service && from.table === table
      ? from.column
      : undefined;
  }

  /** Pages about masking know an API by its name, its page by its id. */
  open(service: string, table: string, column?: string): void {
    this.from = { service, table, column };
    this.http
      .get<{
        resource?: Array<{ id: number; name: string }>;
      }>(`${BASE_URL}/system/service`, {
        params: { fields: 'id,name' },
        context: toastOff(),
      })
      .subscribe({
        next: ({ resource }) => {
          const found = resource?.find(({ name }) => name === service);
          if (!found) return;
          this.router.navigate(
            [
              '/',
              ROUTES.API_CONNECTIONS,
              ROUTES.API_TYPES,
              ROUTES.DATABASE,
              found.id,
            ],
            { queryParams: { compare: table } }
          );
        },
        error: e => this.snackbar.openError(normalizeError(e)),
      });
  }
}

/** The table that shows best what masking does: the strictest kind of data
 *  that some key can read. */
export function tableToCompare(
  columns: PersonalColumn[],
  unread: PersonalColumn[] | null | undefined
): PersonalColumn | null {
  const read = columns.filter(c => !unread?.some(u => u.id === c.id));
  const from = read.length ? read : columns;
  return from.find(c => c.tier === 'restricted') ?? from[0] ?? null;
}
