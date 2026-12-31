import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, Input, OnInit, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormArray, FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { catchError, filter, from, map, mergeMap, of, switchMap } from 'rxjs';
import { inText, shortTime } from 'src/app/shared/calls/when';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import type { Who } from 'src/app/shared/access/real-values';
import { DfPersonalDialog } from 'src/app/shared/access/df-personal-dialog';
import {
  DfPersonalColumnsService,
  PersonalMap,
  PersonalReach,
  ReachedTable,
  comesAsStored,
  reachOf,
} from 'src/app/shared/access/df-personal-columns.service';
import { firstNames } from 'src/app/shared/access/sharing';
import { SETUP_NAV } from 'src/app/shared/setup/setup.logic';
import {
  describeService,
  unseenText,
} from 'src/app/shared/access/access-words';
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
import { DfRoleCallsService } from '../df-role-effect/df-role-calls.service';
import { lastOfApi, lastUses, readsStructure } from '../last-used';
import { LastUse } from '../role-effect';
import { maskToBits } from '../df-roles-access/access-row';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

interface FormRow extends RoleRow {
  form: FormGroup;
}

/** The last call that needed a right, in a few words. */
interface Last {
  key: 'at' | 'before' | 'none' | 'unanswered';
  /** The time, for the start of a line and inside a sentence. */
  at: string;
  text: string;
}

/** The personal columns of a table: how the role gets them, or that it has
 *  some while the role does not read it. */
interface Personal {
  key: 'real' | 'check' | 'masked' | 'nothing' | 'held' | 'has';
  columns: string;
  /** Others of them come another way. */
  more?: Personal[];
}

interface Line extends PathLine {
  /** One for each action; empty where no calls are recorded. */
  last: Array<Last | null>;
  /** Null for the lines that stand for more than one table. */
  table: string | null;
  personal: Personal | null;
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
  /** The last call of all, however it came. */
  last: Last | null;
  /** What the dates in its table leave out. */
  notes: string[];
  lines: Line[];
  more: number;
  /** Of all the tables it reads. */
  personal: Personal | null;
  /** Nobody has looked for personal data in it yet. */
  unscanned: boolean;
}

function wordsOf(last: LastUse | null): Last | null {
  if (!last) return null;
  return typeof last === 'string'
    ? { key: last, at: '', text: '' }
    : {
        key: last.before ? 'before' : 'at',
        at: shortTime(last.at),
        text: inText(last.at),
      };
}

