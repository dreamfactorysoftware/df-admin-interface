import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  Injector,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
} from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, filter, map, switchMap, tap } from 'rxjs';
import { SAMPLE_NAME } from 'src/app/shared/sample/sample-name';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import type { RequestOptions } from 'src/app/shared/types/generic-http';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';
import { DfKeysLeftComponent } from './df-keys-left.component';
import { Ending, KeyRef, KeysLeftService } from './keys-left.service';

export interface DeleteApiData extends Ending {
  /** The name its pages carry; else `name`. */
  label?: string;
  /** What is gone with it, as a translation key. */
  message: string;
  /** It is switched off, not deleted. */
  stop?: boolean;
}

/** What became of the file with the made-up data. */
interface SampleFile {
  deleted: boolean;
  reason?: 'not_sample' | 'other_tables' | 'in_use' | 'failed' | null;
}

/** Asks before an API is deleted or switched off. Closes with the keys to stop as well. */
@Component({
  selector: 'df-delete-api-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfKeysLeftComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{
        (data.stop ? 'keysLeft.stopTitle' : 'confirmDeleteItem')
          | transloco: { name: data.label || data.name }
      }}
    </h2>
    <mat-dialog-content>
      <p>{{ data.message | transloco: { name: data.name } }}</p>
      <df-keys-left #left [ending]="ending"></df-keys-left>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button
        mat-flat-button
        color="warn"
        type="button"
        data-testid="confirm-dialog-confirm"
        [mat-dialog-close]="left.chosen()">
        {{ label(left.chosen()) | transloco: counts(left.chosen()) }}
      </button>
      <button
        mat-button
        mat-dialog-close
        cdkFocusInitial
        type="button"
        data-testid="confirm-dialog-cancel">
        {{ 'keepIt' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: ['p { margin: 0; }'],
})
export class DfDeleteApiDialogComponent {
  readonly data = inject<DeleteApiData>(MAT_DIALOG_DATA);

  readonly ending: Ending = { ...this.data, gone: !this.data.stop };

  counts(keys: KeyRef[]): { n: number; gone: number } {
    const gone = keys.filter(key => key.gone).length;
    return { n: keys.length - gone, gone };
  }

  /** The button says everything it does. */
  label(keys: KeyRef[]): string {
    const { n, gone } = this.counts(keys);
    if (gone) {
      return `keysLeft.${n ? 'deleteSome' : gone === 1 ? 'deleteBothOne' : 'deleteBoth'}`;
    }
    if (!n) return this.data.stop ? 'keysLeft.stopOne' : 'delete';
    const both = this.data.stop ? 'stopBoth' : 'deleteAndStop';
    return `keysLeft.${both}${n === 1 ? 'One' : ''}`;
  }
}

@Injectable({ providedIn: 'root' })
export class DfDeleteApiService {
  private dialog = inject(MatDialog);
  private keys = inject(KeysLeftService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private injector = inject(Injector);

  /**
   * Asks, deletes or stops, then stops or deletes the keys that were ticked as well.
   * Emits when all that is done, nothing when the answer was no.
   */
  ask(
    asked: DeleteApiData,
    end: (options: Partial<RequestOptions>) => Observable<unknown>
  ): Observable<void> {
    const file = !asked.stop && this.hasFile(asked.name);
    const data = file ? { ...asked, message: 'deleteNote.sample' } : asked;
    const options = file
      ? { additionalParams: [{ key: 'sample_file', value: true }] }
      : {};
    return this.dialog
      .open<DfDeleteApiDialogComponent, DeleteApiData, KeyRef[] | ''>(
        DfDeleteApiDialogComponent,
        { data, ...DF_DIALOG.small, restoreFocus: dialogOpener() }
      )
      .afterClosed()
      .pipe(
        filter((chosen): chosen is KeyRef[] => Array.isArray(chosen)),
        switchMap(chosen =>
          end(options).pipe(
            tap(answer => this.sayFile(answer)),
            map(() => chosen)
          )
        ),
        switchMap(chosen => this.stopKeys(chosen))
      );
  }

  /** Sample data, on a server that can delete the file it is in. */
  private hasFile(name: string): boolean {
    return (
      name.startsWith(SAMPLE_NAME) &&
      !!this.injector.get(DfSystemConfigDataService).environment?.platform
        ?.sampleFile
    );
  }

  /** Only what the server says about the file; nothing where it says nothing,
   *  or where the API held something else. */
  private sayFile(answer: unknown): void {
    const file = (answer as { sampleFile?: SampleFile } | null)?.sampleFile;
    if (!file || file.reason === 'not_sample') return;
    this.snackbar.openSnackBar(
      this.transloco.translate(
        `sampleFile.${file.deleted ? 'deleted' : (file.reason ?? 'failed')}`
      ),
      file.deleted ? 'success' : 'warning'
    );
  }

  /** Names those that are still there afterwards. */
  stopKeys(chosen: KeyRef[]): Observable<void> {
    return this.keys.stop(chosen).pipe(
      map(running => {
        if (!running.length) return;
        this.snackbar.openSnackBar(
          this.transloco.translate('keysLeft.stillRunning', {
            names: running.join(', '),
          }),
          'error'
        );
      })
    );
  }
}
