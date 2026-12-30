import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  booleanAttribute,
  OnChanges,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, finalize, of, switchMap } from 'rxjs';
import { normalizeError } from '../utilities/app-error';
import { DfRealValuesService } from './df-real-values.service';
import { DfValuesChoiceComponent } from './df-values-choice.component';
import { DfValuesDialog } from './df-values-dialog';
import {
  Previous,
  RealValues,
  Values,
  ValuesCaller,
  ValuesChanged,
  ValuesRequest,
  Who,
  callerOf,
  columnId,
  inRow,
  movesWith,
} from './real-values';
import { firstNames } from './sharing';
import { wayOf } from './what-arrives';
import {
  isAdminCaller,
  otherwise,
  sideOf,
  stateOf,
  toCheckIn,
} from './values-state';
import { DfRehearsalSinceComponent } from '../rehearsal/df-rehearsal-since.component';
import type { Watched } from '../rehearsal/rehearsal.types';

/**
 * What one caller gets, and the switch for it: the same thing on every page
 * that shows a caller. Before anything is saved, it shows what that changes.
 */
@Component({
  selector: 'df-caller-values',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    TranslocoPipe,
    DfRehearsalSinceComponent,
    DfValuesChoiceComponent,
  ],
  template: `
    <!-- Beside a sentence that says "real values": only what takes them back. -->
    <p *ngIf="cover && coverable() as caller" data-testid="values-stored">
      {{
        'giveAccess.values.asStored' + (together().length ? 'More' : '')
          | transloco: { name: caller.name, n: together().length }
      }}
      <button
        type="button"
        class="act"
        data-testid="values-cover"
        (click)="change(caller, 'masked')">
        {{ 'giveAccess.values.cover' | transloco }}
      </button>
    </p>
    <ng-container *ngIf="!cover && caller() as caller">
      <df-values-choice
        *ngIf="!caller.fixed && !nothing(); else words"
        [value]="side()"
        [locked]="side() === 'masked' && !values()?.canGrant"
        [label]="'giveAccess.values.of' | transloco: { name: caller.name }"
        (valueChange)="change(caller, $event)"></df-values-choice>
      <ng-template #words>
        <span *ngIf="side() as side" data-testid="values-said">{{
          (nothing()
            ? unsearched
              ? 'valuesState.unsearched'
              : heldBack()
                ? 'valuesState.heldBack'
                : 'valuesState.none'
            : 'giveAccess.values.' + side
          ) | transloco: { names: unsearched }
        }}</span>
      </ng-template>
      <p
        *ngIf="side() === 'real' && caller.exceptRestricted"
        data-testid="values-except">
        {{ 'giveAccess.values.except' | transloco }}
      </p>
      <p *ngIf="exceptions() as said" data-testid="values-exceptions">
        {{ said.key | transloco: said }}
      </p>
      <p *ngIf="emptyOnes() as columns" data-testid="values-nothing">
        {{ 'giveAccess.values.nothing' | transloco: { columns } }}
      </p>
      <button
        *ngIf="offersColumns()"
        type="button"
        class="act"
        data-testid="values-columns"
        [attr.aria-label]="
          'giveAccess.columns.title' | transloco: { name: caller.name }
        "
        (click)="change(caller)">
        {{
          (check() ? 'valuesState.onlyCheck' : 'giveAccess.columns.open')
            | transloco: { n: check() }
        }}
      </button>
      <span *ngIf="check() && !offersColumns()">{{
        'valuesState.onlyCheck' | transloco: { n: check() }
      }}</span>
      <p *ngIf="granted() as names" data-testid="values-people">
        {{ 'giveAccess.values.people' | transloco: { names } }}
      </p>
      <p *ngIf="shared && others() as names" data-testid="values-shared">
        {{
          'giveAccess.' + (caller.role ? 'columns.others' : 'values.shares')
            | transloco: { names }
        }}
      </p>
    </ng-container>
    <p *ngIf="!cover && values() === null" data-testid="values-unknown">
      {{ 'giveAccess.columns.failed' | transloco }}
    </p>
    <p *ngIf="undone()" role="status">
      {{ 'giveAccess.values.undone' | transloco }}
    </p>
    <p *ngIf="done()" role="status">
      {{
        (also() ? 'giveAccess.values.changedAlso' : 'giveAccess.values.changed')
          | transloco: { names: also() }
      }}
      <button
        type="button"
        class="act"
        data-testid="values-undo"
        [attr.aria-disabled]="saving() || null"
        (click)="undo()">
        {{ 'giveAccess.columns.undo' | transloco }}
      </button>
    </p>
    <df-rehearsal-since
      *ngIf="done()"
      [watched]="watched()"></df-rehearsal-since>
    <p *ngIf="wrong() as text" role="alert" class="wrong">
      {{ text | transloco }}<i class="df-square no" aria-hidden="true"></i>
    </p>
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--df-gap-word) var(--df-gap-item);
      }
      p {
        margin: 0;
        color: var(--df-text-2);
      }
      p.wrong {
        color: var(--df-text);
      }
    `,
  ],
})
export class DfCallerValuesComponent implements OnChanges {
  @Input({ required: true }) who!: Who;
  /** Names who else changes with it; off where the page says so itself. */
  @Input() shared = true;
  /** Without the switch while the caller reads no personal data. */
  @Input({ transform: booleanAttribute }) onlyPersonal = false;
  /** Databases it reaches in which nobody has looked for personal data. */
  @Input() unsearched = '';
  /** Off inside a list of these columns. */
  @Input() columns = true;
  /** No switch: a line while it gets real values, with the way to cover them. */
  @Input({ transform: booleanAttribute }) cover = false;
  /** After the server has saved it. */
  @Output() changed = new EventEmitter<ValuesChanged>();

