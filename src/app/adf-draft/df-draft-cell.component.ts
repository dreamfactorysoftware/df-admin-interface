import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  type CallerColumn,
  placesIn,
  withOpen,
} from 'src/app/shared/access/caller-columns';
import {
  Chosen,
  DfCallerColumnsComponent,
} from 'src/app/shared/access/df-caller-columns.component';
import { DfNamedComponent } from 'src/app/shared/components/df-named/df-named.component';
import type { Verb } from 'src/app/shared/rules/rules.types';
import { VERBS } from 'src/app/shared/rules/rules.types';
import {
  DraftCaller,
  OPERATORS,
  RowFilter,
  emptyAccess,
  gets,
  isWhole,
  needsValue,
  placeOf,
  roleRef,
} from './draft-model';
import { DraftStore } from './draft.store';
import {
  Share,
  USER_EMAIL,
  USER_ID,
  WhoeverCallsService,
  fromCaller,
} from './whoever-calls';

/** What one caller may do with one table, by hand: read, add, change, delete,
 *  and only some rows. */
@Component({
  selector: 'df-draft-cell',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    TranslocoPipe,
    DfCallerColumnsComponent,
    DfNamedComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend>
        <df-named
          key="draft.cell.title"
          [names]="{
            who: caller.name || ('draft.head.nameless' | transloco),
            table: what,
          }"></df-named>
      </legend>
      <div class="ticks">
        <label *ngFor="let verb of verbs" class="df-check">
          <input
            type="checkbox"
            [checked]="has(verb)"
            [attr.data-testid]="'draft-verb-' + verb"
            (change)="toggle(verb)" />
          {{ 'draft.verb.' + verb | transloco }}
        </label>
      </div>
      <div
        *ngIf="table && asked as open"
        class="asked"
        data-testid="draft-rows-asked">
        <p class="wrong" role="status">
          {{
            (open.instead ? 'draft.rows.beside' : 'draft.rows.asked')
              | transloco: { text: open.text }
          }}
        </p>
        <button
          *ngIf="open.instead"
          type="button"
          class="act"
          data-testid="draft-rows-instead"
          (click)="instead()">
          {{ 'draft.rows.instead' | transloco }}
        </button>
        <button
          *ngIf="allWhole"
          type="button"
          class="act"
          data-testid="draft-rows-right"
          (click)="settle()">
          {{
            (open.instead ? 'draft.rows.both' : 'draft.rows.right') | transloco
          }}
        </button>
        <button
          type="button"
          class="act"
          data-testid="draft-rows-out"
          (click)="takeOut()">
          {{ 'draft.rows.out' | transloco }}
        </button>
      </div>
      <div *ngIf="table && has('read')" class="rows">
        <div *ngFor="let filter of filters; let i = index; trackBy: byIndex">
          <label class="df-field"
            >{{ 'draft.cell.column' | transloco }}
            <input
              data-testid="draft-rows-column"
              [value]="filter.name"
              [attr.data-empty]="filter.name.trim() ? null : ''"
              [attr.list]="listId"
              autocomplete="off"
              spellcheck="false"
              (change)="edit(i, { name: $any($event.target).value.trim() })"
          /></label>
          <label class="df-field"
            >{{ 'draft.cell.is' | transloco }}
            <select (change)="edit(i, { operator: $any($event.target).value })">
              <option
                *ngFor="let operator of operatorsFor(filter)"
                [value]="operator"
                [selected]="operator === filter.operator">
                {{ operator }}
              </option>
            </select></label
          >
          <label
            *ngIf="needsValue(filter.operator) && offers"
            class="df-field from"
            >{{ 'draft.cell.value' | transloco }}
            <select
              data-testid="draft-rows-from"
              (change)="takeFrom(i, $any($event.target).value)">
              <option
                *ngFor="let one of sourcesFor(filter)"
                [value]="one"
                [selected]="one === sourceOf(filter)">
                {{ sourceWords(one) }}
              </option>
            </select></label
          >
          <label
            *ngIf="needsValue(filter.operator) && !(offers && sourceOf(filter))"
            class="df-field"
            [class.own]="offers"
            ><span [class.cdk-visually-hidden]="offers">{{
              'draft.cell.value' | transloco
            }}</span>
            <input
              data-testid="draft-rows-value"
              [value]="filter.value"
              autocomplete="off"
              [attr.data-empty]="filter.value.trim() ? null : ''"
              (change)="edit(i, { value: $any($event.target).value })"
          /></label>
          <button type="button" class="act" (click)="remove(i)">
            {{ 'draft.cell.remove' | transloco }}
          </button>
        </div>
        <form
          *ngIf="ofCaller"
          class="share"
          (submit)="$event.preventDefault(); count(mail.value)">
          <p class="quiet">{{ 'draft.cell.needsPerson' | transloco }}</p>
          <label class="df-field"
            >{{ 'draft.cell.tryAs' | transloco }}
            <input
              #mail
              type="email"
              autocomplete="off"
              data-testid="draft-rows-person"
              (input)="share.set(null)"
          /></label>
          <button type="submit" class="act" data-testid="draft-rows-count">
            {{ 'draft.cell.count' | transloco }}
          </button>
          <p
            *ngIf="share() as one"
            role="status"
            data-testid="draft-rows-share">
            {{ shareText(one) }}
          </p>
        </form>
        <datalist [id]="listId">
          <option *ngFor="let name of columns" [value]="name"></option>
        </datalist>
      </div>
      <ng-container *ngIf="table && lists">
        <df-caller-columns
          *ngIf="list as columns; else notYet"
          [who]="caller.name || ('draft.cell.nameless' | transloco)"
          [table]="table"
          [api]="api"
          [columns]="columns"
          [later]="later.said"
          [laterWaits]="later.waits"
          [blocked]="blocked"
          [reason]="caller.real[place] || ''"
          [canAsk]="canAsk"
          (chosen)="choose($event)"
          (reasonChange)="say($event)"
          (ask)="ask.emit()"></df-caller-columns>
        <ng-template #notYet>
          <p class="quiet" role="status">
            {{
              (failed ? 'rules.columns.failed' : 'rules.columns.reading')
                | transloco
            }}
            <button *ngIf="failed" type="button" class="act" (click)="open()">
              {{ 'draft.again' | transloco }}
            </button>
          </p>
        </ng-template>
      </ng-container>
      <div class="actions">
        <button
          *ngIf="table && has('read')"
          type="button"
          class="act"
          data-testid="draft-only-rows"
          (click)="plus()">
          {{
            (filters.length ? 'draft.cell.another' : 'draft.cell.someRows')
              | transloco
          }}
        </button>
        <button type="button" class="act" (click)="closed.emit()">
          {{ 'draft.cell.done' | transloco }}
        </button>
      </div>
    </fieldset>
  `,
  styleUrls: ['./draft.scss', './df-draft-cell.component.scss'],
})
export class DfDraftCellComponent implements OnInit {
  private store = inject(DraftStore);
  private whoever = inject(WhoeverCallsService);
  private transloco = inject(TranslocoService);

  @Input({ required: true }) caller!: DraftCaller;
  @Input({ required: true }) api!: string;
  /** Null: an API without tables. */
  @Input({ required: true }) table!: string | null;
  /** Its name for people. */
  @Input({ required: true }) what!: string;
  /** Somebody can be named who decides about the columns. */
  @Input() canAsk = false;
  @Output() closed = new EventEmitter<void>();
  @Output() ask = new EventEmitter<void>();

  /** The other tables with something to decide when this was opened: a line
   *  stays where it is while it is answered. */
  private also: Array<{ api: string; table: string }> = [];

  ngOnInit(): void {
    const { ref } = this.caller;
    const places = new Map(
      this.store
        .undecided()
        .filter(
          one =>
            one.ref === ref &&
            (one.api !== this.api || one.table !== this.table)
        )
        .map(({ api, table }) => [placeOf(api, table), { api, table }])
    );
    this.also = [...places.values()];
    this.also.forEach(({ api, table }) =>
      this.store.openColumns(ref, api, table)
    );
    this.open();
    if (this.filters.length) this.readLookups();
  }

  open(): void {
    if (this.table) {
      this.store.openColumns(this.caller.ref, this.api, this.table);
    }
  }

  get place(): string {
    return placeOf(this.api, this.table ?? '');
  }

  /** Whether its columns can be chosen one by one. */
  get lists(): boolean {
    return (
      !!this.table && this.store.canChoose(this.caller, this.api, this.table)
    );
  }

  private get found(): CallerColumn[] | 'failed' | null {
    return this.table
      ? this.store.columnsOf(this.caller, this.api, this.table)
      : null;
  }
  get failed(): boolean {
    return this.found === 'failed';
  }
  /** With the undecided columns of its other tables in front, so that an id
   *  that several of them hold is answered once. */
  get list(): CallerColumn[] | null {
    const { found, table } = this;
    if (!found || found === 'failed' || !table) return null;
    const also = this.also.flatMap(at => {
      const columns = this.store.columnsOf(this.caller, at.api, at.table);
      return columns && columns !== 'failed' ? [{ ...at, columns }] : [];
    });
    return withOpen([{ api: this.api, table, columns: found }, ...also]);
  }

  get later() {
    return this.store.laterOf(this.caller);
  }

  get blocked(): number | null {
    return (
      this.store
        .answered()
        ?.data?.blocks?.find(
          one =>
            one.role === roleRef(this.caller) &&
            one.service === this.api &&
            one.table === this.table
        )?.columns ?? null
    );
  }

  choose({ names, way }: Chosen): void {
    const { api, table } = this;
    if (!table) return;
    for (const at of placesIn(this.list ?? [], names, { api, table })) {
      this.store.choose(this.caller.ref, at.api, at.table, [at.column], way);
    }
  }

  say(why: string): void {
    if (this.table) {
      this.store.setReal(this.caller.ref, this.api, this.table, why);
    }
  }

  /** Words about its rows that nobody has settled. */
  get asked() {
    return this.table
      ? this.store.openRowsOf(this.caller.ref, this.api, this.table)
      : null;
  }

  /** What was said last holds alone. */
  instead(): void {
    if (this.table) {
      this.store.takeInstead(this.caller.ref, this.api, this.table);
    }
  }

  /** There are conditions, and each says something. */
  get allWhole(): boolean {
    return this.filters.length > 0 && this.filters.every(isWhole);
  }

  settle(): void {
    if (this.table) {
      this.store.settleRows(this.caller.ref, this.api, this.table);
    }
  }

  takeOut(): void {
    if (this.table) {
      this.store.takeRowsOut(this.caller.ref, this.api, this.table);
    }
  }

  readonly needsValue = needsValue;
  readonly verbs = VERBS;
  get listId(): string {
    return `draft-columns-${this.caller.ref}`;
  }

  /** Lookup keys that people have, once a condition is made. */
  private lookups = signal<readonly string[]>([]);
  readonly share = signal<Share | null>(null);

  /** The server can tell who calls, so it can be offered. */
  get offers(): boolean {
    return this.store.callerFilters();
  }

  private readLookups(): void {
    if (this.offers) {
      this.whoever.lookups().subscribe(names => this.lookups.set(names));
    }
  }

  /** What a condition can take its value from; '' is one that is typed. */
  sourcesFor(filter: RowFilter): string[] {
    const own = this.sourceOf(filter);
    const all = [
      '',
      USER_EMAIL,
      USER_ID,
      ...this.lookups().map(name => `{${name}}`),
    ];
    return own && !all.includes(own) ? [...all, own] : all;
  }

  sourceOf({ value }: RowFilter): string {
    return fromCaller(value) ? value.trim() : '';
  }

  sourceWords(source: string): string {
    const key =
      source === ''
        ? 'this'
        : source === USER_EMAIL
          ? 'email'
          : source === USER_ID
            ? 'id'
            : 'lookup';
    return this.transloco.translate(`draft.cell.from.${key}`, {
      name: fromCaller(source) ?? '',
    });
  }

  takeFrom(at: number, source: string): void {
    this.edit(at, { value: source });
  }

  /** Some of the rows go by who calls. */
  get ofCaller(): boolean {
    return (
      this.offers &&
      this.filters.some(one => needsValue(one.operator) && this.sourceOf(one))
    );
  }

  count(email: string): void {
    const { table } = this;
    if (!table || !email.trim() || !this.filters.every(isWhole)) return;
    const { filterOp } = this.access.tables[table];
    const { filters } = this;
    this.whoever
      .share(this.api, table, filters, filterOp, email)
      // Another condition by now: the number is not about it.
      .subscribe(one => this.filters === filters && this.share.set(one));
  }

  shareText(one: Share): string {
    return this.transloco.translate(
      `draft.cell.share.${one.state}`,
      one.state === 'rows' ? { n: one.rows, of: one.of } : {}
    );
  }

  private get access() {
    return this.caller.access[this.api] ?? emptyAccess();
  }

  get filters(): RowFilter[] {
    return (this.table && this.access.tables[this.table]?.filters) || [];
  }

  get columns(): readonly string[] {
    return this.table ? this.store.columnNames(this.api, this.table) : [];
  }

  has(verb: Verb): boolean {
    return gets(this.access, this.table).includes(verb);
  }

  toggle(verb: Verb): void {
    const now = gets(this.access, this.table);
    this.store.setVerbs(
      this.caller.ref,
      this.api,
      this.table,
      VERBS.filter(one =>
        one === verb ? !now.includes(one) : now.includes(one)
      )
    );
  }

  /** One that was made elsewhere keeps its operator in the list. */
  operatorsFor({ operator }: RowFilter): readonly string[] {
    const known: readonly string[] = OPERATORS;
    return known.includes(operator) ? known : [operator, ...known];
  }

  plus(): void {
    this.readLookups();
    this.set([
      ...this.filters,
      { name: this.columns[0] ?? '', operator: '=', value: '' },
    ]);
  }

  edit(at: number, change: Partial<RowFilter>): void {
    this.set(
      this.filters.map((one, i) => (i === at ? { ...one, ...change } : one))
    );
  }

  remove(at: number): void {
    this.set(this.filters.filter((_, i) => i !== at));
  }

  private set(filters: RowFilter[]): void {
    this.share.set(null);
    if (this.table) {
      this.store.setFilters(this.caller.ref, this.api, this.table, filters);
    }
  }

  byIndex = (index: number) => index;
}
