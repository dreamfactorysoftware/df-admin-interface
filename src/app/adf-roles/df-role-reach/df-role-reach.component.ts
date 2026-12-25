import { NgFor, NgIf } from '@angular/common';
import { Component, ElementRef, Input, OnInit, inject } from '@angular/core';
import { FormArray, FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { from, map, mergeMap, of, catchError } from 'rxjs';
import { describeAccess } from 'src/app/shared/access/access-words';
import {
  DfApiLookupService,
  tablesIn,
} from 'src/app/shared/components/df-scope-map/api-lookup.service';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { isAutoProvisionedService } from 'src/app/shared/utilities/user-services';
import { ServiceResponseObj } from '../../shared/types/roles';
import { accessGroup, dropRow, toRoleRow } from '../df-roles-access/access-row';
import {
  ACTIONS,
  Action,
  EVERYTHING,
  EVERY_TABLE,
  PathLine,
  RoleRow,
  lineFor,
  tablePath,
  tick,
} from '../role-rows';
import { maskToBits } from '../df-roles-access/access-row';

interface FormRow extends RoleRow {
  form: FormGroup;
}

interface Line extends PathLine {
  /** Null for the lines that stand for more than one table. */
  table: string | null;
}

interface ApiEntry {
  /** 0 stands for every API. */
  id: number;
  name: string | null;
  label: string;
  open: boolean;
  /** Null until the API has said which it has. */
  tables: string[] | null;
  failed: boolean;
  filter: string;
  words: TranslatableText;
  /** Only scripts may use it. */
  scripts: boolean;
  /** Some rows let only some records through. */
  filtered: boolean;
  lines: Line[];
  more: number;
}

/** A filter helps once the list no longer fits at a glance. */
const FILTER_FROM = 9;
/** More tables than this are found by typing, not by scrolling. */
const MOST_LINES = 100;
/** Read at the start, to say it in words; the rest when it is opened. */
const MOST_APIS_READ = 12;

/**
 * What a role can do, one line for each API, in words. Each line opens to a
 * list of tables with a tick for read, create, change and delete. It writes
 * the same rows as the table of paths below it.
 */
@UntilDestroy()
@Component({
  selector: 'df-role-reach',
  standalone: true,
  templateUrl: './df-role-reach.component.html',
  styleUrls: ['./df-role-reach.component.scss'],
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    TranslocoPipe,
    DfSearchPipe,
    DfSelectSearchComponent,
    DfSkeletonComponent,
  ],
})
export class DfRoleReachComponent implements OnInit {
  @Input({ required: true }) formArray!: FormArray;
  @Input({ required: true }) roleForm!: FormGroup;
  /** One flag per row, shared with the table of paths. */
  @Input({ required: true }) visible!: boolean[];
  @Input() services: ServiceResponseObj[] = [];

  readonly actions = ACTIONS;
  readonly filterFrom = FILTER_FROM;
  entries: ApiEntry[] = [];
  /** APIs that are not in the list yet. */
  options: Array<{ id: number; name: string; label: string; text: string }> =
    [];

