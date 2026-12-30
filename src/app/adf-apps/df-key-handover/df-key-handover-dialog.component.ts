import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  CopyText,
  DfCopyTextsComponent,
} from 'src/app/shared/access/df-copy-texts.component';
import { replacedText } from '../df-key-panel/developer-text';

export interface HandoverData {
  name: string;
  apiKey: string;
  keyId: number;
  /** Calls with it are answered. */
  active: boolean;
  /** Until when the old key goes on, in words; null once it has ended. */
  oldUntil?: string | null;
  /** The key left this page. */
  copied: () => void;
}

/** The new key for an app that is already built: the key and a message. */
@Component({
  selector: 'df-key-handover-dialog',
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
      {{ 'apps.handover.title' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <df-copy-texts
        testId="handover"
        [primary]="true"
        [texts]="texts()"
        [secret]="data.apiKey"
        [keyId]="data.keyId"
        [asksAddress]="false"
        (keyLeft)="data.copied()"></df-copy-texts>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
})
export class DfKeyHandoverDialogComponent {
  readonly data = inject<HandoverData>(MAT_DIALOG_DATA);
  private transloco = inject(TranslocoService);

  readonly texts = computed((): CopyText[] => [
    {
      id: 'developer',
      text: replacedText(this.data, (key, params) =>
        this.transloco.translate(key, params)
      ),
    },
  ]);
}