function personalOf(tables: ReachedTable[]): Personal | null {
  const names = (of: string[]) => firstNames([...new Set(of)]);
  const { real, check } = comesAsStored(tables);
  const nothing = tables.flatMap(one => one.nothing);
  const held = tables.flatMap(one => one.held);
  const covered = tables.flatMap(({ columns, nothing: none, held: back }) =>
    columns
      .map(({ name }) => name)
      .filter(name => !none.includes(name) && !back.includes(name))
  );
  const said: Personal[] = [
    ...(real.length || check.length
      ? [
          ...(real.length
            ? [{ key: 'real' as const, columns: names(real) }]
            : []),
          ...(check.length
            ? [{ key: 'check' as const, columns: names(check) }]
            : []),
        ]
      : covered.length
        ? [{ key: 'masked' as const, columns: names(covered) }]
        : []),
    ...(nothing.length
      ? [{ key: 'nothing' as const, columns: names(nothing) }]
      : []),
    ...(held.length ? [{ key: 'held' as const, columns: names(held) }] : []),
  ];
  const [first, ...more] = said;
  return first ? { ...first, ...(more.length && { more }) } : null;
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
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    TranslocoPipe,
    DfCallerValuesComponent,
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
  /** They could not be read. */
  @Input() servicesFailed = false;

  readonly actions = ACTIONS;
  readonly filterFrom = FILTER_FROM;
  entries: ApiEntry[] = [];
  /** What the role reaches that is not among the entries. */
  unseen: TranslatableText | null = null;
  /** APIs that are not in the list yet. */
  options: Array<{ id: number; name: string; label: string; text: string }> =
    [];

  /** From when on calls are recorded; null where they are not. */
  since: string | null = null;
  /** The same for refused calls, where it is later. */
  refusedSince: string | null = null;

  private lookup = inject(DfApiLookupService);
  private paid = inject(DfPaidReadsService);
  private calls = inject(DfRoleCallsService, { optional: true });
  private log$ = this.calls && toObservable(this.calls.summary);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private masks = inject(DfPersonalColumnsService);
  private columns = inject(DfPersonalDialog);
  private personal: PersonalMap | null = null;
  readonly maskingRoute = SETUP_NAV.mask;
  private byId = new Map<number, ServiceResponseObj>();
  /** Stays in the list without a row: just added, or just unticked. */
  private kept = new Set<number>();
  private rows: FormRow[] = [];
  /** What the role allows until somebody saves. */
  private savedRows: FormRow[] = [];

  trackById = (_: number, item: { id: number }) => item.id;
  trackByPath = (_: number, line: Line) => line.path;
  trackByName = (_: number, action: Action) => action.name;

  ngOnInit(): void {
    this.byId = new Map(this.services.map(s => [s.id, s]));
    this.refresh();
    this.readPersonal();
    this.formArray.valueChanges
      .pipe(untilDestroyed(this))
      .subscribe(() => this.refresh());
    this.log$?.pipe(filter(Boolean), untilDestroyed(this)).subscribe(() => {
      const from = this.calls?.knownFrom();
      this.since = from ? inText(from) : null;
      const refused = this.calls?.refusedFrom();
      this.refusedSince = refused ? inText(refused) : null;
      this.entries.forEach(entry => this.show(entry));
    });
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
    if (!this.roleForm.dirty) this.savedRows = this.rows;
    const ids = new Set(this.rows.map(row => this.idOf(row) as number));
    this.kept.forEach(id => ids.add(id));
    // Without its name an API has no tables to choose; its rows stay.
    const unseen = [...ids].filter(id => id && !this.byId.has(id));
    unseen.forEach(id => ids.delete(id));
    this.unseen =
      unseen.length && this.servicesFailed
        ? { key: 'roles.roleScope.apisFailed' }
        : unseenText(this.rows);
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
      last: null,
      notes: [],
      lines: [],
      more: 0,
      personal: null,
      unscanned: false,
    };
  }

  /** Works out what an entry says, and its lines while it is open. */
  private show(entry: ApiEntry): void {
    // No API can have this name, so only rows for every API answer.
    const api = entry.name ?? '\u0000';
    const own = this.rows.filter(row => this.idOf(row) === entry.id);
    entry.scripts = own.length > 0 && !own.some(row => row.requestorMask & 1);
    entry.words = describeService(
      this.byId.get(entry.id)?.type ?? '',
      this.rows,
      api,
      entry.tables ?? [],
      entry.scripts ? 2 : 1
    );
    entry.filtered = own.some(row => row.filtered);
    const reach = this.reach();
    const read = (reach?.tables ?? []).filter(t => t.service === entry.name);
    entry.personal = personalOf(read);
    entry.unscanned = !!reach?.unscanned.includes(entry.name ?? '');
    const summary = this.since ? this.calls?.summary() : null;
    const complete = !summary?.truncated;
    entry.last =
      summary && entry.name
        ? wordsOf(lastOfApi(summary.rows, entry.name, complete))
        : null;
    if (!entry.open) return;
    entry.notes =
      summary && entry.name
        ? [
            ...(readsStructure(this.rows, entry.name) ? ['structure'] : []),
            ...(own.some(row => row.requestorMask & 2) ? ['scripts'] : []),
          ]
        : [];
    const line = (path: string, table: string | null = null): Line => ({
      ...lineFor(this.rows, entry.name, path),
      table,
      personal:
        personalOf(read.filter(({ name }) => name === table)) ??
        this.unread(entry.name, table),
      last:
        summary && entry.name
          ? lastUses(this.rows, summary.rows, entry.name, path, complete).map(
              (last, i) =>
                // Nobody can have used what was ticked a moment ago.
                lineFor(this.savedRows, entry.name, path).ticks[i] === 'off'
                  ? null
                  : wordsOf(last)
            )
          : [],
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

  private reach(): PersonalReach | null {
    const { personal } = this;
    return personal && reachOf(personal, { role: this.roleId }, this.rows);
  }

  private unread(api: string | null, table: string | null): Personal | null {
    const columns = this.personal?.tables.get(api ?? '')?.get(table ?? '');
    return columns
      ? { key: 'has', columns: firstNames(columns.map(c => c.column)) }
      : null;
  }

  readPersonal(): void {
    this.masks
      .map()
      .pipe(untilDestroyed(this))
      .subscribe(personal => {
        this.personal = personal;
        this.entries.forEach(entry => this.show(entry));
      });
  }

  /** 0 for a role that is not saved yet. */
  get roleId(): number {
    return this.roleForm.value.id || 0;
  }

  private asked: Who & { role: number } = { role: 0 };
  /** The same object as long as it is the same role. */
  who(): Who {
    if (this.asked.role !== this.roleId) this.asked = { role: this.roleId };
    return this.asked;
  }

  showColumns(entry: ApiEntry, table?: string | null): void {
    this.columns
      .open({
        who: { role: this.roleId },
        name: this.roleForm.value.name,
        rows: this.rows,
        service: entry.name ?? undefined,
        table: table ?? undefined,
        draft: !this.roleId || this.roleForm.dirty,
      })
      .pipe(untilDestroyed(this))
      .subscribe(changed => changed && this.readPersonal());
  }

  private load(entry: ApiEntry): void {
    if (entry.tables || !entry.name) return;
    this.paid
      .ask([entry.name])
      .pipe(
        // Also after a no: then its tables can be named by hand.
        switchMap(() => this.tablesOf(entry)),
        untilDestroyed(this)
      )
      .subscribe();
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
