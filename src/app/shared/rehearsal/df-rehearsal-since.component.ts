import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
import {
  EMPTY,
  Subject,
  catchError,
  exhaustMap,
  filter,
  of,
  switchMap,
  take,
  takeWhile,
  timer,
} from 'rxjs';
import { DfRehearsalService } from './df-rehearsal.service';
import { Outcome, outcomeOf } from './rehearsal-since';
import type { CallsSince, Watched } from './rehearsal.types';

const EVERY_MS = 10_000;
/** After an hour the page has other news. */
const MOST = 360;
const UNKNOWN = [400, 401, 403, 404, 405, 501];
const isThere = (found: CallsSince[] | null): found is CallsSince[] => !!found;

/** Whether a change came true: how the calls of the programs ended since. */
@Component({
  selector: 'df-rehearsal-since',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, TranslocoPipe],
  providers: [provideTranslocoScope('rehearsal')],
  template: `
    <ng-container *ngIf="words()">
      <span
        *ngFor="let one of outcomes(); trackBy: trackId"
        class="one"
        role="status"
        data-testid="since"
        [attr.data-st]="one.light">
        {{ 'rehearsal.' + one.said.key | transloco: one.said.params
        }}<i
          class="df-square"
          aria-hidden="true"
          [attr.data-st]="one.light"></i>
      </span>
    </ng-container>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-word);
      }
      .one {
        color: var(--df-text-2);
      }
    `,
  ],
})
export class DfRehearsalSinceComponent implements OnChanges {
  /** From the answer to a change; null shows nothing. */
  @Input({ required: true }) watched: Watched | null = null;

  private service = inject(DfRehearsalService);
  readonly words = toSignal(
    inject(TranslocoService).selectTranslate('same', {}, 'rehearsal')
  );
  readonly outcomes = signal<Outcome[]>([]);
  private watch$ = new Subject<Watched | null>();
  private last = '';

  constructor() {
    this.watch$
      .pipe(
        switchMap(watched =>
          !watched?.callers.length
            ? EMPTY
            : timer(0, EVERY_MS).pipe(
                take(MOST),
                filter(() => document.visibilityState !== 'hidden'),
                exhaustMap(() =>
                  this.service
                    .since(
                      watched.at,
                      watched.callers.map(({ id }) => id)
                    )
                    .pipe(
                      catchError(error =>
                        // An older server never answers; any other may do next time.
                        UNKNOWN.includes(error?.status) ? of(null) : EMPTY
                      )
                    )
                ),
                takeWhile(isThere)
              )
        ),
        takeUntilDestroyed()
      )
      .subscribe(callers =>
        this.outcomes.set(
          callers.flatMap(caller => {
            const outcome = outcomeOf(caller);
            return outcome ? [outcome] : [];
          })
        )
      );
  }

  ngOnChanges(): void {
    const id = JSON.stringify(this.watched);
    if (id === this.last) return;
    this.last = id;
    this.outcomes.set([]);
    this.watch$.next(this.watched);
  }

  trackId = (_: number, { id }: Outcome): string => id;
}
