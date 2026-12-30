import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, from, map, mergeMap, toArray } from 'rxjs';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import {
  NoteTarget,
  SemanticEntry,
  columnId,
  explainedColumns,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

interface TableColumns {
  name: string;
  /** Without a description of their own; null when they could not be read. */
  columns: string[] | null;
}

/** Tables read at a time. */
const STEP = 25;
const AT_ONCE = 4;

/**
 * The columns that neither an entry nor the schema explains.
 * Read when it is opened, as every table takes a request; with nothing to
 * confirm it is where the work begins, so it is open from the start.
 */
@Component({
  selector: 'df-semantic-gaps',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, MatButtonModule, TranslocoPipe, DfDisclosureComponent],
  template: `
    <df-disclosure
      data-testid="semantic-gaps"
      [title]="'semanticCatalog.gaps.title' | transloco"
      [summary]="summary()"
      [open]="open()"
      (openChange)="toggled($event)">
      <ng-container *ngIf="held()">
        <p>{{ 'charged.held' | transloco: { api: label || service } }}</p>
        <button
          mat-stroked-button
          type="button"
          data-testid="semantic-gaps-agree"
          (click)="agree()">
          {{ 'charged.once' | transloco }}
        </button>
      </ng-container>
      <p *ngIf="failed()" role="alert">
        {{ 'semanticCatalog.gaps.failed' | transloco }}
      </p>
      <p *ngIf="done() && !gaps().length && !unread().length">
        {{ 'semanticCatalog.gaps.none' | transloco }}
      </p>
      <dl *ngIf="gaps().length">
        <div *ngFor="let table of gaps(); trackBy: trackTable">
          <dt class="df-name">{{ table.name }}</dt>
          <dd>
            <button
              *ngFor="let column of table.columns; trackBy: trackColumn"
              type="button"
              class="df-link df-name"
              [attr.aria-label]="
                'semanticCatalog.gaps.add'
                  | transloco: { column: table.name + '.' + column }
              "
              (click)="add.emit({ table: table.name, field: column })">
              {{ column }}
            </button>
          </dd>
        </div>
      </dl>
      <p *ngIf="unread().length">
        {{
          'semanticCatalog.gaps.unread'
            | transloco: { tables: unread().join(', ') }
        }}
      </p>
      <button
        *ngIf="left() && !reading()"
        type="button"
        class="act more"
        data-testid="semantic-gaps-more"
        (click)="more()">
        {{ 'semanticCatalog.gaps.more' | transloco: { count: left() } }}
      </button>
    </df-disclosure>
  `,
  styles: [
    `
      :host {
        display: block;
        margin-top: var(--df-gap-block);
      }

      p,
      dl,
      dd {
        margin: 0;
      }

      p {
        color: var(--df-text-2);
        overflow-wrap: anywhere;
        padding: var(--df-gap-control) 0;
      }

      dl div {
        border-top: 1px solid var(--df-border);
        padding: var(--df-gap-control) 0;
      }

      dd {
        display: flex;
        flex-wrap: wrap;
        gap: 0 var(--df-gap-item);
      }

      dt,
      dd button {
        overflow-wrap: anywhere;
      }

      dt {
        color: var(--df-text-2);
      }

      dd button {
        min-height: var(--df-row-dense);
      }

      .more {
        margin: var(--df-gap-item) 0;
      }
    `,
  ],
})
export class DfSemanticGapsComponent implements OnChanges, OnDestroy {
  private api = inject(SemanticCatalogApiService);
  private transloco = inject(TranslocoService);

  private paid = inject(DfPaidReadsService);
  private paying = signal(false);
  private agreed = signal(false);

  private name = '';
  /** Another database starts over, closed. */
  get service(): string {
    return this.name;
  }
  @Input({ required: true }) set service(service: string) {
    if (service === this.name) return;
    this.name = service;
    this.agreed.set(this.paid.isAgreed(service));
    this.sub.unsubscribe();
    this.started = false;
    this.open.set(false);
    this.names.set(null);
    this.read.set([]);
    this.failed.set(false);
    this.reading.set(false);
  }
  @Input() startOpen = false;
  @Input() label = '';
  /** Reading it can cost money, so somebody has to agree first. */
  @Input() set costs(costs: boolean) {
    this.paying.set(costs);
  }
  readonly held = computed(() => this.paying() && !this.agreed());

  agree(): void {
    this.paid.agree(this.name);
    this.agreed.set(true);
    this.toggled(true);
  }
  /** Opened by itself once; whoever closes it keeps it closed. */
  private started = false;
  /** Everything in the catalog; what is out of date explains nothing. */
  @Input({ required: true }) set entries(entries: SemanticEntry[]) {
    this.explained.set(explainedColumns(entries));
  }
  /** Where a new term should point. */
  @Output() add = new EventEmitter<NoteTarget>();

  readonly open = signal(false);
  readonly reading = signal(false);
  readonly failed = signal(false);
  private readonly names = signal<string[] | null>(null);
  private readonly read = signal<TableColumns[]>([]);
  private readonly explained = signal<ReadonlySet<string>>(new Set());
  private sub = Subscription.EMPTY;

  readonly gaps = computed(() =>
    this.read().flatMap(({ name, columns }) => {
      const open = (columns ?? []).filter(
        column => !this.explained().has(columnId(name, column))
      );
      return open.length ? [{ name, columns: open }] : [];
    })
  );
  readonly unread = computed(() =>
    this.read()
      .filter(({ columns }) => !columns)
      .map(({ name }) => name)
  );
  readonly left = computed(
    () => (this.names()?.length ?? 0) - this.read().length
  );
  readonly done = computed(
    () => !!this.names() && !this.left() && !this.reading()
  );
  readonly summary = computed(() => {
    if (this.reading()) return this.transloco.translate('skeleton.loading');
    const count = this.gaps().reduce((n, t) => n + t.columns.length, 0);
    return this.read().length ? `${count}${this.done() ? '' : '+'}` : null;
  });

  ngOnChanges(): void {
    if (!this.startOpen || this.started) return;
    this.started = true;
    if (!this.open()) this.toggled(true);
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  toggled(open: boolean): void {
    this.open.set(open);
    if (!open || this.names() || this.reading() || this.held()) return;
    this.reading.set(true);
    this.failed.set(false);
    this.sub = this.api.tables(this.name).subscribe(names => {
      this.reading.set(false);
      this.failed.set(!names);
      this.names.set(names);
      if (names?.length) this.more();
    });
  }

  more(): void {
    const start = this.read().length;
    const next = (this.names() ?? []).slice(start, start + STEP);
    this.reading.set(true);
    this.sub = from(next)
      .pipe(
        mergeMap(
          name =>
            this.api.table(this.name, name).pipe(
              map(
                (info): TableColumns => ({
                  name,
                  columns:
                    info?.fields.filter(f => !info.descriptions?.[f]) ?? null,
                })
              )
            ),
          AT_ONCE
        ),
        toArray()
      )
      .subscribe(tables => {
        this.reading.set(false);
        this.read.update(read => [
          ...read,
          ...tables.sort((a, b) => a.name.localeCompare(b.name)),
        ]);
      });
  }

  trackTable = (_: number, table: { name: string }): string => table.name;
  trackColumn = (_: number, column: string): string => column;
}
