import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { TranslocoPipe } from '@ngneat/transloco';
import { EMPTY, concat, last, switchMap } from 'rxjs';
import { DfRulesService } from '../rules/df-rules.service';
import { DfPaidReadsService } from '../live/paid-reads.service';
import { DfPersonalColumnsService } from './df-personal-columns.service';

/** Scans the databases that something waits for. Closes with true when that
 *  is done, or undefined when nobody wants it. */
@Component({
  selector: 'df-scan-first-dialog',
  standalone: true,
  imports: [NgIf, MatButtonModule, MatDialogModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ 'scanFirst.title' | transloco: { apis } }}</h2>
    <div mat-dialog-content data-testid="scan-first">
      <p>{{ 'scanFirst.text' | transloco }}</p>
      <p *ngIf="state() === 'failed'" class="wrong" role="alert">
        {{ 'scanFirst.failed' | transloco }}
      </p>
    </div>
    <div mat-dialog-actions>
      <button
        mat-flat-button
        color="primary"
        cdkFocusInitial
        type="button"
        data-testid="scan-first-yes"
        [attr.aria-disabled]="state() === 'busy' || null"
        (click)="scan()">
        {{
          (state() === 'busy' ? 'scanFirst.busy' : 'scanFirst.scan') | transloco
        }}
      </button>
      <button mat-button mat-dialog-close type="button">
        {{ 'cancel' | transloco }}
      </button>
      <span class="cdk-visually-hidden" role="status">{{
        state() === 'busy' ? ('scanFirst.busy' | transloco) : ''
      }}</span>
    </div>
  `,
  styles: [
    `
      p {
        margin: 0;
      }
      .wrong {
        margin-top: var(--df-gap-control);
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfScanFirstDialogComponent {
  private dialog =
    inject<MatDialogRef<DfScanFirstDialogComponent, boolean>>(MatDialogRef);
  private names = inject<readonly string[]>(MAT_DIALOG_DATA);
  private paid = inject(DfPaidReadsService);
  private columns = inject(DfPersonalColumnsService);
  private rules = inject(DfRulesService);
  private destroyRef = inject(DestroyRef);

  readonly apis = new Intl.ListFormat('en', { type: 'conjunction' }).format(
    this.names.map(name => this.rules.book()?.api(name)?.label ?? name)
  );
  readonly state = signal<'busy' | 'failed' | null>(null);

  scan(): void {
    if (this.state() === 'busy') return;
    this.paid
      .ask(this.names)
      .pipe(
        switchMap(may => {
          if (!may) return EMPTY;
          this.state.set('busy');
          return concat(...this.names.map(name => this.columns.scan(name)));
        }),
        last(undefined, null),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => this.state() === 'busy' && this.dialog.close(true),
        error: () => this.state.set('failed'),
      });
  }
}
