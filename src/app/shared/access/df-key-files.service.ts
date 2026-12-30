import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { concatMap, from, map, of, switchMap, take, toArray } from 'rxjs';
import {
  DfOpenApiFileService,
  OpenApiFile,
} from 'src/app/adf-api-docs/df-api-docs/df-openapi-file.service';
import { DfServerSettingsService } from '../services/df-server-settings.service';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { DfSetupService } from '../setup/df-setup.service';
import { ApiRow } from '../setup/setup.types';
import { ROUTES } from '../types/routes';
import { normalizeError } from '../utilities/app-error';
import { verbsFor } from './access-rule';
import { Caller } from './access.types';
import { DfCallersService } from './df-callers.service';
import { ADDRESS_SETTING } from './df-server-address.service';

/** A key for more APIs than this gets their files on its page. */
const MOST = 4;
const KEYS = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
const DATABASES = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}/`;

/** The files of the APIs that a key can call. */
export function filesFor(
  { keyId, name, rows }: Caller,
  apis: Array<Pick<ApiRow, 'name' | 'type' | 'link'>>
): OpenApiFile[] {
  const named = new Set(rows.map(row => row.service));
  return apis
    .filter(
      api =>
        api.type !== 'mcp' &&
        rows.some(({ verbMask }) => verbMask > 0) &&
        (named.has(api.name) || verbsFor(rows, api.name, '') > 0)
    )
    .map(api => ({
      service: api.name,
      withTables: api.link.startsWith(DATABASES),
      key: { name, rows },
      who: { key: keyId },
    }));
}

/** Saves the OpenAPI files of one key without its page. */
@Injectable({ providedIn: 'root' })
export class DfKeyFilesService {
  private callers = inject(DfCallersService);
  private setup = inject(DfSetupService);
  private files = inject(DfOpenApiFileService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private router = inject(Router);
  private canOpen = toSignal(inject(DfServerSettingsService).canOpen$, {
    initialValue: false,
  });

  save(keyId: number): void {
    const apis = this.setup.state()?.rows ?? [];
    this.callers
      .all()
      .pipe(
        take(1),
        map(callers => callers.find(caller => caller.keyId === keyId)),
        switchMap(caller => {
          const files = caller ? filesFor(caller, apis) : [];
          return !files.length || files.length > MOST
            ? of(null)
            : from(files).pipe(
                concatMap(file => this.files.save(file)),
                toArray()
              );
        })
      )
      .subscribe({
        next: names => {
          if (!names) {
            void this.router.navigate([`${KEYS}/${keyId}`]);
            return;
          }
          const saved = this.transloco.translate<string>(
            'giveAccess.texts.fileSaved',
            { name: names.join(', ') }
          );
          // Whoever gets the file cannot open this address.
          const local = this.files.onlyHere();
          this.snackbar.openSnackBar(
            local
              ? `${saved}. ${this.transloco.translate('giveAccess.texts.fileLocal')}`
              : saved,
            local ? 'warning' : 'success',
            local && this.canOpen()
              ? { text: 'giveAccess.texts.fileAddress', path: ADDRESS_SETTING }
              : undefined
          );
        },
        error: (error: unknown) =>
          this.snackbar.openError(normalizeError(error)),
      });
  }
}
