import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';

/** Asks before a database is read that sends a bill for each use. Closes with
 *  true, or undefined when nothing is to be read. */
@Component({
  selector: 'df-paid-dialog',
  standalone: true,
  imports: [
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ 'charged.ask.title' | transloco: { api } }}</h2>
    <div mat-dialog-content data-testid="paid-dialog">
      <p>{{ 'charged.ask.text' | transloco }}</p>
      <mat-checkbox
        cdkFocusInitial
        data-testid="paid-known"
        [checked]="known()"
        (change)="known.set($event.checked)"
        >{{ 'charged.known' | transloco }}</mat-checkbox
      >
      <p *ngIf="missing() && !known()" class="missing" role="alert">
        {{ 'charged.ask.tick' | transloco }}
      </p>
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        type="button"
        data-testid="paid-yes"
        [attr.aria-disabled]="!known() || null"
        (click)="read()">
        {{ 'charged.ask.read' | transloco }}
      </button>
      <button mat-button mat-dialog-close type="button" data-testid="paid-no">
        {{ 'cancel' | transloco }}
      </button>
    </div>
  `,
  styles: [
    `
      p {
        margin: 0 0 var(--df-gap-item);
      }
      .missing {
        margin: var(--df-gap-control) 0 0;
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfPaidDialogComponent {
  private dialog =
    inject<MatDialogRef<DfPaidDialogComponent, boolean>>(MatDialogRef);
  readonly api = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    inject<readonly string[]>(MAT_DIALOG_DATA)
  );
  readonly known = signal(false);
  readonly missing = signal(false);

  read(): void {
    if (this.known()) this.dialog.close(true);
    else this.missing.set(true);
  }
}
