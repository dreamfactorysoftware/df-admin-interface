import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import type { RehearsalRequest } from 'src/app/shared/rehearsal/rehearsal.types';
import { CheckFix } from '../check-fix';
import { CheckAfter, DfCheckAfterComponent } from '../df-check-after.component';

export interface FixDialogData {
  title: string;
  fix: CheckFix;
  /** It counts only later: once new keys come masked (true), or once masking
   *  is on (false). */
  later: boolean | null;
  /** It could be read who gets what. */
  known: boolean;
  /** Forms that change, on a server that shows what happens then. */
  columns?: RehearsalRequest['columns'] | null;
  /** What passes then, and who still gets real values. */
  after?: CheckAfter | null;
}

/** One check, one setting: what changes and who notices. */
@Component({
  selector: 'df-compliance-fix-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfRehearsalComponent,
    DfCheckAfterComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <div mat-dialog-content>
      <p data-testid="cp-fix-change">
        {{
          'compliance.fixDialog.change.' + data.fix.change
            | transloco: data.fix.params
        }}
      </p>
      <df-rehearsal
        *ngIf="data.columns as columns; else named"
        [change]="{ columns }"></df-rehearsal>
      <ng-template #named>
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
        <p *ngIf="data.later !== null" class="later">
          {{
            'compliance.fixDialog.' + (data.later ? 'laterNew' : 'later')
              | transloco
          }}
        </p>
      </ng-template>
      <p *ngIf="data.after as after" data-testid="cp-fix-after">
        <df-check-after [after]="after"></df-check-after>
      </p>
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        cdkFocusInitial
        [mat-dialog-close]="true"
        data-testid="cp-fix-confirm">
        {{ 'compliance.fixDialog.confirm' | transloco }}
      </button>
      <button
        mat-button
        type="button"
        [mat-dialog-close]="false"
        data-testid="cp-fix-cancel">
        {{ 'compliance.cancel' | transloco }}
      </button>
    </div>
  `,
  styles: [
    `
      @use '../../shared/components/df-dialog-surface' as *;
      @include df-dialog-surface;

      p {
        margin: 0;
      }

      p + p {
        margin-top: var(--df-gap-control);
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
