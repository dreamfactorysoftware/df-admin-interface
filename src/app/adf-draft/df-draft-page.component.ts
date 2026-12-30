import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, filter, of, switchMap, tap, catchError } from 'rxjs';
import type { ConnectionParts } from 'src/app/adf-services/df-service-details/connection-string';
import {
  ConfirmDialogOptions,
  DfConfirmDialogComponent,
} from 'src/app/shared/components/df-confirm-dialog/df-confirm-dialog.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfNamedComponent } from 'src/app/shared/components/df-named/df-named.component';
import { DfMarkComponent } from 'src/app/shared/rules/df-mark.component';
import { DfSentenceComponent } from 'src/app/shared/rules/df-sentence.component';
import { Slot, sayOf } from 'src/app/shared/rules/say';
import type { Way } from 'src/app/shared/access/what-arrives';
import { DfEmptyServerService } from 'src/app/shared/shell/df-empty-server.service';
import { DfLineService } from 'src/app/shared/shell/df-line.service';
import {
  HandedOver,
  changesDoor,
  draftDoor,
  networkDoor,
  rulesDoor,
  sheetDoor,
} from 'src/app/shared/shell/doors';
import { inText } from 'src/app/shared/calls/when';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { DfDraftGridComponent } from './df-draft-grid.component';
import { Cell, DfDraftSideComponent } from './df-draft-side.component';
import { DfPeopleService } from 'src/app/shared/rules/people.service';
import { DfFirstPageComponent } from './df-first-page.component';
import { DfRequestLinesComponent } from './df-request-lines.component';
import {
  apisIn,
  apisOf,
  gets,
  tablesOf,
  verbsIn,
  type DraftCaller,
} from './draft-model';
import { everyUnlisted, headOf, writesOnly } from './draft-words';
import { DraftStore, Missing } from './draft.store';
import { DfSnackbarService } from '../shared/services/df-snackbar.service';
import { KeptDraft, KeptDrafts, addressIn } from './kept-drafts';
import { LiveNotes } from './live-notes';
import { PATIENT_MS, knownNames, withColumns } from './line/read-request';
import { ReadLine, readText } from './line/read-text';
import { LiveSheetsService } from './live-sheets.service';
import { SheetNote, sheetNotes, withPrepared } from './sheet-notes';
import { Needed, neededText } from './needed-columns';
import type { Saved } from './save-draft';

