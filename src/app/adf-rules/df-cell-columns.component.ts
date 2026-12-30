import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subject, catchError, debounceTime, of, switchMap, tap } from 'rxjs';
import {
  CallerColumn,
  TableColumn,
  givesPersonal,
  listOf,
  placesIn,
  withOpen,
} from '../shared/access/caller-columns';
import {
  Chosen,
  DfCallerColumnsComponent,
} from '../shared/access/df-caller-columns.component';
import type { Way } from '../shared/access/what-arrives';
import { DfUndoToastService } from '../shared/components/df-undo-toast/df-undo-toast.component';
import {
  CallerColumnsService,
  Choice,
  Looked,
  Place,
} from '../shared/rules/caller-columns.service';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { reasonDoor } from '../shared/shell/doors';
import { AppError, normalizeError } from '../shared/utilities/app-error';

const PAUSE_MS = 300;

/** The columns of an opened cell, with a choice for its caller alone. Whoever
 *  else it changes is named before anything is saved. */
@Component({
  selector: 'df-cell-columns',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    TranslocoPipe,
    DfCallerColumnsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>
      {{ 'rules.columns.title' | transloco: { who, table: place.table } }}
    </h2>
    <p *ngIf="!looked() && !error()" class="quiet" role="status">
      {{ 'rules.columns.reading' | transloco }}
    </p>
    <ng-container *ngIf="looked() as now">
      <df-caller-columns
        [who]="who"
        [table]="place.table"
        [api]="place.service"
        [columns]="list()"
        [later]="now.later"
        [laterWaits]="checking() || !!error()"
        [blocked]="now.blocked"
        [reason]="reason()"
        [canAsk]="true"
        (chosen)="choose($event)"
        (reasonChange)="say($event)"
        (ask)="ask()"></df-caller-columns>
      <p *ngIf="now.more" class="quiet">
        {{ 'rules.columns.more' | transloco: { n: now.more } }}
      </p>
      <div *ngIf="choices().length" data-testid="columns-others">
        <p *ngIf="now.others && !now.others.length && !checking()">
          {{ 'rules.columns.nobodyElse' | transloco }}
        </p>
        <ng-container *ngIf="now.others?.length">
          <p>{{ 'rules.columns.others' | transloco }}</p>
          <p *ngFor="let one of others()">
            {{ 'rules.columns.other' | transloco: one }}
          </p>
        </ng-container>
        <p *ngIf="now.needsMore" class="wrong">
          {{ 'rules.columns.needs' | transloco }}
        </p>
      </div>
    </ng-container>
    <p *ngIf="error() as wrong" class="wrong" role="alert">
      {{ wrong.message | transloco }}
      <button type="button" class="act" (click)="again()">
        {{ 'rules.columns.again' | transloco }}
      </button>
    </p>
    <p *ngIf="moved()" role="status">
      {{ 'rules.columns.changed' | transloco }}
    </p>
    <div class="df-actions">
      <button
        *ngIf="choices().length"
        mat-flat-button
        color="primary"
        type="button"
        data-testid="columns-save"
        [attr.aria-disabled]="!ready() || null"
        (click)="save()">
        {{
          (busy() ? 'rules.columns.saving' : 'rules.columns.save')
            | transloco: { who }
        }}
      </button>
      <button
        type="button"
        class="act"
        data-testid="columns-cancel"
        (click)="leave()">
        {{
          (choices().length ? 'rules.columns.cancel' : 'rules.cell.close')
            | transloco
        }}
      </button>
      <span *ngIf="noReason()" class="quiet" data-testid="columns-no-reason">{{
        'rules.columns.wants' | transloco
      }}</span>
    </div>
  `,
  styles: [
    `
      :host {
        display: grid;
        gap: var(--df-gap-item);
        margin-top: var(--df-gap-item);
      }
      h2,
      p {
        margin: 0;
      }
      p {
        max-width: var(--df-measure);
      }
      .quiet {
        color: var(--df-text-2);
      }
      .wrong {
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfCellColumnsComponent implements OnInit, OnDestroy {
  private service = inject(CallerColumnsService);
  private undo = inject(DfUndoToastService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  /** Whom it is for, by name. */
  @Input({ required: true }) who!: string;
  @Input({ required: true }) place!: Place;
  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  private known = signal<readonly TableColumn[]>([]);
  /** Of the other tables, by their place. */
  private also = signal<ReadonlyMap<string, readonly TableColumn[]>>(new Map());
  /** As it is today: the list is made from this. */
  private today = signal<Looked | null>(null);
  /** The same with what is chosen. */
  readonly looked = signal<Looked | null>(null);
  /** By `api.table.column`. */
  private ways = signal<ReadonlyMap<string, Way>>(new Map());
  readonly reason = signal('');
  readonly checking = signal(false);
  readonly busy = signal(false);
  readonly moved = signal(false);
  readonly error = signal<AppError | null>(null);
  private wanted = new Subject<void>();

  readonly list = computed<CallerColumn[]>(() => {
    const said = this.today()?.columns ?? [];
    const { service, table, also = [] } = this.place;
    return withOpen(
      [{ service, table }, ...also].map((at, i) => ({
        api: at.service,
        table: at.table,
        columns: listOf(
          i
            ? (this.also().get(`${at.service}.${at.table}`) ?? [])
            : this.known(),
          said.filter(
            one => one.service === at.service && one.table === at.table
          ),
          ({ name }) =>
            this.ways().get(`${at.service}.${at.table}.${name}`) ?? null
        ),
      }))
    );
  });

  readonly choices = computed<Choice[]>(() => {
    const why = this.reason().trim();
    const { service, table } = this.place;
    return this.list().flatMap(line =>
      placesIn([line], [line.name], { api: service, table })
        .filter(({ api, table: name, column }) =>
          this.ways().has(`${api}.${name}.${column}`)
        )
        .map(({ api, table: name, column }) => ({
          ...((api !== service || name !== table) && {
            service: api,
            table: name,
          }),
          column,
          gets: line.gets,
          ...(why && givesPersonal(line) && { why }),
        }))
    );
  });

  readonly noReason = computed(
    () => !this.reason().trim() && this.list().some(givesPersonal)
  );

  readonly ready = computed(
    () =>
      !this.busy() &&
      !this.checking() &&
      !this.error() &&
      !this.noReason() &&
      !this.looked()?.needsMore
  );

  readonly others = computed(() =>
    (this.looked()?.others ?? []).map(({ name, columns, tables }) => ({
      who: name,
      what: [
        ...tables.map(({ table }) => table),
        ...columns.map(({ table, column }) =>
          table === this.place.table ? column : `${table}.${column}`
        ),
      ].join(', '),
    }))
  );

  constructor() {
    this.wanted
      .pipe(
        tap(() => {
          this.checking.set(true);
          this.error.set(null);
        }),
        debounceTime(PAUSE_MS),
        switchMap(() =>
          this.service
            .look(this.place, this.choices())
            .pipe(catchError(error => this.failed(error)))
        ),
        takeUntilDestroyed()
      )
      .subscribe(looked => {
        this.checking.set(false);
        if (looked) this.looked.set(looked);
      });
  }

  ngOnInit(): void {
    const left = this.service.leftAt(this.place);
    if (left) {
      this.ways.set(left.ways);
      this.reason.set(left.reason);
    }
    this.read();
  }

  /** Closed by something else than its own button: it is there again when
   *  somebody comes back. */
  ngOnDestroy(): void {
    if (this.done) return;
    this.service.keep(this.place, {
      ways: this.ways(),
      reason: this.reason(),
    });
  }

  leave(): void {
    this.drop();
    this.closed.emit();
  }

  private done = false;
  private drop(): void {
    this.done = true;
    this.service.keep(this.place, null);
  }

  private read(): void {
    this.error.set(null);
    this.service
      .read(this.place)
      .pipe(
        catchError(error => this.failed(error)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(answer => {
        if (!answer) return;
        this.known.set(answer.known);
        this.also.set(answer.also);
        this.today.set(answer.looked);
        this.looked.set(answer.looked);
        if (this.choices().length) this.wanted.next();
      });
  }

  private failed(error: unknown) {
    this.error.set(normalizeError(error));
    return of(null);
  }

  again(): void {
    this.read();
  }

  choose({ names, way }: Chosen): void {
    this.moved.set(false);
    this.ways.update(all => {
      const next = new Map(all);
      const { service: api, table } = this.place;
      for (const at of placesIn(this.list(), names, { api, table })) {
        next.set(`${at.api}.${at.table}.${at.column}`, way);
      }
      return next;
    });
    this.wanted.next();
  }

  say(why: string): void {
    this.reason.set(why);
    this.wanted.next();
  }

  ask(): void {
    const { path, query } = reasonDoor({
      api: this.place.service,
      table: this.place.table,
    });
    void this.router.navigate([path], { queryParams: query });
  }

  save(): void {
    const looked = this.looked();
    if (!looked || !this.ready()) return;
    this.busy.set(true);
    this.service
      .save(this.place, this.choices(), looked.seen)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: change => {
          this.undo.open(
            this.transloco.translate('rules.columns.saved', { who: this.who }),
            this.transloco.translate('giveAccess.columns.undo'),
            () =>
              this.service.takeBack(change).subscribe({
                error: error => this.snackbar.openError(normalizeError(error)),
              })
          );
          this.drop();
          this.saved.emit();
        },
        error: error => {
          this.busy.set(false);
          const problem = normalizeError(error);
          if (problem.status === 409) {
            this.moved.set(true);
            this.read();
          } else this.error.set(problem);
        },
      });
  }
}
