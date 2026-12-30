import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  CopyText,
  DfCopyTextsComponent,
} from 'src/app/shared/access/df-copy-texts.component';

export interface KeyTextsData {
  name: string;
  apiKey: string;
  keyId: number | null;
  /** The page behind it writes them, once it knows what the key may do. */
  texts: () => CopyText[];
  /** What the text for a developer cannot say yet, and how to read it again. */
  lacks: () => 'reading' | 'failed' | null;
  again: () => void;
  /** No app has called yet. */
  waits: () => boolean;
  copied: () => void;
}

/** What a waiting key needs: its texts, and whether the first call came. */
@Component({
  selector: 'df-key-texts-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfCopyTextsComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'apps.firstCall.title' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <p role="status" data-testid="key-first-call">
        {{
          (data.waits() ? 'apps.firstCall.waits' : 'apps.firstCall.came')
            | transloco
        }}<i
          class="df-square"
          aria-hidden="true"
          [attr.data-st]="data.waits() ? 'warn' : 'ok'"></i>
      </p>
      <df-copy-texts
        testId="key-first-text"
        [primary]="true"
        [covered]="true"
        [texts]="data.texts()"
        [secret]="data.apiKey"
        [keyId]="data.keyId"
        [lacks]="data.lacks()"
        (again)="data.again()"
        (keyLeft)="data.copied()"></df-copy-texts>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-item);
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfKeyTextsDialogComponent {
  readonly data = inject<KeyTextsData>(MAT_DIALOG_DATA);
}