/** So many who lose something are named in the question. */
const NAMED_HIT = 5;
/** Milliseconds within which a second press still belongs to the first. */
const DOUBLE_CLICK = 500;
/** Something is gone, or only the rows are others or fewer. */
type Hit = 'line' | 'fewerRows' | 'otherRows';
/** One that is named, not all of them. */
const procedureIn = (component?: string): string | undefined =>
  /^_(?:proc|func)\/([^/*]+)\/?$/i.exec(component ?? '')?.[1];

type Place = NonNullable<ReturnType<DraftStore['rowsAsked']>>;
type View = 'wait' | 'connect' | 'lines' | 'draft' | 'closed';

/** A rule before it is saved: the sentence, what each value will be, and what
 *  is still open. */
@Component({
  selector: 'df-draft-page',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    RouterLink,
    TranslocoPipe,
    DfDraftGridComponent,
    DfDraftSideComponent,
    DfErrorDetailComponent,
    DfFirstPageComponent,
    DfMarkComponent,
    DfNamedComponent,
    DfRequestLinesComponent,
    DfSentenceComponent,
  ],
  providers: [DraftStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-draft-page.component.html',
  styleUrls: ['./draft.scss', './df-draft-page.component.scss'],
})
export class DfDraftPageComponent implements OnInit, OnDestroy {
  readonly store = inject(DraftStore);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private handed = inject(HandedOver);
  private notes = inject(LiveNotes);
  private kept = inject(KeptDrafts);
  private sheets = inject(LiveSheetsService);
  private line = inject(DfLineService);
  private snackbar = inject(DfSnackbarService);
  private dialog = inject(MatDialog);
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);
  private transloco = inject(TranslocoService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private empty = inject(DfEmptyServerService).empty;

  @ViewChild(DfDraftGridComponent) private grid?: DfDraftGridComponent;
  @ViewChild(DfDraftSideComponent) private side?: DfDraftSideComponent;
  /** People can be named here who decide about columns. */
  readonly canName = inject(DfPeopleService).available;

  columnsOf({ ref, api, table }: Cell): void {
    this.grid?.openColumns(ref, api, table);
  }

  askSomebody(): void {
    this.side?.ask();
  }

  private wanted = signal<View>('wait');
  /** An empty server has nothing to draft with yet. */
  readonly view = computed<View>(() =>
    this.store.closed() ? 'closed' : this.first() ? 'connect' : this.wanted()
  );
  /** Whoever prepared it wrote down what one should know. */
  readonly notesOpen = signal(false);
  readonly preparedText = computed(() => {
    const by = this.store.prepared();
    if (!by) return '';
    this.known();
    const { name, client, ai } = by;
    const key = !ai ? 'byPerson' : client ? 'byClient' : 'byAi';
    return this.transloco.translate(
      `draft.prepared.${name ? key : ai ? `${key}Only` : 'byNobody'}`,
      { name, client }
    );
  });
  notesText(n: number): string {
    return sayOf(this.transloco).text('draft.prepared.notes', { n }, n);
  }

  /** What became of it, and where to go on. */
  readonly closed = computed(() => {
    const closed = this.store.closed();
    if (!closed) return null;
    const at = closed.why === 'used' ? parseDfDate(closed.at) : null;
    return {
      why: closed.why,
      text:
        closed.why === 'used' && closed.by && at
          ? this.transloco.translate('draft.closed.usedBy', {
              name: closed.by,
              when: inText(at),
            })
          : this.transloco.translate(`draft.closed.${closed.why}Text`),
      sheet:
        closed.why === 'used' && closed.noted ? sheetDoor(closed.change) : null,
      door:
        closed.why === 'used'
          ? changesDoor()
          : closed.why === 'replaced'
            ? { ...draftDoor(), query: { id: closed.by } }
            : null,
    };
  });
  /** Stays until the page moves on: with the API it makes, the server is no
   *  longer empty. */
  private first = signal(false);
  readonly another = computed(() => !this.first() && this.empty() === false);
  private asks = signal(false);
  /** The API that a text is about, where it is known. */
  private near: string | null = null;
  readonly lines = signal<readonly ReadLine[]>([]);
  readonly connection = signal<ConnectionParts | null>(null);
  readonly asked = signal('');
  /** What was pasted did not survive a reload. */
  readonly lost = signal(false);
  /** It is as somebody left it earlier. */
  readonly back = signal(false);
  /** Another draft that waits. */
  readonly waits = signal<{
    who: string;
    query: Record<string, string>;
  } | null>(null);
  /** What this draft began with. */
  private address = '';
  private query?: ParamMap;
  /** Live or given up. */
  private finished = false;
  /** Words of the one line that nobody understood. */
  readonly unknown = signal<readonly string[]>([]);
  readonly naming = signal<number | null>(null);
  /** A draft that was kept could not be read. */
  readonly unread = signal(false);
  /** What was missing when "Make it live" was pressed. It goes as soon as
   *  it is there. */
  private told = signal<Missing | null>(null);
  readonly lacks = computed(() => {
    const told = this.told();
    return told && told === this.store.missing() ? told : null;
  });
  readonly nameAsked = computed(() =>
    ['name', 'nameAndTable'].includes(this.lacks() ?? '')
  );
  private known = toSignal(this.transloco.events$);

  readonly callers = this.store.callers;
  readonly several = computed(() => this.callers().length > 1);
  readonly press: Slot[] = ['who', 'what'];

  readonly heads = computed(() => {
    this.known();
    const say = sayOf(this.transloco);
    return this.callers().map(caller => ({
      caller,
      head: headOf(this.store, caller, say),
    }));
  });

  /** What is true of all of it together, in a line. */
  readonly sub = computed(() => {
    const say = sayOf(this.transloco);
    const t = (key: string, fill = {}, n?: number) =>
      say.text(`draft.sub.${key}`, fill, n);
    const callers = this.callers();
    if (!this.store.body()) return [];
    const out: string[] = [];
    const unlisted = [
      ...new Set(
        callers.flatMap(caller =>
          caller.touched.filter(api => everyUnlisted(this.store, caller, api))
        )
      ),
    ].map(api => this.labelOf(api));
    if (unlisted.length) out.push(t('unlisted', { api: say.list(unlisted) }));
    const tables = this.store.newTables();
    const coverage = this.store.coverage();
    if (tables.length && coverage === 'unseen') out.push(t('unseen'));
    if (tables.length && coverage === 'none') {
      const limited = this.store.rules.sheet()?.hidden;
      out.push(
        t(
          limited && limited.apis + limited.roles > 0 ? 'setting' : 'notCovered'
        )
      );
    }
    const kinds = this.heads()
      .map(({ head }) => head?.covered)
      .filter(Boolean);
    if (kinds.length) out.push(t('covered'));
    for (const caller of callers) {
      if (writesOnly(this.store, caller)) {
        out.push(t('noDelete', { who: caller.name }));
      }
    }
    for (const { like, name } of callers) {
      if (like) out.push(t('like', { who: name, like: like.name }));
    }
    // Only the server knows; one that does not say is not taken for a no.
    const others = this.store.check()?.others;
    if (others && !others.length && !this.along().length) {
      out.push(t('nobodyElse'));
    }
    return out;
  });

  /** Others whose rights change along. */
  readonly along = computed(() =>
    this.callers().flatMap(caller => {
      const names = this.store.sharing(caller);
      return names.length && apisIn(caller).length
        ? [{ caller, names: names.join(', '), own: !!caller.existing?.caller }]
        : [];
    })
  );

  /** What conditions and links need and nobody has decided about. */
  readonly needed = computed(() => {
    const say = sayOf(this.transloco);
    this.known();
    return this.store.needed().map(need => {
      const n = need.columns.length;
      return {
        need,
        text: neededText(need, say),
        give: say.text('draft.needed.give', { n }, n),
      };
    });
  });

  /** How many columns that are: said beside the press, which stays in view. */
  readonly neededColumns = computed(
    () =>
      new Set(
        this.needed().flatMap(({ need: { columns } }) =>
          columns.map(({ api, table, column }) =>
            [api, table, column].join('\n')
          )
        )
      ).size
  );

  /** Goes to what is said about them, and to its first press. */
  toNeeded(): void {
    const first = this.host.nativeElement.querySelector<HTMLElement>(
      '[data-testid="needed-stored"]'
    );
    first?.scrollIntoView?.({ block: 'center' });
    first?.focus({ preventScroll: true });
  }

  decide({ ref, columns }: Needed, way: Way): void {
    for (const { api, table, column } of columns) {
      this.store.choose(ref, api, table, [column], way);
    }
  }

  seeNeeded({ ref, columns: [first] }: Needed): void {
    this.grid?.openColumns(ref, first.api, first.table);
  }

  /** Who loses something that they have today. */
  readonly hit = computed(() => {
    const hit = this.store.check()?.hit ?? [];
    const callers = this.store.names().callers;
    const name = (id: string) => callers.find(one => one.id === id)?.name ?? id;
    // One line for what somebody loses, and one for each way in which only
    // the rows change.
    const lines = new Map<
      string,
      { caller: string; how: Hit; all: string[] }
    >();
    for (const { caller, service, table, component, loses, rows } of hit) {
      const what =
        table ??
        procedureIn(component) ??
        this.store.api(service)?.label ??
        service;
      const how: Hit =
        loses === '' ? (rows === 'other' ? 'otherRows' : 'fewerRows') : 'line';
      // Reading goes on: which verbs.
      const verbs =
        !loses || loses.includes('r')
          ? []
          : verbsIn(loses).map(verb =>
              this.transloco.translate(`draft.verb.${verb}`).toLowerCase()
            );
      const id = `${caller}\n${how}`;
      const line = lines.get(id) ?? { caller, how, all: [] };
      line.all.push(
        verbs.length
          ? this.transloco.translate('draft.hit.verbs', {
              verbs: sayOf(this.transloco).list(verbs),
              what,
            })
          : what
      );
      lines.set(id, line);
    }
    return [...lines.values()].map(({ caller, how, all }) => ({
      how,
      text: this.transloco.translate(`draft.hit.${how}`, {
        who: name(caller),
        what: [...new Set(all)].join(', '),
      }),
    }));
  });
  /** Nobody loses a table or a right: what is asked is about rows. */
  private hitOnly = computed<Hit>(() => {
    const how = this.hit().map(one => one.how);
    return how.includes('line')
      ? 'line'
      : how.includes('fewerRows')
        ? 'fewerRows'
        : 'otherRows';
  });

  /** Everybody else who gets something different, and what. */
  readonly others = computed(() =>
    (this.store.check()?.others ?? []).map(({ name, tables, columns }) => ({
      who: name,
      what: [
        ...new Set([
          ...tables.map(
            ({ service, table, component }) =>
              table ?? procedureIn(component) ?? service
          ),
          ...columns.map(({ table, column }) => `${table}.${column}`),
        ]),
      ].join(', '),
    }))
  );

  readonly sideShown = computed(() => {
    // Read here so that it follows the store before the panel is there.
    this.store.check();
    return (
      this.callers().length > 0 &&
      (this.store.newTables().length > 0 ||
        this.store.unclear().length > 0 ||
        this.callers().some(({ existing, moves }) => !existing && !moves))
    );
  });

  readonly makeKey = computed(() =>
    this.callers().length === 2
      ? 'draft.make.two'
      : this.several()
        ? 'draft.make.all'
        : 'draft.make.one'
  );

  /** Names to choose from under "like". */
  readonly models = computed(() => this.store.names().callers);

  constructor() {
    const starts = computed(
      () => !!this.empty() && this.wanted() !== 'wait' && !this.asks()
    );
    toObservable(starts)
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() => this.first.set(true));
    // An error stands above the bar at the foot, which can hide it.
    toObservable(this.store.error)
      .pipe(filter(Boolean), takeUntilDestroyed())
      .subscribe(() =>
        setTimeout(() =>
          this.host.nativeElement
            .querySelector('.before .wrong')
            ?.scrollIntoView?.({ block: 'nearest' })
        )
      );
  }

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(
        switchMap(query => this.begin(query)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  ngOnDestroy(): void {
    this.keep();
  }

  /** For whoever comes back to this address. */
  private keep(): void {
    const view = this.wanted();
    if (this.finished || (view !== 'draft' && view !== 'lines')) return;
    if (this.store.closed()) return;
    if (view === 'draft' && !this.store.begun()) {
      this.kept.drop(this.address);
      return;
    }
    this.kept.keep(this.address, {
      store: this.store.saved(),
      view,
      lines: this.lines(),
      unknown: this.unknown(),
      naming: this.naming(),
    });
  }

  private begin(query: ParamMap): Observable<unknown> {
    this.keep();
    this.finished = false;
    this.reset();
    this.query = query;
    this.address = addressIn(query);
    const id = query.get('id');
    const request = query.get('from') === 'request';
    const text = request ? this.handed.take('request') : null;
    // A new text begins anew; without one it goes on where it was left.
    const left = text === null ? this.kept.of(this.address) : null;
    this.kept.drop(this.address);
    this.back.set(!!left);
    this.waits.set(left ? null : this.waiting());
    this.lost.set(request && text === null && !left && !this.kept.lastPasted);
    this.first.set(false);
    this.near = query.get('api');
    // Whoever comes with a text or an API has something to draft with.
    this.asks.set(!!text || !!this.near || !!left || !!id);
    if (
      query.get('kind') === 'api' ||
      (request && !text && !left && this.kept.lastPasted === 'connection')
    ) {
      this.wanted.set('connect');
      return of(null);
    }
    const alone =
      !!this.near &&
      !text &&
      !left &&
      !id &&
      !['caller', 'like'].some(key => query.has(key));
    return knownNames(this.store.rules, this.injector, this.near, alone).pipe(
      switchMap(names =>
        text && !left
          ? withColumns(
              text,
              names,
              this.store.rules,
              this.injector,
              PATIENT_MS
            )
          : of(names)
      ),
      switchMap(names => {
        if (left) {
          this.goOn(left);
          return id ? this.store.stillOpen(id) : of(null);
        }
        if (id) return this.openPrepared(id);
        if (text) {
          // The line on top gives the focus back to the page.
          return this.beginWith(readText(text, names)).pipe(
            tap(() => setTimeout(() => this.top()))
          );
        }
        const caller = query.get('caller');
        const like = query.get('like');
        const agent = query.get('kind') === 'agent';
        const start$: Observable<DraftCaller> = caller
          ? this.store.startWith(caller)
          : like
            ? this.store.startLike(like, '', agent)
            : of(this.store.startNew('', agent));
        return start$.pipe(
          tap(one => {
            const api = query.get('api');
            const table = query.get('table');
            const known = api ? this.store.api(api) : null;
            if (known) {
              if (table || known.kind === 'whole') {
                // What it may do besides stays as it is.
                const rest = gets(one.access[known.name], table).filter(
                  verb => verb !== 'read'
                );
                this.store.setVerbs(
                  one.ref,
                  known.name,
                  table,
                  query.get('take') === 'read' ? rest : ['read', ...rest]
                );
              } else if (!one.existing) {
                this.store.setEvery(one.ref, known.name, null);
              }
            }
            this.wanted.set('draft');
            if (!one.name) this.naming.set(one.ref);
          })
        );
      })
    );
  }

  private openPrepared(id: string): Observable<unknown> {
    this.unread.set(false);
    return this.store.openKept(id).pipe(
      tap(() => {
        this.wanted.set('draft');
        setTimeout(() => this.top());
      }),
      catchError(() => {
        this.unread.set(true);
        return of(null);
      })
    );
  }

  private goOn({ store, view, lines, unknown, naming }: KeptDraft): void {
    this.store.restore(store);
    this.lines.set(lines);
    this.unknown.set(unknown);
    this.naming.set(naming);
    this.wanted.set(view);
  }

  private waiting(): ReturnType<typeof this.waits> {
    const other = this.kept.other(this.address);
    const who = other?.draft.store.callers
      .map(({ name }) => name.trim())
      .filter(Boolean);
    return other && who?.length
      ? {
          who: sayOf(this.transloco).list(who),
          query: this.router.parseUrl(`/?${other.address}`).queryParams,
        }
      : null;
  }

  /** The same address with nothing in it yet. */
  beginAgain(): void {
    this.wanted.set('wait');
    if (!this.query) return;
    this.begin(this.query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  /** The line on top covers a password, so the text goes there again. */
  pasteAgain(): void {
    this.line.open();
  }

  readonly draftPath = draftDoor().path;

  private beginWith(lines: ReadLine[]): Observable<unknown> {
    const [line] = lines;
    this.kept.notePasted(
      lines.length === 1 && line.connection ? 'connection' : 'rule'
    );
    if (lines.length > 1) {
      this.lines.set(lines);
      this.wanted.set('lines');
      return of(null);
    }
    if (line?.connection) {
      this.connection.set(line.connection);
      this.asked.set(line.words.map(({ text: word }) => word).join(' '));
      this.wanted.set('connect');
      return of(null);
    }
    if (line && !['rule', 'vague', 'unknown'].includes(line.kind)) {
      this.lines.set(lines);
      this.wanted.set('lines');
      return of(null);
    }
    return this.draftOf(lines);
  }

  private draftOf(lines: readonly ReadLine[]): Observable<unknown> {
    const asks = lines.flatMap(line => line.asks);
    this.unknown.set(
      lines.flatMap(({ unknown, perhaps = [] }) => [...unknown, ...perhaps])
    );
    if (!asks.length) {
      const one = this.store.startNew(
        lines.length === 1 ? (lines[0].vague?.who ?? '') : ''
      );
      const { limit, also } = (lines.length === 1 && lines[0].vague) || {};
      if (limit) this.store.setLimit(one.ref, limit);
      if (also) this.store.setMoreLimits(one.ref, also);
      this.naming.set(one.ref);
      this.wanted.set('draft');
      this.letChoose(one.ref, lines);
      return of(null);
    }
    return this.store.take(asks, this.near).pipe(
      tap(() => {
        this.unknown.update(all => [...all, ...this.store.notFound()]);
        this.wanted.set('draft');
        const rows = this.store.rowsAsked();
        if (rows?.api && rows.table) this.openRows(rows);
        else if (this.unknown().length) this.openFirst();
      })
    );
  }

  /** The tables to choose from, where a text says too little. */
  private letChoose(ref: number, lines: readonly ReadLine[]): void {
    const vague = lines.flatMap(line => line.vague ?? []);
    const all = this.store.rules.book()?.apis ?? [];
    const named = new Set([
      ...vague.flatMap(({ apis }) => apis),
      ...(this.near ? [this.near] : []),
      ...(all.length === 1 ? [all[0].name] : []),
    ]);
    const apis = all.filter(
      ({ name, kind }) => kind === 'tables' && named.has(name)
    );
    for (const { name } of apis) this.store.setEvery(ref, name, null);
    this.store.loosen(
      ref,
      apis.length === 1 ? apis[0].name : null,
      vague.flatMap(({ rows }) => rows)
    );
    setTimeout(() => apis.forEach(({ name }) => this.grid?.openAll(name)));
  }

  private openRows({ ref, api, table }: Place): void {
    setTimeout(() => {
      if (api && table) this.grid?.openRows(ref, api, table);
      else {
        this.host.nativeElement
          .querySelector<HTMLElement>('[data-testid=draft-loose] button')
          ?.focus();
      }
    });
  }

  /** What was not understood may have been about a column: the list of the
   *  first table stands open, where each can be chosen. */
  private openFirst(): void {
    const [caller] = this.callers();
    if (!caller) return;
    const [first] = apisOf(caller).flatMap(api =>
      tablesOf(caller.access[api], this.store.tables(api), 'read').map(
        table => ({ ref: caller.ref, api, table })
      )
    );
    if (first)
      setTimeout(() =>
        this.grid?.openColumns(first.ref, first.api, first.table)
      );
  }

  private reset(): void {
    this.wanted.set('wait');
    this.store.restore();
    this.lines.set([]);
    this.connection.set(null);
    this.asked.set('');
    this.unknown.set([]);
    this.naming.set(null);
    this.told.set(null);
    this.notesOpen.set(false);
    this.unread.set(false);
  }

  choose(lines: readonly ReadLine[]): void {
    this.draftOf(lines)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.top());
  }

  openLine(line: ReadLine): void {
    if (line.connection) {
      this.connection.set(line.connection);
      this.asked.set(line.words.map(({ text }) => text).join(' '));
      this.wanted.set('connect');
    } else if (line.network) {
      this.handed.give('network', line.network);
      const { path, query } = networkDoor(line.network.type);
      void this.router.navigate([path], { queryParams: query });
    } else this.choose([line]);
  }

  /** Back to the lines that are not done yet. */
  backToLines(): void {
    this.store.callers.set([]);
    this.store.unclear.set([]);
    this.wanted.set('lines');
  }

  pressed(slot: Slot, ref: number): void {
    if (slot === 'who') {
      this.naming.set(ref);
      setTimeout(() =>
        this.host.nativeElement
          .querySelector<HTMLInputElement>('[data-testid=draft-name]')
          ?.focus()
      );
    } else this.grid?.focusFirst();
  }

  /** Begins again as a copy of somebody. */
  makeLike(caller: DraftCaller, id: string): void {
    this.store.drop(caller.ref);
    const start$ = id
      ? this.store.startLike(id, caller.name, caller.kind === 'agent')
      : of(this.store.startNew(caller.name, caller.kind === 'agent'));
    start$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(one => this.naming.set(one.ref));
  }

  make(): void {
    if (this.store.busy()) return;
    const missing = this.store.missing();
    this.told.set(missing);
    if (missing) {
      this.leadTo(missing);
      return;
    }
    const hit = this.hit();
    if (!hit.length) {
      this.save();
      return;
    }
    const how = this.hitOnly();
    const onlyRows = how !== 'line';
    // Something is taken from somebody who has it now: the yes to that stands
    // in a dialog, away from the first press. The second half of a double
    // click lands beside it and must not close it unread.
    const asked = this.dialog.open<
      DfConfirmDialogComponent,
      ConfirmDialogOptions,
      boolean
    >(DfConfirmDialogComponent, {
      disableClose: true,
      data: {
        title: onlyRows ? `draft.hit.ask.${how}` : 'draft.hit.title',
        message: 'draft.hit.text',
        params: {
          who: hit
            .slice(0, NAMED_HIT)
            .map(({ text }) => text)
            .join(' '),
          more:
            hit.length > NAMED_HIT
              ? this.transloco.translate('draft.hit.more', {
                  n: hit.length - NAMED_HIT,
                })
              : '',
        },
        confirm: onlyRows ? 'draft.make.one' : 'draft.make.anyway',
        destructive: !onlyRows,
      },
    });
    setTimeout(() => (asked.disableClose = false), DOUBLE_CLICK);
    asked
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(yes => yes && this.store.ready() && this.save());
  }

  /** To the place where the missing thing is said. */
  private leadTo(missing: Missing): void {
    const focus = (selector: string) =>
      setTimeout(() =>
        this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus()
      );
    if (missing === 'name' || missing === 'nameAndTable') {
      const one = this.callers().find(({ name }) => !name.trim());
      if (one) this.pressed('who', one.ref);
    } else if (missing === 'taken') {
      const ref = this.store.problem()?.ref;
      if (ref !== undefined) this.pressed('who', ref);
    } else if (missing === 'table' || missing === 'change') {
      this.grid?.focusFirst();
    } else if (missing === 'noTools') {
      focus('[data-testid=draft-no-tools-out]');
    } else if (missing === 'rows') {
      const place = this.store.rowsAsked();
      if (place) this.openRows(place);
    } else if (missing === 'why') {
      const place = this.store.noReason();
      if (place) this.grid?.openColumns(place.ref, place.api, place.table);
      focus('[data-testid=columns-why]');
    } else if (missing === 'unclear') focus('.unclear button');
    else if (missing !== 'wait') focus('.before .act');
  }

  private save(): void {
    // Written down before it is live: after it the draft is nothing new.
    const notes = withPrepared(
      sheetNotes(this.store, sayOf(this.transloco), [
        ...this.hit().map(({ text }) => text),
        ...this.others().map(one =>
          this.transloco.translate('rules.columns.other', one)
        ),
      ]),
      this.store.prepared()?.notes ?? []
    );
    this.store
      .save(notes)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(saved => this.goLive(saved, notes));
  }

  private goLive(saved: Saved, notes: readonly SheetNote[]): void {
    this.done();
    const by = this.store.prepared();
    this.sheets.hold({
      change: saved.changeId,
      name: this.callers()
        .map(({ name }) => name.trim())
        .join(', '),
      at: new Date(),
      by: '',
      notes,
      prepared: by && { name: by.name, client: by.client, ai: by.ai },
      undone: null,
      kept: saved.notesKept,
    });
    const keyOf = ({ existing, moves, ref }: DraftCaller): number | null => {
      if (moves) return moves;
      const made = saved.made.find(one => one.ref === ref)?.key;
      const [kind, id] = (existing?.caller ?? '').split(':');
      return made ?? (kind === 'key' ? Number(id) : null);
    };
    const keys = this.callers().flatMap(caller => {
      if (!saved.made.some(({ ref }) => ref === caller.ref)) return [];
      const key = keyOf(caller);
      return key ? [key] : [];
    });
    this.notes.begin({
      saved,
      keys,
      asked: this.store.decider().name.trim(),
      receiver: this.store.receiver(),
    });
    const [first, ...also] = keys;
    if (!first) {
      const [{ existing }] = this.callers();
      const role = existing && !existing.caller && this.callers()[0].name;
      if (role) {
        this.snackbar.openSnackBar(
          this.transloco.translate('draft.liveNoKey', { role }),
          'success'
        );
      }
      const { path, query } = rulesDoor({
        caller: existing ? `role:${existing.role}` : null,
      });
      void this.router.navigate([path], { queryParams: query });
      return;
    }
    void this.router.navigate(['/home/live', first], {
      queryParams: {
        ...(saved.changeId && { change: saved.changeId }),
        ...(also.length && { also: also.join('.') }),
      },
      // Back leads to where the draft was asked for, not to an empty one.
      replaceUrl: true,
    });
  }

  discard(): void {
    this.done();
    void this.router.navigate(['/home']);
  }

  /** Nothing of it waits for anybody. */
  private done(): void {
    this.finished = true;
    this.kept.drop(this.address);
  }

  private top(): void {
    this.host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
    window.scrollTo?.({ top: 0 });
  }

  byRef = (_: number, one: { caller: DraftCaller }) => one.caller.ref;
  byIndex = (index: number) => index;

  labelOf(api: string): string {
    return this.store.api(api)?.label ?? api;
  }
}
