import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Inject,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { NavigationStart, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { filter } from 'rxjs';
import type { Call, CallFilter } from 'src/app/shared/calls/calls.types';
import { DfCallsComponent } from 'src/app/shared/calls/df-calls.component';
import { Admins, Effect, Rights, verdict } from '../role-effect';

export interface RoleEffectData {
  effect: Effect;
  saved: Rights;
  next: Rights;
  admins: Admins;
  filter: CallFilter;
}

/** The calls behind the line in the save bar. */
@UntilDestroy()
@Component({
  selector: 'df-role-effect-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfCallsComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{
        (refused ? 'roles.effect.title' : 'roles.effect.unsureTitle')
          | transloco
      }}
    </h2>
    <mat-dialog-content>
      <df-calls *ngIf="refused" [filter]="refused" [only]="isRefused">
      </df-calls>
      <ng-container *ngIf="unsure">
        <h3 *ngIf="refused">{{ 'roles.effect.unsureTitle' | transloco }}</h3>
        <p *ngFor="let why of data.effect.why">
          {{ 'roles.effect.why.' + why | transloco }}
        </p>
        <df-calls [filter]="unsure" [only]="isUnsure"></df-calls>
      </ng-container>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button mat-dialog-close type="button">
        {{ 'close' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      h3 {
        margin: var(--df-gap-block) 0 var(--df-gap-control);
        font: var(--df-type-lead);
      }
      p {
        margin: 0 0 var(--df-gap-item);
      }
    `,
  ],
})
export class DfRoleEffectDialogComponent {
  readonly refused: CallFilter | null;
  readonly unsure: CallFilter | null;

  constructor(@Inject(MAT_DIALOG_DATA) readonly data: RoleEffectData) {
    const { effect, filter: asked } = data;
    this.refused = effect.refused.calls
      ? { ...asked, ...effect.refused.filter }
      : null;
    this.unsure = effect.unsure.calls
      ? { ...asked, ...effect.unsure.filter }
      : null;
    // A link in the list leaves the page.
    const ref = inject(MatDialogRef);
    inject(Router)
      .events.pipe(
        filter(event => event instanceof NavigationStart),
        untilDestroyed(this)
      )
      .subscribe(() => ref.close());
  }

  private judge = (call: Call) =>
    verdict(this.data.saved, this.data.next, call, this.data.admins);
  readonly isRefused = (call: Call) => this.judge(call) === 'refused';
  readonly isUnsure = (call: Call) =>
    !['refused', 'passes'].includes(this.judge(call));
}
