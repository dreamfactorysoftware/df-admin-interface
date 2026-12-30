import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { finalize, of, switchMap, take } from 'rxjs';
import type { RoleSource } from '../adf-apps/key-control/df-role-copy.service';
import { DfNamedComponent } from '../shared/components/df-named/df-named.component';
import { DfUndoToastService } from '../shared/components/df-undo-toast/df-undo-toast.component';
import { DfRealValuesService } from '../shared/access/df-real-values.service';
import { DfValuesDialog } from '../shared/access/df-values-dialog';
import type { Cell } from '../shared/rules/df-cell-open.component';
import type { RuleBook } from '../shared/rules/rule-book';
import type { Caller, Rule } from '../shared/rules/rules.types';
import {
  CallerColumnsService,
  Place,
} from '../shared/rules/caller-columns.service';
import { namesOf } from '../shared/rules/rule-text';
import { sayOf } from '../shared/rules/say';
import { withoutReason } from '../shared/rules/sentence';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import {
  Door,
  callerDoor,
  callsDoor,
  draftDoor,
  reasonDoor,
  showDoor,
} from '../shared/shell/doors';
import { DfMayOpenService } from '../shared/shell/may-open.service';
import { normalizeError } from '../shared/utilities/app-error';
import { DfCellColumnsComponent } from './df-cell-columns.component';
import { OwnRoleService } from './own-role.service';
import { callerFor } from './values-of';

const REVIEW = '/api-security/data-masking';
/** More than these are changed on the page of the role. */
const FEW_CALLERS = 6;
/** In the line; from there on they stand in its menu. */
const FEW_ACTS = 3;
/** So many callers of one role are named one by one. */
const FEW_NAMED = 3;

/** One press about the sentence: it leads somewhere, or does something. */
interface Act {
  id: string;
  look: 'main' | 'frame' | 'word' | 'press';
  key: string;
  params?: Record<string, unknown>;
  door?: Door;
  do?: () => void;
}

/** What one can do about an opened sentence: the reason, the values, the role.
 *  Nothing is taken from a running caller before it was named. */
