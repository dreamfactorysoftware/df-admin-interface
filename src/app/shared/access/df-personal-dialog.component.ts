import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { map } from 'rxjs';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import { DfGivenRecordComponent } from '../rehearsal/df-given-record.component';
import {
  DfPersonalColumnsService,
  PersonalReach,
  ReachedTable,
  reachOf,
} from './df-personal-columns.service';
import type { PersonalDialogData } from './df-personal-dialog';
import { DfCallerValuesComponent } from './df-caller-values.component';
import { ValuesChanged, columnsFor } from './real-values';
import { Decided, RecordColumn, withDecision } from './one-record';

/**
 * The personal data that a key or a role gets, column by column, with both
 * things that change it: masked or real values, and which columns count.
 */
@Component({
  selector: 'df-personal-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
    DfSkeletonComponent,
    DfCallerValuesComponent,
    DfGivenRecordComponent,
  ],
  template: `
    <h2 mat-dialog-title>
      {{ 'giveAccess.columns.title' | transloco: { name: data.name } }}
    </h2>
    <mat-dialog-content>
      <df-skeleton
        *ngIf="reach() === undefined"
        variant="table-row"
        [count]="3"></df-skeleton>
      <p *ngIf="reach() === null" role="alert">
        {{ 'giveAccess.columns.failed' | transloco }}
      </p>
      <ng-container *ngIf="reach() as found">
        <df-caller-values
          [who]="data.who"
          (changed)="noteValues($event)"></df-caller-values>
        <mat-form-field
          *ngIf="apis().length > 1"
          appearance="outline"
          subscriptSizing="dynamic">
          <mat-label>{{ 'giveAccess.columns.api' | transloco }}</mat-label>
          <mat-select
            data-testid="personal-api"
            [value]="service()"
            (selectionChange)="service.set($event.value)">
            <mat-option
              *ngFor="let api of apis(); trackBy: trackApi"
              [value]="api.service"
              >{{ api.api }}</mat-option
            >
          </mat-select>
        </mat-form-field>
        <section
          *ngFor="let table of tables(); trackBy: trackTable"
          [attr.aria-label]="table.name">
          <h3 class="df-name">{{ table.name }}</h3>
          <df-given-record
            [service]="table.service"
            [api]="table.api"
            [table]="table.name"
            [columns]="table.columns"
            [name]="data.name"
            [real]="realOf(table)"
            [decide]="found.decisions"
            (decided)="note($event)"></df-given-record>
        </section>
        <p *ngIf="!tables().length">
          {{ 'giveAccess.columns.none' | transloco: { name: data.name } }}
        </p>
      </ng-container>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button mat-dialog-close type="button" data-testid="done">
        {{ 'giveAccess.done' | transloco }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      mat-dialog-content {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--df-gap-block);
      }
      p {
        margin: 0;
      }
      h3 {
        margin: 0 0 var(--df-gap-control);
        font: var(--df-type-lead);
      }
    `,
  ],
})
export class DfPersonalDialogComponent {
  readonly data = inject<PersonalDialogData>(MAT_DIALOG_DATA);
  private columns = inject(DfPersonalColumnsService);

  /** Null when it could not be read. */
  readonly reach = signal<PersonalReach | null | undefined>(undefined);
  readonly service = signal('');
  /** Something was changed on the server. */
  changed = false;

  readonly apis = computed(() => {
    const seen = new Map<string, ReachedTable>();
    for (const table of this.reach()?.tables ?? []) {
      if (!seen.has(table.service)) seen.set(table.service, table);
    }
    return [...seen.values()];
  });
  readonly tables = computed(() => {
    const { table } = this.data;
    return (this.reach()?.tables ?? [])
      .filter(({ service }) => service === this.service())
      .sort((a, b) => Number(b.name === table) - Number(a.name === table));
  });

  constructor() {
    this.columns
      .map()
      .pipe(
        map(found => found && reachOf(found, this.data.who, this.data.rows)),
        takeUntilDestroyed()
      )
      .subscribe(reach => {
        this.reach.set(reach);
        this.service.set(
          reach?.tables.find(t => t.service === this.data.service)?.service ??
            reach?.tables[0]?.service ??
            ''
        );
      });
  }

  trackApi = (_: number, { service }: ReachedTable) => service;

  trackTable = (_: number, { name }: ReachedTable) => name;

  /** By what the server says now. Not known: nothing is said to be masked. */
  realOf({ service, name, columns }: ReachedTable): ReadonlySet<string> {
    const values = this.reach()?.values ?? null;
    const gets = columnsFor(values, this.data.who, service, name, columns);
    return new Set(
      columns
        .filter(({ name: column, got }) =>
          got ? got.way === 'stored' : gets.get(column) !== 'masked'
        )
        .map(({ name: column }) => column)
    );
  }

  noteValues({ now }: ValuesChanged): void {
    this.changed = true;
    this.reach.update(
      found =>
        found && {
          ...found,
          values: { ...now, ofRole: found.values.ofRole },
        }
    );
  }

  /** The list keeps the line itself, so that it can be taken back. */
  note(decision: Decided): void {
    this.changed = true;
    this.edit(decision.table, columns =>
      withDecision(columns, decision, ({ name }) => name, decision.column)
    );
  }

  private edit(
    table: string,
    change: (columns: RecordColumn[]) => RecordColumn[]
  ): void {
    const service = this.service();
    this.reach.update(
      found =>
        found && {
          ...found,
          tables: found.tables.map(entry =>
            entry.service === service && entry.name === table
              ? { ...entry, columns: change(entry.columns) }
              : entry
          ),
        }
    );
  }
}
