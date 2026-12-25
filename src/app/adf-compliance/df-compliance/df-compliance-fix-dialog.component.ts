import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { MaskingMode } from '../../adf-data-masking/data-masking.types';
import { CheckFix } from '../check-fix';

export interface FixDialogData {
  title: string;
  fix: CheckFix;
  mode: MaskingMode | null;
  /** The Preview log could be read. */
  known: boolean;
}

/** One check, one setting: what changes and who notices. */
@Component({
  selector: 'df-compliance-fix-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, MatDialogModule, TranslocoPipe],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <p data-testid="cp-fix-change">
        {{
          'compliance.fixDialog.change.' + data.fix.change
            | transloco: data.fix.params
        }}
      </p>
      <p data-testid="cp-fix-affected">
        <ng-container *ngIf="data.fix.affected.length; else nobody">
          {{
            'compliance.fixDialog.affected'
              | transloco: { names: data.fix.affected.join(', ') }
          }}
        </ng-container>
        <ng-template #nobody>{{
          'compliance.fixDialog.' + (data.known ? 'nobody' : 'unknown')
            | transloco
        }}</ng-template>
      </p>
      <p *ngIf="data.mode !== 'on'" class="later">
        {{ 'compliance.fixDialog.later' | transloco }}
      </p>
    </div>
    <div mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        [mat-dialog-close]="false"
        data-testid="cp-fix-cancel">
        {{ 'compliance.cancel' | transloco }}
      </button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        cdkFocusInitial
        [mat-dialog-close]="true"
        data-testid="cp-fix-confirm">
        {{ 'compliance.fixDialog.confirm' | transloco }}
      </button>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      p {
        margin: 0 0 var(--df-space-3);
      }

      .later {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfComplianceFixDialogComponent {
  readonly data = inject<FixDialogData>(MAT_DIALOG_DATA);
}