@Component({
  selector: 'df-cell-actions',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    RouterLink,
    TranslocoPipe,
    DfCellColumnsComponent,
    DfNamedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="acts">
      <ng-container *ngFor="let act of acts.slice(0, shown); trackBy: byId">
        <a
          *ngIf="act.look === 'main' && !listing()"
          mat-flat-button
          color="primary"
          [attr.data-testid]="'cell-' + act.id"
          [routerLink]="act.door!.path"
          [queryParams]="act.door!.query"
          >{{ act.key | transloco: act.params }}</a
        >
        <a
          *ngIf="act.look === 'frame' || (act.look === 'main' && listing())"
          mat-stroked-button
          [attr.data-testid]="'cell-' + act.id"
          [routerLink]="act.door!.path"
          [queryParams]="act.door!.query"
          >{{ act.key | transloco: act.params }}</a
        >
        <a
          *ngIf="act.look === 'word'"
          class="act"
          [attr.data-testid]="'cell-' + act.id"
          [routerLink]="act.door!.path"
          [queryParams]="act.door!.query"
          >{{ act.key | transloco: act.params }}</a
        >
        <button
          *ngIf="act.do as press"
          mat-stroked-button
          type="button"
          [attr.data-testid]="'cell-' + act.id"
          [attr.aria-expanded]="
            act.id === 'own-role'
              ? choosing()
              : act.id === 'columns'
                ? listing()
                : null
          "
          [attr.aria-disabled]="busy() || null"
          (click)="press()">
          {{ act.key | transloco: act.params }}
        </button>
      </ng-container>
      <ng-container *ngIf="acts.length > shown">
        <button
          mat-icon-button
          type="button"
          data-testid="cell-more"
          [matMenuTriggerFor]="more"
          [attr.aria-label]="'rules.act.more' | transloco">
          <mat-icon svgIcon="more_vert"></mat-icon>
        </button>
        <mat-menu #more="matMenu">
          <ng-container *ngFor="let act of acts.slice(shown); trackBy: byId">
            <a
              *ngIf="act.door as door; else press"
              mat-menu-item
              [attr.data-testid]="'cell-' + act.id"
              [routerLink]="door.path"
              [queryParams]="door.query"
              >{{ act.key | transloco: act.params }}</a
            >
            <ng-template #press>
              <button
                mat-menu-item
                type="button"
                [attr.data-testid]="'cell-' + act.id"
                (click)="act.do!()">
                {{ act.key | transloco: act.params }}
              </button>
            </ng-template>
          </ng-container>
        </mat-menu>
      </ng-container>
    </div>
    <div *ngIf="choosing()" class="own" role="group">
      <ng-container *ngIf="chosen() as one; else choose">
        <p role="status">
          {{ 'rules.act.ownThen' | transloco: { who: one.name, role: roleName }
          }}<ng-container *ngIf="source()?.realValues">
            {{ 'rules.act.ownCovered' | transloco: { who: one.name } }}
          </ng-container>
        </p>
        <button
          mat-stroked-button
          type="button"
          data-testid="cell-own-role-yes"
          [attr.aria-disabled]="busy() || !source() || null"
          (click)="giveOwn(one)">
          <df-named
            key="rules.act.ownDo"
            [names]="{ who: one.name }"></df-named>
        </button>
      </ng-container>
      <ng-template #choose>
        <span>{{ 'rules.act.ownWho' | transloco }}</span>
        <button
          *ngFor="let one of sharing"
          type="button"
          class="act"
          (click)="choose$(one)">
          <span class="df-name">{{ one.name }}</span>
        </button>
      </ng-template>
    </div>
    <df-cell-columns
      *ngIf="listing() && columnsOf as place"
      [who]="names"
      [place]="place"
      (closed)="listing.set(false)"
      (saved)="listing.set(false)"></df-cell-columns>
    <p *ngIf="wrong() as text" class="wrong" role="alert">
      {{ text | transloco }}
    </p>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      /* A name, a value and three choices in a line. */
      :host:has(df-cell-columns) {
        flex: 1;
        max-width: calc(1.5 * var(--df-measure));
      }
      .acts,
      .own {
        display: flex;
        flex-wrap: wrap;
        gap: var(--df-gap-control) var(--df-gap-item);
        align-items: center;
      }
      .own {
        margin-top: var(--df-gap-item);
      }
      p {
        max-width: var(--df-measure);
        margin: 0;
      }
      .wrong {
        margin-top: var(--df-gap-control);
        color: var(--df-danger);
      }
    `,
  ],
})
export class DfCellActionsComponent implements OnChanges {
  private may = inject(DfMayOpenService);
  private values = inject(DfRealValuesService);
  private dialog = inject(DfValuesDialog);
  private ownRole = inject(OwnRoleService);
  private undo = inject(DfUndoToastService);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);

  private columns = inject(CallerColumnsService);

  @Input({ required: true }) book!: RuleBook;
  @Input({ required: true }) cell!: Cell;
  /** Opens with the list of columns. */
  @Input() list = false;
  /** Something was saved; the sentence above may be another one. */
  @Output() changed = new EventEmitter<void>();

  readonly full = this.may.who() === 'admin';
  /** The likely ones first. */
  acts: Act[] = [];
  /** As words in the line; the others are in its menu. */
  shown = 0;
  private rule: Rule | null = null;
  /** Keys with one role between them, of which one could get its own. */
  sharing: Caller[] = [];
  roleName = '';

  readonly busy = signal(false);
  readonly wrong = signal('');
  readonly choosing = signal(false);
  /** The columns of the table, one by one. */
  readonly listing = signal(false);
  columnsOf: Place | null = null;
  names = '';
  readonly chosen = signal<Caller | null>(null);
  readonly source = signal<RoleSource | null>(null);
  private place = '';

  ngOnChanges(): void {
    const { book, cell } = this;
    const { who, api, table } = cell;
    const cellId = [who, api.name, table].join('\n');
    const moved = cellId !== this.place;
    if (moved) {
      this.place = cellId;
      this.wrong.set('');
      this.choosing.set(false);
      this.chosen.set(null);
    }
    const rule = book.rule(who, api, table);
    this.rule = rule;
    const seat = book.seat(rule?.who ?? who);
    this.roleName = seat?.role.name ?? '';
    const decider = book.about(api)?.deciders[0]?.name ?? '';
    const reason =
      rule && this.full && withoutReason(rule).length
        ? reasonDoor({ caller: rule.who, api: api.name, table })
        : null;
    const open = this.may.mayOpen(REVIEW)
      ? (rule?.values?.open.length ?? 0)
      : 0;
    const keys = (seat?.role.callers ?? []).filter(
      ({ kind }) => kind === 'key'
    );
    this.sharing =
      (seat?.role.callers.length ?? 0) > 1 && keys.length <= FEW_CALLERS
        ? keys
        : [];
    const role = seat && callerDoor(`role:${seat.role.id}`);
    const calls = callsDoor({
      ...(rule?.callers.length === 1 && rule.callers[0].id.startsWith('key:')
        ? { key: rule.callers[0].id.slice(4) }
        : seat && { role: `${seat.role.id}` }),
      api: api.name,
      ...(table && { table }),
    });
    // A table, or an API that is called as a whole: one press, one line of
    // the draft. Nothing is saved before somebody says so there.
    const one = !!seat && this.full && (table !== null || api.kind === 'whole');
    const reads = !!rule?.verbs.includes('read');
    const place = { caller: seat?.callers[0]?.id ?? who, api: api.name, table };
    const named = (seat?.callers ?? []).slice(0, FEW_NAMED);
    const [first] = named;
    const waits = !!rule?.values?.held.length || !!rule?.values?.open.length;
    // What is undecided for a caller is decided for all of its tables at once.
    const waiting = seat ? this.waitingFor(rule?.who ?? who) : [];
    const [at] =
      table === null
        ? waiting.filter(({ service }) => service === api.name)
        : [{ service: api.name, table }];
    // What AI sessions get apart from the keys of a role is not asked here.
    this.columnsOf =
      seat &&
      this.full &&
      at &&
      reads &&
      !seat.who.endsWith(':ai') &&
      seat.callers.length &&
      this.columns.there()
        ? {
            role: seat.role.id,
            ...at,
            also: waits
              ? waiting.filter(
                  other =>
                    other.service !== at.service || other.table !== at.table
                )
              : [],
            callers: seat.callers.map(({ id }) => id),
            ai: seat.callers.some(({ kind }) => kind === 'agent'),
          }
        : null;
    if (moved) {
      // Choices that were not saved are shown again.
      this.listing.set(
        this.list || !!(this.columnsOf && this.columns.leftAt(this.columnsOf))
      );
    }
    this.names = namesOf(
      seat?.callers ?? [],
      this.roleName,
      sayOf(this.transloco)
    );
    const pages = named.flatMap(caller => {
      const door = callerDoor(caller.id);
      return door && this.may.mayOpen(door.path) ? [{ caller, door }] : [];
    });
    const acts: Array<Act | false | null | undefined> = [
      one &&
        !reads && {
          id: 'allow',
          look: 'main',
          key: table === null ? 'rules.act.allowCall' : 'rules.act.allow',
          door: draftDoor(place),
        },
      reason && {
        id: 'reason',
        look: 'main',
        key: decider ? 'rules.act.askWhy' : 'rules.act.sayWhy',
        params: { who: decider },
        door: reason,
      },
      !!this.columnsOf && {
        id: 'columns',
        look: 'press',
        key: waits ? 'rules.columns.decide' : 'rules.columns.show',
        params: { who: this.names },
        do: () => this.listing.set(!this.listing()),
      },
      !!rule?.values?.held.length &&
        this.full && {
          id: 'ask',
          look: 'word',
          key: 'rules.columns.ask',
          door: reasonDoor({ api: api.name, table }),
        },
      !!open && {
        id: 'decide',
        look: 'frame',
        key: `rules.act.decide.${open === 1 ? 'one' : 'other'}`,
        params: { n: open },
        door: {
          path: REVIEW,
          // Exactly those that the number counts.
          query: {
            filter: 'check',
            service: api.name,
            ...(table && { table }),
            ...(rule?.callers.length && { caller: rule.callers[0].id }),
          },
        },
      },
      this.full &&
        !!rule?.values?.real.length && {
          id: 'cover',
          look: 'press',
          key: 'rules.act.cover',
          do: () => this.cover(),
        },
      one &&
        reads && {
          id: 'take-back',
          look: 'frame',
          key: table === null ? 'rules.act.takeCall' : 'rules.act.takeBack',
          door: draftDoor({ ...place, take: 'read' }),
        },
      table !== null &&
        this.full &&
        !!first?.works && {
          id: 'try',
          look: 'word',
          key: 'rules.act.tryAs',
          params: { who: first.name },
          door: showDoor({ caller: first.id, api: api.name, table }),
        },
      ...pages.map(({ caller, door }) => ({
        id: `page-${caller.id.replace(':', '-')}`,
        look: 'word' as const,
        key: 'rules.act.page',
        params: { who: caller.name },
        door,
      })),
      role &&
        this.may.mayOpen(role.path) && {
          id: 'by-hand',
          look: 'word',
          key: 'rules.act.byHand',
          door: role,
        },
      !!this.sharing.length &&
        this.full && {
          id: 'own-role',
          look: 'press',
          key: 'rules.act.ownRole',
          do: () => this.choosing.set(!this.choosing()),
        },
      !!rule?.calls7 &&
        this.may.mayOpen(calls.path) && {
          id: 'calls',
          look: 'word',
          key: 'rules.act.calls',
          door: calls,
        },
    ];
    this.acts = acts.filter((act): act is Act => !!act);
    // A menu with one entry would only hide a word.
    this.shown = this.acts.length > FEW_ACTS + 1 ? FEW_ACTS : this.acts.length;
  }

  /** Tables with columns nobody has decided about for somebody, of any API. */
  private waitingFor(who: string): Array<{ service: string; table: string }> {
    const found = new Map<string, { service: string; table: string }>();
    for (const api of this.book.apis) {
      const values = this.book.rule(who, api, null)?.values;
      const service = api.name;
      for (const { table } of [
        ...(values?.held ?? []),
        ...(values?.open ?? []),
      ]) {
        found.set(`${service}.${table}`, { service, table });
      }
    }
    return [...found.values()];
  }

  /** The question names everybody who is hit before anything is saved. */
  cover(): void {
    const { rule } = this;
    if (!rule || this.busy()) return;
    this.busy.set(true);
    this.wrong.set('');
    this.values
      .read()
      .pipe(
        take(1),
        switchMap(values => {
          const caller = values && callerFor(rule, values.callers);
          if (!caller) throw new Error('rules.act.notKnown');
          const { kind, id, name } = caller;
          return this.dialog.open({ caller: { kind, id, name }, to: 'masked' });
        }),
        switchMap(request => {
          if (!request) return of(null);
          const { changes = [], ...more } = request;
          return this.values.set(changes, more);
        }),
        finalize(() => this.busy.set(false))
      )
      .subscribe({
        next: done => {
          if (!done) return;
          const { previous } = done;
          if (previous) {
            this.undo.open(
              this.transloco.translate('rules.act.covered'),
              this.transloco.translate('giveAccess.columns.undo'),
              () =>
                this.values.takeBack(previous).subscribe({
                  error: error =>
                    this.snackbar.openError(normalizeError(error)),
                })
            );
          }
          this.changed.emit();
        },
        error: error => this.failed(error),
      });
  }

  choose$(caller: Caller): void {
    this.wrong.set('');
    this.source.set(null);
    this.chosen.set(caller);
    this.ownRole.read(caller.role).subscribe(source => {
      if (this.chosen() !== caller) return;
      this.source.set(source);
      if (!source) {
        this.wrong.set(this.transloco.translate('rules.act.roleNotRead'));
      }
    });
  }

  giveOwn(caller: Caller): void {
    const source = this.source();
    if (!source || this.busy()) return;
    this.busy.set(true);
    this.ownRole
      .give(source, { id: caller.recordId, name: caller.name })
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.snackbar.openSnackBar(
            this.transloco.translate('rules.act.ownDone', {
              who: caller.name,
            }),
            'success'
          );
          this.changed.emit();
        },
        error: error => this.failed(error),
      });
  }

  byId = (_: number, { id }: Act) => id;

  private failed(error: unknown): void {
    this.wrong.set(normalizeError(error).message);
  }
}
