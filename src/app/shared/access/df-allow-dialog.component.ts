import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import type { AllowChoice } from './df-allow-table.service';
import { DfAllowValuesComponent } from './df-allow-values.component';
import { allowWord } from './allow-columns';
import type { Picks } from './column-picks';
import type { Values } from './real-values';

export interface AllowDialogData {
  title: string;
  /** Name of the key. */
  name: string;
  choice: AllowChoice;
}

export interface AllowAnswer {
  values: Values;
  picks: Picks;
}

/** Asks how personal data goes out before a key may read a table. Closes with
 *  the answer, or with nothing. */
@Component({
  selector: 'df-allow-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfAllowValuesComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <df-allow-values
        [choice]="data.choice"
        [name]="data.name"
        [(values)]="values"
        [(picks)]="picks"></df-allow-values>
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        cdkFocusInitial
        data-testid="allow-dialog-confirm"
        [mat-dialog-close]="{ values, picks }">
        {{ 'liveData.allow.' + word | transloco }}
      </button>
      <button mat-button mat-dialog-close type="button">
        {{ 'cancel' | transloco }}
      </button>
    </div>
  `,
})
export class DfAllowDialogComponent {
  readonly data = inject<AllowDialogData>(MAT_DIALOG_DATA);
  values: Values = this.data.choice.start;
  picks: Picks = new Map();

  get word(): string {
    return allowWord(this.data.choice, this.values, this.picks);
  }
}