  private lookup = inject(DfApiLookupService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private byId = new Map<number, ServiceResponseObj>();
  /** Stays in the list without a row: just added, or just unticked. */
  private kept = new Set<number>();
  private rows: FormRow[] = [];

  trackById = (_: number, item: { id: number }) => item.id;
  trackByPath = (_: number, line: Line) => line.path;
  trackByName = (_: number, action: Action) => action.name;

  ngOnInit(): void {
    this.byId = new Map(this.services.map(s => [s.id, s]));
    this.refresh();
    this.formArray.valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(() => this.refresh());
    // One API, and nobody has to press anything to see its tables.
    if (this.entries.length === 1 && !this.roleForm.value.id) {
      this.entries[0].open = true;
      this.show(this.entries[0]);
    }
    from(this.entries.slice(0, MOST_APIS_READ))
      .pipe(
        mergeMap(entry => this.tablesOf(entry), 4),
        untilDestroyed(this)
      )
      .subscribe();
  }

  toggle(entry: ApiEntry): void {
    entry.open = !entry.open;
    if (entry.open) this.load(entry);
    this.show(entry);
  }

  retry(entry: ApiEntry): void {
    entry.failed = false;
    this.load(entry);
  }

  addApi(id: number): void {
    this.kept.add(id);
    this.refresh();
    const entry = this.entries.find(e => e.id === id);
    if (!entry) return;
    entry.open = true;
    this.load(entry);
    this.show(entry);
    this.focus(`[data-api="${id}"] .toggle`);
  }

  removeApi(entry: ApiEntry): void {
    const at = this.entries.indexOf(entry);
    this.kept.delete(entry.id);
    const own = this.rows.filter(row => this.idOf(row) === entry.id);
    own.forEach(row => dropRow(this.formArray, this.visible, row.form));
    if (own.length) this.roleForm.markAsDirty();
    this.refresh();
    const next = this.entries[at] ?? this.entries[at - 1];
    this.focus(next ? `[data-api="${next.id}"] .toggle` : 'mat-select');
  }

  filter(entry: ApiEntry, text: string): void {
    entry.filter = text;
    this.show(entry);
  }

  set(entry: ApiEntry, line: Line, action: Action, on: boolean): void {
    this.kept.add(entry.id);
    const { change, add } = tick(
      this.rows,
      entry.name,
      line.path,
      action.mask,
      on
    );
    for (const { row, verbMask } of change) {
      if (verbMask) row.form.get('access')?.setValue(maskToBits(verbMask));
      else dropRow(this.formArray, this.visible, row.form);
    }
    if (add) {
      this.visible.push(true);
      this.formArray.push(accessGroup({ serviceId: entry.id, ...add }));
    }
    this.roleForm.markAsDirty();
    this.refresh();
  }

  private idOf(row: FormRow): number | null {
    return row.form.get('service')?.value ?? null;
  }

  private refresh(): void {
    this.rows = this.formArray.controls
      .filter((_, i) => this.visible[i])
      .map(control => {
        const form = control as FormGroup;
        const row = toRoleRow(form, id => this.byId.get(id)?.name);
        return row && { ...row, form };
      })
      .filter((row): row is FormRow => !!row);
    const ids = new Set(this.rows.map(row => this.idOf(row) as number));
    this.kept.forEach(id => ids.add(id));
    this.entries = [...ids]
      .map(id => this.entries.find(e => e.id === id) ?? this.entryOf(id))
      .sort(
        (a, b) =>
          Number(!!a.id) - Number(!!b.id) || a.label.localeCompare(b.label)
      );
    this.entries.forEach(entry => this.show(entry));
    this.options = this.services
      .filter(service => !ids.has(service.id))
      .sort(
        (a, b) =>
          Number(isAutoProvisionedService(a)) -
            Number(isAutoProvisionedService(b)) ||
          (a.label || a.name).localeCompare(b.label || b.name)
      )
      .map(({ id, name, label }) => ({
        id,
        name,
        label: label || name,
        text: `${label ?? ''} ${name}`,
      }));
  }

  get offersAll(): boolean {
    return !this.entries.some(entry => entry.id === 0);
  }

  private entryOf(id: number): ApiEntry {
    const service = this.byId.get(id);
    const name = id ? (service?.name ?? `#${id}`) : null;
    return {
      id,
      name,
      label: service?.label || name || '',
      open: false,
      // Every API at once has no tables to choose from.
      tables: id ? null : [],
      failed: false,
      filter: '',
      words: { key: 'access.words.none' },
      scripts: false,
      filtered: false,
      lines: [],
      more: 0,
    };
  }

  /** Works out what an entry says, and its lines while it is open. */
  private show(entry: ApiEntry): void {
    // No API can have this name, so only rows for every API answer.
    const api = entry.name ?? '\u0000';
    const own = this.rows.filter(row => this.idOf(row) === entry.id);
    entry.scripts = own.length > 0 && !own.some(row => row.requestorMask & 1);
    entry.words = describeAccess(
      this.rows,
      api,
      entry.tables ?? [],
      entry.scripts ? 2 : 1
    );
    entry.filtered = own.some(row => row.filtered);
    if (!entry.open) return;
    const line = (path: string, table: string | null = null): Line => ({
      ...lineFor(this.rows, entry.name, path),
      table,
    });
    const query = entry.filter.trim().toLowerCase();
    const tables = (entry.tables ?? []).filter(table =>
      table.toLowerCase().includes(query)
    );
    const shown = tables.slice(0, MOST_LINES);
    entry.more = tables.length - shown.length;
    entry.lines = [
      ...(query
        ? []
        : [
            line(EVERYTHING),
            ...(entry.tables?.length ? [line(EVERY_TABLE)] : []),
          ]),
      ...shown.map(table => line(tablePath(table), table)),
    ];
  }

  private load(entry: ApiEntry): void {
    if (entry.tables) return;
    this.tablesOf(entry).pipe(untilDestroyed(this)).subscribe();
  }

  private tablesOf(entry: ApiEntry) {
    const { name } = entry;
    if (!name || !this.byId.has(entry.id)) return of(undefined);
    // The email service answers no GET without a resource.
    const paths$ = name === 'email' ? of([]) : this.lookup.paths(name);
    return paths$.pipe(
      map(paths => {
        const tables = tablesIn(paths);
        // What the role reaches comes first in a long list.
        const reached = new Set(
          tables.filter(table =>
            lineFor(this.rows, name, tablePath(table)).ticks.some(
              state => state !== 'off' && state !== 'wide'
            )
          )
        );
        entry.tables =
          tables.length < FILTER_FROM
            ? tables
            : [...reached, ...tables.filter(table => !reached.has(table))];
        this.show(entry);
      }),
      catchError(() => {
        entry.failed = true;
        return of(undefined);
      })
    );
  }

  private focus(selector: string): void {
    setTimeout(() =>
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
    );
  }
}
