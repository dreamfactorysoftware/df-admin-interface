import { NgFor, NgIf, SlicePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { map } from 'rxjs';
import { sayOf } from 'src/app/shared/rules/say';
import type { Api, Verb } from 'src/app/shared/rules/rules.types';
import { DfArrivesComponent } from 'src/app/shared/access/df-arrives.component';
import type { Way } from 'src/app/shared/access/what-arrives';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { DfDraftCellComponent } from './df-draft-cell.component';
import {
  DraftCaller,
  apisOf,
  calls,
  callsAny,
  columnsFor,
  gets,
  lettersOf,
  placeOf,
} from './draft-model';
import {
  ColumnLine,
  FEW_TABLES,
  MOST_TABLES,
  columnLines,
  comparedWith,
  unfolds,
} from './draft-rows';
import { DraftStore } from './draft.store';

interface TableLine {
  table: string | null;
  name: string;
  cells: Array<{
    caller: DraftCaller;
    verbs: readonly Verb[];
    /** What is special about it: "4 columns covered, new rows refused". */
    notes: string;
    /** Had it before, and does not any more. */
    gone: boolean;
  }>;
  others: Array<{ reads: boolean; notes: string }>;
  columns: ColumnLine[] | null;
  /** Personal data that no key reads, with this draft either. */
  closed: boolean;
}
interface ApiPart {
  api: Api;
  state: string;
  lines: TableLine[];
  /** Tables that are not listed. */
  rest: number;
  /** Those with the text that somebody typed; null while nothing is typed. */
  found: string[] | null;
  all: number;
  /** Everybody here gets each one of them. */
  whole: boolean;
  /** AI agents that have no tools for it. */
  noTools: DraftCaller[];
  /** Null: there are none, or nobody knows. */
  procedures: readonly string[] | null;
}

const AGENTS = `/${ROUTES.AI}/${ROUTES.AI_MCP}`;

/** The draft as a table: data down, who gets it across, beside somebody who
 *  gets the same today. Every cell can be set by hand. */
@Component({
  selector: 'df-draft-grid',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    RouterLink,
    SlicePipe,
    TranslocoPipe,
    DfDraftCellComponent,
    DfArrivesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-draft-grid.component.html',
  styleUrls: ['./draft.scss', './df-draft-grid.component.scss'],
})
export class DfDraftGridComponent {
  readonly store = inject(DraftStore);
  private transloco = inject(TranslocoService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private narrow = toSignal(
    inject(BreakpointObserver)
      /* Below this the table beside the choices has no room to compare */
      .observe('(max-width: 1099.98px)')
      .pipe(map(({ matches }) => matches)),
    { initialValue: false }
  );

  /** How many callers of today there is room for. */
  @Input() set compare(most: number) {
    this.most.set(most);
  }
  private most = signal(1);
  /** Somebody can be named who decides about the columns. */
  @Input() canAsk = false;
  @Output() ask = new EventEmitter<void>();

  readonly find = signal('');
  /** APIs with all their tables listed. */
  readonly opened = signal<ReadonlySet<string>>(new Set());
  readonly editing = signal<{
    ref: number;
    api: string;
    table: string | null;
  } | null>(null);
  /** Tables with a line for each column: `api.table`. */
  private wide = signal<ReadonlySet<string>>(new Set());
  readonly limiting = signal<number | null>(null);
  readonly periods = ['minute', 'hour', 'day'];

  /** APIs with their stored procedures listed. */
  readonly running = signal<ReadonlySet<string>>(new Set());
  readonly findProcedure = signal('');
  readonly mostTables = MOST_TABLES;
  /** The page of the agents, whose own pages have their tools. */
  readonly agents = inject(DfMayOpenService).mayOpen(AGENTS) ? AGENTS : null;

  readonly callers = this.store.callers;
  readonly single = computed(() => this.callers().length === 1);

  private apis = computed(() => {
    const names = new Set(this.callers().flatMap(apisOf));
    return (this.store.rules.book()?.apis ?? []).filter(({ name }) =>
      names.has(name)
    );
  });

  /** APIs that can be added. */
  readonly more = computed(() => {
    const here = new Set(this.apis().map(({ name }) => name));
    return (this.store.rules.book()?.apis ?? []).filter(
      ({ name, on }) => on && !here.has(name)
    );
  });

  readonly hiddenApis = computed(
    () => this.store.rules.sheet()?.hidden.apis ?? 0
  );

  readonly others = computed(() =>
    comparedWith(
      this.store.rules.book(),
      this.callers(),
      this.apis(),
      api => this.store.tables(api),
      this.narrow() ? 0 : this.most()
    )
  );

  readonly parts = computed<ApiPart[]>(() => {
    // Everything a line reads, so that it is made again when that moves.
    const store = this.store;
    const callers = this.callers();
    const apis = this.apis();
    const open = unfolds(callers, apis, (caller, api) =>
      store.changed(caller, api)
    );
    const others = this.others().map(({ id }) => id);
    const book = store.rules.book();
    const find = this.find().trim().toLowerCase();
    const parts = apis.map((api): ApiPart => {
      if (api.kind === 'whole') {
        return {
          api,
          state: 'ready',
          all: 0,
          whole: false,
          rest: 0,
          found: null,
          noTools: callers.filter(one => store.hasNoTools(one, api.name)),
          procedures: null,
          lines: [this.line(api, null, others, false)],
        };
      }
      const all = store.tables(api.name);
      const procedures = store.procedures(api.name);
      const any = (table: string) =>
        callers.some(
          ({ access, before }) =>
            gets(access[api.name], table).length ||
            gets(before[api.name], table).length
        );
      const searched = all.length > FEW_TABLES && this.opened().has(api.name);
      const found =
        searched && find
          ? all.filter(table => table.toLowerCase().includes(find))
          : null;
      const listed = searched
        ? (found ?? all).slice(0, MOST_TABLES)
        : all.length <= FEW_TABLES
          ? all
          : all.filter(any).slice(0, FEW_TABLES);
      return {
        api,
        all: all.length,
        whole:
          !!all.length &&
          callers.every(({ access }) =>
            all.every(table => gets(access[api.name], table).length)
          ),
        state: book?.tables(api).state ?? 'unread',
        rest: (found ?? all).length - listed.length,
        found,
        noTools: [],
        procedures: procedures.length ? procedures : null,
        lines: listed.map(table =>
          this.line(api, table, others, open.has(`${api.name}.${table}`))
        ),
      };
    });
    // Each bar and mark is put in words once.
    const said = new Set<string>();
    for (const column of parts.flatMap(({ lines }) =>
      lines.flatMap(({ columns }) => columns ?? [])
    )) {
      const { as, waits } = column.draft;
      const look = waits ? 'waits' : as;
      column.say = !said.has(look);
      said.add(look);
    }
    return parts;
  });

  private line(
    api: Api,
    table: string | null,
    others: string[],
    unfolded: boolean
  ): TableLine {
    const store = this.store;
    const book = store.rules.book();
    const callers = this.callers();
    return {
      table,
      name: table ?? api.label,
      cells: callers.map(caller => {
        const verbs = gets(caller.access[api.name], table);
        return {
          caller,
          verbs,
          notes: this.notes(caller, api, table, verbs, unfolded),
          gone: !verbs.length && !!gets(caller.before[api.name], table).length,
        };
      }),
      others: others.map(who => {
        const rule = book?.rule(who, api, table);
        return {
          reads: !!rule?.verbs.length,
          notes: unfolded ? '' : this.coveredNotes(who, api, table).join(', '),
        };
      }),
      columns:
        unfolded && table !== null
          ? columnLines(
              store,
              callers[0],
              api,
              table,
              others,
              this.wide().has(placeOf(api.name, table))
            )
          : null,
      closed:
        table !== null &&
        callers.every(
          caller => !gets(caller.access[api.name], table).includes('read')
        ) &&
        !!book?.closed(api, table),
    };
  }

  private notes(
    caller: DraftCaller,
    api: Api,
    table: string | null,
    verbs: readonly Verb[],
    unfolded: boolean
  ): string {
    if (!verbs.length) return '';
    const notes: string[] = [];
    const was = gets(caller.before[api.name], table);
    if (caller.existing && !was.length) notes.push(this.t('note.wasRefused'));
    if (lettersOf(verbs) !== 'r') {
      notes.push(this.t(`does.${lettersOf(verbs)}`));
    }
    if (table !== null) {
      if (this.store.openRowsOf(caller.ref, api.name, table)) {
        notes.push(this.t('note.whichRows'));
      } else if (caller.access[api.name]?.tables[table]?.filters.length) {
        notes.push(this.t('note.someRows'));
      }
      const { existing } = caller;
      if (!unfolded && verbs.includes('read') && was.includes('read')) {
        const who = existing?.caller ?? `role:${existing?.role}`;
        notes.push(...this.coveredNotes(who, api, table));
        const chosen = columnsFor(
          caller,
          api.name,
          table,
          this.store.knowing(),
          true
        ).length;
        if (chosen) notes.push(this.t('note.chosen', {}, chosen));
      } else if (!unfolded && verbs.includes('read')) {
        const columns = columnsFor(
          caller,
          api.name,
          table,
          this.store.knowing()
        );
        const count = (is: Way | 'waits') =>
          columns.filter(({ way, waits }) =>
            is === 'waits' ? waits : !waits && way === is
          ).length;
        notes.push(
          ...this.countNotes(count('covered'), count('waits'), count('nothing'))
        );
      }
      const blocked = this.store
        .check()
        ?.data?.blocks?.some(
          block =>
            block.role === `r${caller.ref}` &&
            block.service === api.name &&
            block.table === table
        );
      if (blocked) notes.push(this.t('note.noNewRows'));
    }
    return notes.join(', ');
  }

  /** The same words for somebody who reads it today. */
  private coveredNotes(who: string, api: Api, table: string | null): string[] {
    const got =
      table === null ? null : this.store.rules.book()?.canRead(who, api, table);
    if (!got?.reads) return [];
    return this.countNotes(
      got.covered.length,
      got.waits.length,
      got.nothing.length
    );
  }

  private countNotes(covered: number, waits: number, nothing: number) {
    return [
      ...(covered ? [this.t('note.covered', {}, covered)] : []),
      ...(waits ? [this.t('note.held', {}, waits)] : []),
      ...(nothing ? [this.t('note.left', {}, nothing)] : []),
    ];
  }

  /** "reads", "reads and changes": of all it gets together. */
  readonly heads = computed(() => {
    const say = sayOf(this.transloco);
    const all: readonly Verb[] = ['read', 'create', 'change', 'delete'];
    return this.callers().map(caller => {
      const verbs = all.filter(verb =>
        this.apis().some(api =>
          api.kind === 'whole'
            ? gets(caller.access[api.name], null).includes(verb)
            : gets(caller.access[api.name], '').includes(verb) ||
              Object.values(caller.access[api.name]?.tables ?? {}).some(table =>
                table.verbs.includes(verb)
              )
        )
      );
      const key = `draft.head.${lettersOf(verbs)}`;
      return {
        caller,
        name: caller.name || this.t('head.nameless'),
        does: say.has(key) ? say.text(key) : '',
        writes:
          verbs.some(verb => verb !== 'read') ||
          // Nobody here knows what a procedure does.
          Object.values(caller.access).some(callsAny),
      };
    });
  });

  private t(key: string, params: object = {}, n?: number): string {
    return sayOf(this.transloco).text(
      `draft.${key}`,
      { ...params, ...(n !== undefined && { n }) } as Record<string, string>,
      n
    );
  }

  every(caller: DraftCaller, api: string): boolean {
    return !!caller.access[api]?.every?.length;
  }

  toggleEvery(caller: DraftCaller, api: string): void {
    this.store.setEvery(
      caller.ref,
      api,
      this.every(caller, api) ? null : ['read']
    );
  }

  /** All that were found are in the draft. */
  hasFound(caller: DraftCaller, { api, found }: ApiPart): boolean {
    return !!found?.every(
      table => gets(caller.access[api.name], table).length > 0
    );
  }

  toggleFound(caller: DraftCaller, part: ApiPart): void {
    this.store.setTables(
      caller.ref,
      part.api.name,
      part.found ?? [],
      !this.hasFound(caller, part)
    );
  }

  takeOut(caller: DraftCaller, api: string): void {
    this.store.setVerbs(caller.ref, api, null, []);
  }

  toggleProcedures(api: string): void {
    this.running.update(all => {
      const next = new Set(all);
      if (!next.delete(api)) next.add(api);
      return next;
    });
  }

  foundIn(all: readonly string[]): string[] {
    const find = this.findProcedure().trim().toLowerCase();
    return all.filter(name => name.toLowerCase().includes(find));
  }

  mayCall(caller: DraftCaller, api: string, name: string): boolean {
    return calls(caller.access[api], name);
  }

  toggleCall(caller: DraftCaller, api: string, name: string): void {
    this.store.setCall(caller.ref, api, name, !this.mayCall(caller, api, name));
  }

  /** So many of them somebody in the draft may call. */
  calledIn({ api, procedures }: ApiPart): number {
    return (procedures ?? []).filter(name =>
      this.callers().some(one => this.mayCall(one, api.name, name))
    ).length;
  }

  words(key: string, n: number): string {
    return this.t(key, {}, n);
  }

  give(caller: DraftCaller, api: string, table: string | null): void {
    this.store.setVerbs(caller.ref, api, table, ['read']);
  }

  edit(caller: DraftCaller, api: string, table: string | null): void {
    this.editing.set(
      this.isEditing(caller.ref, api, table)
        ? null
        : { ref: caller.ref, api, table }
    );
    this.intoView();
  }

  /** What opened below a row is not behind the bar at the foot. */
  private intoView(): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector('.edit')
        ?.scrollIntoView?.({ block: 'nearest' })
    );
  }

  /** The list of columns of one caller, for whoever comes from beside the
   *  table. */
  openColumns(ref: number, api: string, table: string): void {
    this.opened.update(all => new Set([...all, api]));
    this.editing.set({ ref, api, table });
    this.intoView();
  }

  /** Where the rows of a table are chosen: the first field that is empty. */
  openRows(ref: number, api: string, table: string): void {
    const now = this.store.caller(ref)?.access[api]?.tables[table]?.filters;
    if (!now?.length) {
      this.store.askRows(ref, api, table);
    }
    this.openColumns(ref, api, table);
    setTimeout(() => {
      const cell = this.host.nativeElement.querySelector('.edit');
      (
        cell?.querySelector<HTMLElement>('.rows [data-empty]') ??
        cell?.querySelector<HTMLElement>('.asked button')
      )?.focus();
    });
  }

  showColumns(api: string, table: string): void {
    this.wide.update(all => new Set([...all, placeOf(api, table)]));
  }

  isEditing(ref: number, api: string, table: string | null): boolean {
    const now = this.editing();
    return now?.ref === ref && now.api === api && now.table === table;
  }

  editedIn(api: string, table: string | null): DraftCaller | null {
    const now = this.editing();
    return now && now.api === api && now.table === table
      ? (this.store.caller(now.ref) ?? null)
      : null;
  }

  openAll(api: string): void {
    this.opened.update(all => new Set([...all, api]));
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLInputElement>('[data-testid=draft-find]')
        ?.focus()
    );
  }

  addApi(select: HTMLSelectElement): void {
    const api = this.store.api(select.value);
    select.value = '';
    const [caller] = this.callers();
    if (!api || !caller) return;
    if (api.kind === 'whole') this.give(caller, api.name, null);
    else this.store.setEvery(caller.ref, api.name, null);
    if (api.kind === 'tables') {
      this.opened.update(all => new Set([...all, api.name]));
    }
  }

  setLimit(caller: DraftCaller, rate: string, period: string): void {
    const n = Math.floor(Number(rate));
    this.store.setLimit(caller.ref, n > 0 ? { rate: n, period } : null);
    this.limiting.set(null);
  }

  limitText({ limit }: Pick<DraftCaller, 'limit'>): string {
    return limit
      ? this.t(`limit.${limit.period}`, {}, limit.rate)
      : this.t('limit.none');
  }

  /** The first place where a table can be given, for whoever comes from the
   *  headline. */
  focusFirst(): void {
    this.host.nativeElement
      .querySelector<HTMLElement>('[data-testid=draft-find], .plus, .has')
      ?.focus();
  }

  byApi = (_: number, part: ApiPart) => part.api.id;
  byTable = (_: number, line: TableLine) => line.table;
  bySelf = (_: number, name: string) => name;
  byIndex = (index: number) => index;
  byRef = (_: number, one: { caller: DraftCaller }) => one.caller.ref;

  /** Asking such a database can cost money: a person does it. */
  asksFirst = ({ api, state }: ApiPart): boolean =>
    state === 'unread' && costsPerUse(api);
}
