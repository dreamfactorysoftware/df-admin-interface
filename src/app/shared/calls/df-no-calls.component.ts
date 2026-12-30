import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Observable,
  Subscription,
  catchError,
  forkJoin,
  last,
  map,
  of,
  switchMap,
} from 'rxjs';
import { DfCallersService } from '../access/df-callers.service';
import { isLookUp } from './call-words';
import type { Call, CallFilter, Page } from './calls.types';
import { DfCallCountsService, daysAgo } from './df-call-counts.service';
import { DfCallsService } from './df-calls.service';
import { Nearest, earlier, others, periodWith, tested } from './nearest-calls';

/** Enough to say how many there are; more are "200+". */
const MOST = 200;

/**
 * In place of an empty list: from when on nothing was found, and what does
 * exist nearest to the question, each a link to those calls.
 */
@Component({
  selector: 'df-no-calls',
  standalone: true,
  imports: [NgFor, NgIf, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p>
      {{ sentence()
      }}<ng-container *ngIf="tests() as t"
        >&ngsp;<button
          *ngIf="inPlace; else away"
          type="button"
          class="df-link"
          data-testid="nearest-tests"
          [attr.aria-expanded]="open"
          (click)="toggled.emit(!open)">
          {{ t.text }}, {{ open ? 'hide' : 'show' }}</button
        ><ng-template #away
          ><a
            class="df-link"
            routerLink="/activity"
            [queryParams]="t.params"
            data-testid="nearest-tests"
            >{{ t.text }}, show</a
          ></ng-template
        ></ng-container
      >
    </p>
    <p *ngFor="let near of nearest(); trackBy: trackId">
      <a
        class="df-link"
        routerLink="/activity"
        [queryParams]="near.params"
        [attr.data-testid]="'nearest-' + near.id"
        >{{ near.text }}</a
      >
    </p>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-control);
      }
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfNoCallsComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) none = '';
  /** What was asked for; null looks for nothing else. */
  @Input() filter: CallFilter | null = null;
  /** The tests open below it instead of in Activity. */
  @Input() inPlace = false;
  @Input() open = false;
  @Output() toggled = new EventEmitter<boolean>();

  private calls = inject(DfCallsService);
  private counts = inject(DfCallCountsService);
  private callers = inject(DfCallersService);
  private reading = new Subscription();
  private asked: CallFilter | null = null;

  readonly nearest = signal<Nearest[]>([]);
  readonly tests = signal<Nearest | null>(null);

  sentence(): string {
    return this.tests() ? this.none.replace(/\.?$/, '.') : this.none;
  }

  ngOnChanges(): void {
    const { filter } = this;
    if (filter === this.asked) return;
    this.asked = filter;
    this.reading.unsubscribe();
    this.nearest.set([]);
    this.tests.set(null);
    // A number names one request, whenever it was.
    if (!filter || filter.traceId) return;
    const none = of(null);
    this.reading = forkJoin([
      filter.since || filter.until ? this.earlier(filter) : none,
      filter.outcome?.length && !filter.personal ? this.others(filter) : none,
      filter.console === false
        ? this.page({ ...filter, console: true, lookup: false }).pipe(
            map(page => page && tested(filter, page))
          )
        : none,
    ]).subscribe(([before, other, tests]) => {
      this.tests.set(tests);
      this.nearest.set(
        [before, other].filter((near): near is Nearest => !!near)
      );
    });
  }

  ngOnDestroy(): void {
    this.reading.unsubscribe();
  }

  /** The last one before the time that was asked for. */
  private earlier(filter: CallFilter): Observable<Nearest | null> {
    const any = { ...filter, since: undefined, until: undefined };
    return forkJoin([
      this.calls.calls({ ...any, limit: 1 }),
      this.made(filter),
    ]).pipe(
      switchMap(([page, made]) => {
        const [newest] = page?.rows ?? [];
        const call = made && newest?.at < made ? undefined : newest;
        const days = call && periodWith(call.at);
        if (!call || !days) return of(null);
        if (filter.personal || filter.lookup) {
          return of(earlier(filter, call, null));
        }
        return this.counts
          .read(
            { ...any, since: daysAgo(days) },
            { tests: filter.console !== false }
          )
          .pipe(
            last(),
            catchError(() => of(null)),
            map(counted => earlier(filter, call, counted))
          );
      }),
      catchError(() => of(null))
    );
  }

  /** Calls from before a key or an API was made belong to another one with its
   *  number or name. */
  private made({ appId, service }: CallFilter): Observable<Date | null> {
    const key = appId
      ? this.callers.all().pipe(
          map(
            callers => callers.find(({ keyId }) => keyId === appId)?.createdAt
          ),
          catchError(() => of(null))
        )
      : of(null);
    const api = service
      ? this.calls
          .apisMadeAfter(new Date(0))
          .pipe(map(madeAt => madeAt.get(service)))
      : of(null);
    return forkJoin([key, api]).pipe(
      map(dates =>
        dates.reduce<Date | null>(
          (last, at) => (at && (!last || at > last) ? at : last),
          null
        )
      )
    );
  }

  private others(filter: CallFilter): Observable<Nearest | null> {
    return this.counts
      .read({ ...filter }, { tests: filter.console !== false })
      .pipe(
        last(),
        map(counted => counted && others(filter, counted)),
        catchError(() => of(null))
      );
  }

  /** The newest calls; an older server does not know every filter. */
  private page(filter: CallFilter): Observable<Page<Call> | null> {
    return this.calls.calls({ ...filter, limit: MOST }).pipe(
      map(
        page =>
          page && {
            ...page,
            rows: page.rows.filter(call => isLookUp(call) === !!filter.lookup),
          }
      ),
      catchError(() => of(null))
    );
  }

  trackId = (_: number, near: Nearest): string => near.id;
}