  private service = inject(DfRealValuesService);
  private dialog = inject(DfValuesDialog);
  private destroyRef = inject(DestroyRef);

  readonly values = toSignal(this.service.live$);
  private readonly asked = signal<Who | null>(null);
  readonly caller = computed(() => {
    const values = this.values();
    const who = this.asked();
    return values?.present && who ? callerOf(values, who) : null;
  });
  /** Whoever gets the same, and only as long as they do. */
  readonly together = computed(() => {
    const values = this.values();
    const caller = this.caller();
    return values && caller ? [...new Set(movesWith(values, caller))] : [];
  });
  readonly others = computed(() => {
    const values = this.values();
    const names = this.together();
    if (!values) return '';
    // The question before a change has them all.
    return inRow(
      values.byColumn && names.length > 2
        ? [names[0], `+${names.length - 1}`]
        : names
    );
  });
  /** What it gets of the columns it reads, not only what is set for it. Null:
   *  nobody has decided about any of them. */
  readonly side = computed(() => {
    const caller = this.caller();
    return caller && sideOf(caller);
  });
  /** The caller while it gets something as it is stored that can be covered. */
  readonly coverable = computed(() => {
    const caller = this.caller();
    return caller && !caller.fixed && stateOf(caller).real.length
      ? caller
      : null;
  });
  readonly exceptions = computed(() => {
    const caller = this.caller();
    const { columns, only } = caller
      ? otherwise(caller)
      : { columns: [], only: false };
    return columns.length
      ? {
          key: `giveAccess.values.${only ? 'only' : 'but'}`,
          columns: firstNames(columns),
        }
      : null;
  });
  /** The columns it reads of which nothing arrives. */
  readonly emptyOnes = computed(() =>
    firstNames([
      ...new Set(
        (this.caller()?.reads ?? []).flatMap(({ columns }) =>
          columns.filter(one => wayOf(one) === 'nothing').map(c => c.name)
        )
      ),
    ])
  );
  /** So many undecided columns come as stored. Of administrators, who read
   *  everything, those that are to check at all. */
  readonly check = computed(() => {
    const caller = this.caller();
    const values = this.values();
    if (!caller || !values) return 0;
    const { check } = stateOf(caller);
    if (!isAdminCaller(caller)) return check.length;
    const now = new Set(toCheckIn(values).now.map(columnId));
    return check.filter(one => now.has(columnId(one))).length;
  });
  /** One that is fixed by its server is only said. */
  readonly offersColumns = computed(
    () =>
      this.columns &&
      !!this.values()?.byColumn &&
      !this.caller()?.fixed &&
      !!this.caller()?.reads.length
  );
  nothing(): boolean {
    const caller = this.caller();
    return (
      this.onlyPersonal && !!caller?.active && stateOf(caller).state === 'none'
    );
  }
  /** Nobody has decided about some of what it reads, so that stays back. */
  readonly heldBack = computed(
    () =>
      !!this.caller()?.exceptions?.some(
        ({ values }) => (values as string) === 'held'
      )
  );
  readonly granted = computed(
    () =>
      this.caller()
        ?.peopleReal?.map(({ name }) => name)
        .join(', ') ?? ''
  );
  readonly wrong = signal('');
  readonly done = signal<Previous | null>(null);
  /** The change was taken back; to make it again is the switch. */
  readonly undone = signal(false);
  readonly watched = signal<Watched | null>(null);
  readonly also = signal('');
  /** Nothing is asked for twice, and the button says that it was pressed. */
  readonly saving = signal(false);

  ngOnChanges(): void {
    if (JSON.stringify(this.asked()) === JSON.stringify(this.who)) return;
    this.asked.set(this.who);
    this.done.set(null);
    this.undone.set(false);
    this.wrong.set('');
  }

  /** Without `to` only single columns are asked for. */
  change(asked: ValuesCaller, to?: Values): void {
    const values = this.values();
    if (!values || !this.caller() || this.saving()) return;
    this.saving.set(true);
    this.agreed(values, asked, to)
      .pipe(
        switchMap(request => {
          if (!request) return of(null);
          const { changes = [], ...more } = request;
          return this.service.set(changes, more);
        }),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: done => done && this.note(done),
        error: error => this.failed(error),
      });
  }

  undo(): void {
    const previous = this.done();
    if (!previous || this.saving()) return;
    this.saving.set(true);
    this.service
      .takeBack(previous)
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: done => {
          this.note({ ...done, previous: null });
          this.undone.set(true);
        },
        error: error => this.failed(error),
      });
  }

  private agreed(
    { byColumn }: RealValues,
    { kind, id, name, reads }: ValuesCaller,
    to?: Values
  ): Observable<ValuesRequest | undefined> {
    // Nothing to show, nothing to ask.
    if (to && !reads.length && (to === 'masked' || !byColumn)) {
      return of({ changes: [{ kind, id, values: to }] });
    }
    return this.dialog.open({ caller: { kind, id, name }, to });
  }

  private note(done: ValuesChanged): void {
    this.wrong.set('');
    this.undone.set(false);
    this.done.set(done.previous);
    this.watched.set(done.watched ?? null);
    this.also.set(inRow(done.alsoChanged.map(({ name }) => name)));
    this.changed.emit(done);
  }

  private failed(error: unknown): void {
    this.wrong.set(normalizeError(error).message);
  }
}
