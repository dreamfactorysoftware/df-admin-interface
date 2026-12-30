import { NgIf } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';

export interface StartKeyData {
  name: string;
  note: string;
  /** Who stopped it, and when. */
  by: Pick<TranslatableText, 'key' | 'params'> & { when: TranslatableText };
}

export type StartKeyChoice = 'start' | 'replace';

/** Asks before a key is started that somebody stopped: it may have been for a
 *  reason, and then a new key is the way. */
@Component({
  selector: 'df-start-key-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>
      {{ 'apps.stop.startTitle' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content data-testid="start-key-note">
      <p>
        {{
          'apps.stoppedBy.' + data.by.key
            | transloco
              : {
                  name: data.by.params?.['name'],
                  when: data.by.when.key | transloco: data.by.when.params,
                }
        }}
      </p>
      <p *ngIf="data.note">
        <q>{{ data.note }}</q>
      </p>
      <!-- Does the opposite of starting it, so it stands away from there. -->
      <button
        mat-stroked-button
        type="button"
        data-testid="start-key-replace"
        mat-dialog-close="replace">
        {{ 'apps.stop.leaked' | transloco }}
      </button>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button
        mat-flat-button
        cdkFocusInitial
        color="primary"
        type="button"
        data-testid="start-key-confirm"
        mat-dialog-close="start">
        {{ 'apps.stop.start' | transloco }}
      </button>
      <button mat-button mat-dialog-close type="button">
        {{ 'cancel' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      p + p {
        margin-top: var(--df-gap-control);
      }
      mat-dialog-content button {
        margin-top: var(--df-gap-item);
      }
    `,
  ],
})
export class DfStartKeyDialogComponent {
  readonly data = inject<StartKeyData>(MAT_DIALOG_DATA);
}
