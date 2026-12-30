import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { filter, switchMap } from 'rxjs';
import { normalizeError } from '../utilities/app-error';
import { DfRealValuesService } from './df-real-values.service';
import { DfValuesDialog } from './df-values-dialog';
import type { RealValues } from './real-values';

/**
 * Beside everything that says a new key gets all of it: that one sentence, and
 * the button that changes it, with its effect shown first. Nothing where new
 * keys get covered values, or where this person cannot change it.
 */
@Component({
  selector: 'df-new-keys-real',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, TranslocoPipe],
  template: `
    <ng-container *ngIf="done(); else offer">
      <span role="status">{{ 'newKeysReal.done' | transloco }}</span>
    </ng-container>
    <ng-template #offer>
      <ng-container
        *ngIf="values?.present && values?.canSet && values?.newKeys === 'real'">
        <ng-container *ngIf="!bare"
          >{{ 'newKeysReal.text' | transloco }}&ngsp;</ng-container
        ><button
          type="button"
          class="act"
          data-testid="new-keys-cover"
          (click)="cover()">
          {{ 'newKeysReal.cover' | transloco }}
        </button>
        <span *ngIf="wrong() as text" role="alert"> {{ text }}</span>
      </ng-container>
    </ng-template>
  `,
})
export class DfNewKeysRealComponent {
  @Input({ required: true }) values: RealValues | null = null;
  /** The sentence stands beside it already. */
  @Input() bare = false;
  @Output() changed = new EventEmitter<void>();

  private service = inject(DfRealValuesService);
  private dialog = inject(DfValuesDialog);
  private destroyRef = inject(DestroyRef);
  readonly done = signal(false);
  readonly wrong = signal('');

  cover(): void {
    this.wrong.set('');
    this.dialog
      .open({ defaults: 'newKeys', to: 'masked' })
      .pipe(
        filter(Boolean),
        switchMap(({ changes = [], ...more }) =>
          this.service.set(changes, more)
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => {
          this.done.set(true);
          this.changed.emit();
        },
        error: error => this.wrong.set(normalizeError(error).message),
      });
  }
}
