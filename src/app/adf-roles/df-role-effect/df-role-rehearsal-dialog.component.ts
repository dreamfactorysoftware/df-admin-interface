import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfRehearsalComponent } from 'src/app/shared/rehearsal/df-rehearsal.component';
import type { RehearsalRequest } from 'src/app/shared/rehearsal/rehearsal.types';

/** Every program with the role, and how it goes on once this is saved. */
@Component({
  selector: 'df-role-rehearsal-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfRehearsalComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ 'roles.effect.saved' | transloco }}</h2>
    <mat-dialog-content>
      <df-rehearsal [change]="change"></df-rehearsal>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
})
export class DfRoleRehearsalDialogComponent {
  readonly change = inject<RehearsalRequest>(MAT_DIALOG_DATA);
}
