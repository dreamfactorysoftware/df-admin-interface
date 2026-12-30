import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Output,
  computed,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgIf } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfSampleDataService } from 'src/app/shared/sample/df-sample-data.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';

/** For an instance without any API: a made-up database to try things with. */
@Component({
  selector: 'df-sample-offer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, MatButtonModule, TranslocoPipe],
  template: `
    <section *ngIf="offered()" data-testid="sample-offer">
      <div>
        {{ 'services.sample.title' | transloco }}
        <p role="status">{{ state() | transloco }}</p>
      </div>
      <button
        mat-stroked-button
        type="button"
        data-testid="use-sample-data"
        [attr.aria-disabled]="!!sample.step() || null"
        (click)="use()">
        {{ 'services.sample.use' | transloco }}
      </button>
    </section>
  `,
  styles: [
    `
      section {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-control) var(--df-gap-block);
        margin-bottom: var(--df-gap-block);
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfSampleOfferComponent {
  private setup = inject(DfSetupService);
  private snackbar = inject(DfSnackbarService);
  private destroyRef = inject(DestroyRef);
  readonly sample = inject(DfSampleDataService);

  /** The id of the new API. */
  @Output() created = new EventEmitter<number>();

  readonly offered = computed(
    () => !!this.sample.step() || this.setup.state()?.rows.length === 0
  );
  readonly state = computed(() => {
    const step = this.sample.step();
    return `services.sample.${step ? `step.${step}` : 'about'}`;
  });

  use(): void {
    if (this.sample.step()) return;
    this.sample
      .create()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ id }) => this.created.emit(id),
        error: error => this.snackbar.openError(normalizeError(error)),
      });
  }
}
