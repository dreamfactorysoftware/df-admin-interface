import { NgIf, NgSwitch, NgSwitchCase } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  ViewContainerRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DF_DIALOG } from '../shared/constants/dialog';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  concatMap,
  finalize,
  forkJoin,
  from,
  map,
  of,
  shareReplay,
  switchMap,
} from 'rxjs';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { saveRawAsFile } from 'src/app/shared/utilities/file';
import {
  NoteTarget,
  SemanticDraftReport,
  SemanticEntry,
  SemanticImportReport,
  SemanticKind,
  PlannedTools,
  SemanticMcpServer,
  SemanticOverviewRow,
  SemanticSeedReport,
  SemanticValidateResult,
  Translate,
  exposesService,
  listed,
  othersOf,
  serverMessage,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import {
  SemanticEntryView,
  compareViews,
  entryView,
} from './semantic-entry-view';
import {
  DfSemanticAddComponent,
  SemanticAddWay,
} from './df-semantic-add.component';
import {
  SemanticConfirmData,
  confirmSemantic,
} from './df-semantic-confirm-dialog.component';
import {
  DfSemanticDraftDialogComponent,
  SemanticDraftDialogData,
} from './df-semantic-draft-dialog.component';
import {
  DfSemanticEntryDialogComponent,
  SemanticEntryDialogData,
} from './df-semantic-entry-dialog.component';
import { DfSemanticGapsComponent } from './df-semantic-gaps.component';
import { SemanticProblem } from './df-semantic-entry.component';
import {
  DfSemanticImportDialogComponent,
  SemanticImportDialogData,
} from './df-semantic-import-dialog.component';
import {
  DfSemanticListComponent,
  SemanticEntryAction,
} from './df-semantic-list.component';
import {
  DfSemanticPreviewDialogComponent,
  SemanticPreviewDialogData,
} from './df-semantic-preview-dialog.component';
import { DfSemanticReachComponent } from './df-semantic-reach.component';
import { DfSemanticSwitchesComponent } from './df-semantic-switches.component';

/**
 * - missing: df-semantic is not installed.
 * - notFound: it is, but there is no such database.
 */
type PageState =
  | 'loading'
  | 'ready'
  | 'error'
  | 'forbidden'
  | 'missing'
  | 'notFound';

/** How long an entry stays marked as just arrived. */
const FRESH_MS = 2000;

/**
 * The semantic catalog of one database, as its two sides: what still waits
 * for review, and what AI agents receive. Approving an entry moves it across.
 */
@Component({
  selector: 'df-semantic-catalog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-semantic-catalog.component.html',
  styleUrls: ['./df-semantic-catalog.component.scss'],
  imports: [
    NgIf,
    NgSwitch,
    NgSwitchCase,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfSkeletonComponent,
    DfSemanticAddComponent,
    DfSemanticGapsComponent,
    DfSemanticListComponent,
    DfSemanticReachComponent,
    DfSemanticSwitchesComponent,
  ],
})
export class DfSemanticCatalogComponent {
  private api = inject(SemanticCatalogApiService);
  private cdr = inject(ChangeDetectorRef);
  private dialog = inject(MatDialog);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private viewContainerRef = inject(ViewContainerRef);

  readonly service = signal('');
  readonly state = signal<PageState>('loading');
  readonly loadError = signal('');
  readonly entries = signal<SemanticEntry[]>([]);
  readonly query = signal('');

  /** null: this user cannot list MCP servers, so nothing is claimed about them. */
  private readonly servers = signal<SemanticMcpServer[] | null>(null);
  /** What the column comments would add; null = not known. */
  readonly comments = signal<number | null>(null);
  /** The column comments are being turned into drafts. */
  readonly seeding = signal(false);

  readonly busy = signal<ReadonlySet<number>>(new Set());
  readonly problems = signal<Readonly<Record<number, SemanticProblem>>>({});
  readonly fresh = signal<ReadonlySet<number>>(new Set());
  /** Page actions in progress (schema check, export, loading the tables). */
  readonly working = signal(0);
  /** Approve-all, while it runs. */
  readonly bulk = signal<{ done: number; total: number } | null>(null);

  private loadSub = Subscription.EMPTY;
  private refreshSub = Subscription.EMPTY;
  private countSub = Subscription.EMPTY;
  private tablesSub = Subscription.EMPTY;
  private overview$: Observable<SemanticOverviewRow[]> = of([]);
  private bulkSub = Subscription.EMPTY;
  private bulkStopped = false;
  private destroyed = false;
  /** Counts changes to the entries, to tell a list read before one of them. */
  private edits = 0;

  /** Table names, kept once loaded; a failed load is retried next time. */
  private tables: string[] | null = null;
  /** Set from the click that opens a dialog until that dialog closes. */
  private dialogBusy = false;

  /** Row texts are translated, so they are rebuilt when translations arrive. */
  private readonly words = toSignal(
    this.transloco.events$.pipe(map(() => ({}))),
    { initialValue: {} }
  );
  private readonly cache = computed(() => {
    this.words();
    return new WeakMap<SemanticEntry, SemanticEntryView>();
  });

  private readonly views = computed(() => {
    const cache = this.cache();
    return this.entries()
      .map(e => {
        let view = cache.get(e);
        if (!view) cache.set(e, (view = entryView(e, this.t)));
        return view;
      })
      .sort(compareViews);
  });
  /** In the order they are listed: what is out of date first. */
  readonly drafts = computed(() => [
    ...this.views().filter(v => v.entry.status === 'stale'),
    ...this.views().filter(v => v.entry.status === 'draft'),
  ]);
  readonly approved = computed(() =>
    this.views().filter(v => v.entry.status === 'approved')
  );
  readonly approvedEntries = computed(() => this.approved().map(v => v.entry));

  readonly needle = computed(() => this.query().trim().toLowerCase());
  readonly draftsShown = computed(() => this.matching(this.drafts()));
  readonly approvedShown = computed(() => this.matching(this.approved()));

  /** The running MCP servers that serve this database. */
  readonly serving = computed(
    () =>
      this.servers()?.filter(
        s => s.isActive && exposesService(s, this.service())
      ) ?? null
  );
  /** Whether agents are sent this catalog; null when that is unknown. */
  readonly sending = computed(
    () => this.serving()?.some(s => s.semanticCatalog) ?? null
  );
  readonly agentsTitle = computed(() =>
    !this.approved().length
      ? 'page.agentsNone'
      : this.sending() === null
        ? 'page.approved'
        : this.sending()
          ? 'page.agentsOn'
          : 'page.agentsOff'
  );
  /** Nothing to review still says so; a new catalog starts with its columns. */
  readonly draftsTitle = computed(() =>
    this.drafts().length
      ? 'page.drafts'
      : this.entries().length
        ? 'page.draftsEmpty'
        : 'page.start'
  );

  /** Whether reading this database costs money; undefined until it is known. */
  readonly costs = signal<boolean | undefined>(undefined);
  readonly label = signal('');
  private paid = inject(DfPaidReadsService);

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.loadSub.unsubscribe();
      this.refreshSub.unsubscribe();
      this.countSub.unsubscribe();
      this.tablesSub.unsubscribe();
      this.bulkSub.unsubscribe();
    });
    // Another database on the same route reuses this component.
    this.route.paramMap
      .pipe(
        map(params => params.get('service') ?? ''),
        takeUntilDestroyed()
      )
      .subscribe(service => this.open(service));
  }

  private matching(views: SemanticEntryView[]): SemanticEntryView[] {
    const needle = this.needle();
    return needle ? views.filter(v => v.haystack.includes(needle)) : views;
  }

  // ----- loading -----

  private open(service: string) {
    this.loadSub.unsubscribe();
    this.refreshSub.unsubscribe();
    this.bulkSub.unsubscribe();
    this.bulk.set(null);
    // A dialog that waited for the tables of the last database never opens.
    this.tablesSub.unsubscribe();
    this.tables = null;
    this.dialogBusy = false;
    this.askedOnce = false;
    this.seeding.set(false);
    this.service.set(service);
    this.state.set('loading');
    this.entries.set([]);
    this.servers.set(null);
    this.forgetComments();
    this.query.set('');
    this.busy.set(new Set());
    this.problems.set({});
    this.fresh.set(new Set());

    this.costs.set(undefined);
    const overview$ = this.api.overview().pipe(shareReplay(1));
    this.overview$ = overview$;
    this.loadSub = new Subscription();
    this.loadSub.add(
      forkJoin([this.api.list(service), this.api.mcpServers()]).subscribe({
        next: ([entries, servers]) => {
          this.entries.set(entries);
          const cameFrom = this.cameFrom();
          const before = ({ id }: SemanticMcpServer) => Number(id === cameFrom);
          // The one somebody came from leads, then those that send; they keep
          // that place when switched.
          this.servers.set(
            servers &&
              [...servers].sort(
                (a, b) =>
                  before(b) - before(a) ||
                  Number(b.semanticCatalog) - Number(a.semanticCatalog) ||
                  a.label.localeCompare(b.label)
              )
          );
          this.state.set('ready');
          if (!entries.length) this.countComments();
        },
        error: err => this.loadFailed(err, overview$),
      })
    );
    this.loadSub.add(
      overview$.subscribe({
        next: rows => {
          const row = this.find(rows);
          this.label.set(row?.label || service);
          this.costs.set(
            row?.type ? costsPerUse({ type: row.type }) : undefined
          );
          this.snackbar.setPageLabel(this.router.url, this.label());
          if (this.state() === 'ready' && !this.entries().length) {
            this.countComments();
          }
        },
        // Without it the page is titled by the name in its address.
        error: () => undefined,
      })
    );
  }

  /** The server whose page led here. */
  private cameFrom(): number {
    return Number(this.route.snapshot?.queryParamMap?.get('server') ?? 0);
  }

  retry() {
    this.open(this.service());
  }

  private find(rows: SemanticOverviewRow[]) {
    const name = this.service().toLowerCase();
    return rows.find(r => r.service.toLowerCase() === name);
  }

  /**
   * "No such database" and "no such feature" are both a 404 here; the list of
   * databases tells them apart. A service that is not a database is a 400.
   */
  private loadFailed(err: any, overview$: Observable<SemanticOverviewRow[]>) {
    const failed = (e: any) => {
      this.loadError.set(serverMessage(e, this.t));
      this.state.set('error');
    };
    if (err?.status === 403) {
      this.state.set('forbidden');
      return;
    }
    if (err?.status !== 404 && err?.status !== 400) {
      failed(err);
      return;
    }
    this.loadSub.add(
      overview$.subscribe({
        next: rows =>
          this.find(rows) ? failed(err) : this.state.set('notFound'),
        error: e => {
          if (e?.status === 404) this.state.set('missing');
          else if (e?.status === 403) this.state.set('forbidden');
          else failed(e);
        },
      })
    );
  }

  /** Read the list again behind what is on screen, marking what is new. */
  private refresh() {
    this.refreshSub.unsubscribe();
    this.forgetComments();
    const known = new Set(this.entries().map(e => e.id));
    const edits = this.edits;
    this.refreshSub = this.api.list(this.service()).subscribe({
      next: rows => {
        // An entry changed since: this list may predate that.
        if (edits !== this.edits) {
          this.refresh();
          return;
        }
        this.change(() => {
          this.entries.set(rows);
          this.markFresh(rows.filter(r => !known.has(r.id)).map(r => r.id));
        });
      },
      error: err => this.toastError(err),
    });
  }

  /** How many drafts "Use column comments" would give right now. */
  private countComments() {
    this.forgetComments();
    // Looking for comments reads the whole schema.
    if (this.costs() !== false && !this.paid.isAgreed(this.service())) return;
    this.countSub = this.api
      .seedDryRun(this.service())
      .pipe(catchError(() => EMPTY))
      .subscribe(r => this.comments.set(r.entries.length));
  }

  /** The count no longer holds once entries were added. */
  private forgetComments() {
    this.countSub.unsubscribe();
    this.comments.set(null);
  }

  openIndex() {
    this.router.navigate([`/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`]);
  }

  // ----- what changes on screen -----

  /**
   * Apply a change to the lists. When it takes away the control that had
   * focus, the same control of the next entry gets it, else the heading of
   * that side: approving is done one after another.
   */
  private change(apply: () => void, id?: number) {
    const root = this.host.nativeElement;
    const row =
      id === undefined ? null : root.querySelector(`[data-entry="${id}"]`);
    const side =
      (row ?? document.activeElement)?.closest<HTMLElement>('.side') ?? null;
    const control = side?.querySelector('.entry__approve')
      ? '.entry__approve'
      : '.entry__more';
    const controls = () =>
      Array.from(side?.querySelectorAll<HTMLElement>(control) ?? []);
    const at = row ? controls().findIndex(c => row.contains(c)) : -1;

    apply();
    this.cdr.detectChanges();

    if (!side || !this.focusLost()) return;
    const left = controls();
    (
      left[Math.min(at, left.length - 1)] ??
      side.querySelector<HTMLElement>('h2')
    )?.focus();
  }

  /**
   * Put a saved entry in the list. Only the editor adds one; a late result
   * for an entry deleted meanwhile does not bring it back.
   */
  private put(entry: SemanticEntry, add = false) {
    const rows = this.entries();
    const old = rows.find(r => r.id === entry.id);
    if (!old && !add) return;
    this.edits++;
    if (!old) this.forgetComments();
    this.entries.set(
      old ? rows.map(r => (r === old ? entry : r)) : [...rows, entry]
    );
    const crossed = (e: SemanticEntry) => e.status === 'approved';
    if (!old || crossed(old) !== crossed(entry)) this.markFresh([entry.id]);
  }

  private markFresh(ids: number[]) {
    if (!ids.length) return;
    this.fresh.set(new Set([...this.fresh(), ...ids]));
    setTimeout(() => {
      const left = new Set(this.fresh());
      ids.forEach(id => left.delete(id));
      this.fresh.set(left);
    }, FRESH_MS);
  }

  private setBusy(id: number, on: boolean) {
    const next = new Set(this.busy());
    if (on) next.add(id);
    else next.delete(id);
    this.busy.set(next);
  }

  private setProblem(id: number, text: string | null, quiet = false) {
    const next = { ...this.problems() };
    if (text) next[id] = { text, quiet };
    else delete next[id];
    this.problems.set(next);
  }

  private toast(
    type: 'success' | 'warning',
    key: string,
    params?: Record<string, unknown>
  ) {
    this.snackbar.openSnackBar(this.t(`toast.${key}`, params), type);
  }

  private toastError(err: unknown) {
    this.snackbar.openSnackBar(serverMessage(err, this.t), 'error');
  }

  /** Show the progress line until `req` is done. */
  private work<T>(req: Observable<T>): Observable<T> {
    this.working.set(this.working() + 1);
    return req.pipe(finalize(() => this.working.set(this.working() - 1)));
  }

  /** The answer came after the page moved on to another database, or closed. */
  private gone(service: string) {
    return this.destroyed || service !== this.service();
  }

  // ----- one dialog at a time -----

  /**
   * A double click (or a click while the table list loads) would otherwise
   * stack two. Returns false when one is already up.
   */
  private claimDialog(): boolean {
    if (this.dialogBusy || this.dialog.openDialogs.length) return false;
    this.dialogBusy = true;
    return true;
  }

  /**
   * The button of the menu that is open. Ask on the click on its item: the
   * menu closes right after, and the item is gone with it.
   */
  private openMenu() {
    return this.host.nativeElement.querySelector<HTMLElement>(
      '[aria-haspopup="menu"][aria-expanded="true"]'
    );
  }

  /**
   * What gets the focus back when a dialog closes. The dialog takes an
   * element too; only its type does not say so.
   */
  private opener(): boolean {
    return (this.openMenu() ?? true) as boolean;
  }

  private confirm(data: SemanticConfirmData, then: () => void) {
    if (!this.claimDialog()) return;
    const menu = this.openMenu();
    confirmSemantic(this.dialog, this.viewContainerRef, data).subscribe(ok => {
      this.dialogBusy = false;
      if (this.focusLost()) menu?.focus();
      if (ok) then();
    });
  }

  /** null tables = the list could not be loaded; not kept, so it is retried. */
  private withTables(open: (tables: string[] | null) => void) {
    if (this.tables) {
      open(this.tables);
      return;
    }
    const service = this.service();
    // Its kind can still be on the way. The names can be typed as well.
    const read$ = this.overview$.pipe(
      catchError(() => of([])),
      switchMap(() =>
        this.costs() === false || this.paid.isAgreed(service)
          ? this.api.tables(service)
          : of(null)
      )
    );
    this.tablesSub = this.work(read$).subscribe(tables => {
      this.tables = tables;
      open(tables);
    });
  }

  // ----- adding -----

  add(way: SemanticAddWay) {
    if (way === 'ai') this.openDraft();
    else if (way === 'comments') this.seed();
    else if (way === 'import') this.openImport();
    else this.openEditor(way);
  }

  openEditor(kind: SemanticKind, entry?: SemanticEntry, target?: NoteTarget) {
    if (!this.claimDialog()) return;
    const service = this.service();
    const restoreFocus = this.opener();
    this.withTables(tables => {
      const data: SemanticEntryDialogData = {
        service,
        kind,
        entry,
        target,
        tables,
      };
      this.dialog
        .open<
          DfSemanticEntryDialogComponent,
          SemanticEntryDialogData,
          SemanticEntry
        >(DfSemanticEntryDialogComponent, {
          data,
          ...DF_DIALOG.middle,
          autoFocus: 'first-tabbable',
          restoreFocus,
          viewContainerRef: this.viewContainerRef,
        })
        .afterClosed()
        .subscribe(saved => {
          this.dialogBusy = false;
          // The same object back: nothing was stored, and the row may be newer.
          if (saved && saved !== entry && !this.gone(service)) {
            this.edited(saved, entry);
          }
        });
    });
  }

  private edited(saved: SemanticEntry, before?: SemanticEntry) {
    this.put(saved, true);
    this.setProblem(saved.id, null);
    // It may have crossed the line: say so, and follow it with the focus the
    // dialog could not give back.
    const name = saved.name;
    if (saved.status === 'approved' && before?.status !== 'approved') {
      this.toast('success', 'approved', { name });
    } else if (saved.status !== 'approved' && before?.status === 'approved') {
      this.toast('success', 'toDrafts', { name });
    }
    this.refocus(`[data-entry="${saved.id}"] .entry__name`);
    if (
      saved.status === 'approved' &&
      before?.status !== 'approved' &&
      this.asksToSend()
    ) {
      this.askToSend(
        this.t('approve.done', { name }),
        this.t('approve.send'),
        send => {
          this.askedOnce = true;
          this.sendTo(send);
        }
      );
    }
  }

  /** The first one asks who gets it; after that it is known. */
  private asksToSend(): boolean {
    return this.sending() === false && !!this.off().length && !this.askedOnce;
  }

  private focusLost() {
    const active = document.activeElement;
    return !active || active === document.body;
  }

  /** The control that had focus is gone: move on, unless the user did. */
  private refocus(selector: string) {
    this.cdr.detectChanges();
    if (!this.focusLost()) return;
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }

  private seed() {
    if (this.seeding()) return;
    const service = this.service();
    this.seeding.set(true);
    this.work(this.api.seed(service)).subscribe({
      next: (r: SemanticSeedReport) => {
        if (this.gone(service)) return;
        this.seeding.set(false);
        const failed = r.failed ?? [];
        if (failed.length) {
          this.toast('warning', 'seededSome', {
            created: r.created,
            failed: failed.length,
            reasons: failed
              .slice(0, 3)
              .map(f => `${f.name}: ${f.reason}`)
              .join('; '),
          });
        } else if (r.created) {
          this.toast('success', 'seeded', { created: r.created });
        } else {
          this.toast('warning', r.candidates ? 'seededBefore' : 'seededNone', {
            count: r.candidates,
          });
        }
        if (r.created) this.refresh();
      },
      error: err => {
        if (!this.gone(service)) this.seeding.set(false);
        this.toastError(err);
      },
    });
  }

  private openDraft() {
    if (!this.claimDialog()) return;
    const restoreFocus = this.opener();
    this.withTables(tables => {
      const data: SemanticDraftDialogData = { service: this.service(), tables };
      const ref = this.dialog.open<
        DfSemanticDraftDialogComponent,
        SemanticDraftDialogData,
        SemanticDraftReport
      >(DfSemanticDraftDialogComponent, {
        data,
        ...DF_DIALOG.middle,
        restoreFocus,
        viewContainerRef: this.viewContainerRef,
      });
      // Escape and the backdrop close without a result; the report still counts.
      ref.beforeClosed().subscribe(result => {
        this.dialogBusy = false;
        if (this.gone(data.service)) return;
        const draft = ref.componentInstance;
        const r = result ?? draft?.report;
        // The server may have stored drafts of a request given up on.
        if (r?.created || draft?.abandoned) this.refresh();
        if (!r) return;
        const rejected = r.rejected.length + (r.failed?.length ?? 0);
        if (rejected || !r.created) {
          this.toast('warning', 'drafted', { created: r.created, rejected });
        } else {
          this.toast('success', 'seeded', { created: r.created });
        }
      });
    });
  }

  private openImport() {
    if (!this.claimDialog()) return;
    const data: SemanticImportDialogData = { service: this.service() };
    const ref = this.dialog.open<
      DfSemanticImportDialogComponent,
      SemanticImportDialogData,
      SemanticImportReport
    >(DfSemanticImportDialogComponent, {
      data,
      ...DF_DIALOG.middle,
      restoreFocus: this.opener(),
      viewContainerRef: this.viewContainerRef,
    });
    ref.beforeClosed().subscribe(result => {
      this.dialogBusy = false;
      const r = result ?? ref.componentInstance?.report;
      if (!r || this.gone(data.service)) return;
      const parts: Array<[string, number]> = [
        ['created', r.created],
        ['updated', r.updated],
        ['unchanged', r.unchanged],
        ['approved', r.approved],
        ['failed', r.failed.length],
      ];
      this.snackbar.openSnackBar(
        parts
          .filter(([, count]) => count)
          .map(([key, count]) => this.t(`toast.imported.${key}`, { count }))
          .join(', ') || this.t('toast.importedNone'),
        r.failed.length ? 'warning' : 'success'
      );
      if (r.created || r.updated || r.approved) this.refresh();
    });
  }

  // ----- one entry -----

  act(type: SemanticEntryAction, { entry }: SemanticEntryView) {
    const service = this.service();
    if (this.busy().has(entry.id)) return;
    switch (type) {
      case 'edit':
        this.openEditor(entry.kind, entry);
        return;
      case 'approve':
        if (this.asksToSend()) {
          this.askToSend(
            this.t('approve.title', { name: entry.name }),
            this.t('approve.confirm'),
            send => {
              this.askedOnce = true;
              this.approve(entry, send);
            }
          );
        } else this.askForTools(entry);
        return;
      case 'toDrafts':
        this.run(entry, this.api.unapprove(service, entry.id), 'toDrafts', e =>
          this.put(e)
        );
        return;
      case 'delete':
        this.confirm(
          {
            title: this.t('delete.title', { name: entry.name }),
            message: this.t(
              entry.status === 'approved' && this.sending() !== false
                ? 'delete.message'
                : 'delete.messageDraft'
            ),
            confirm: this.t('delete.confirm'),
            danger: true,
          },
          () =>
            this.run(
              entry,
              this.api.remove(service, entry.id),
              'deleted',
              () => {
                this.removed(entry.id);
                this.recount();
              }
            )
        );
    }
  }

  /** Somebody decided who gets the approved entries. */
  private askedOnce = false;
  /** Those that serve this database and do not send its catalog yet. */
  private readonly off = computed(
    () => this.serving()?.filter(s => !s.semanticCatalog) ?? []
  );

  private approve(
    entry: SemanticEntry,
    send: SemanticMcpServer[],
    addsTool = false
  ) {
    this.run(
      entry,
      this.api.approve(this.service(), entry.id),
      addsTool ? 'approvedTool' : this.sending() ? 'approvedFor' : 'approved',
      e => {
        this.put(e);
        this.sendTo(send);
      }
    );
  }

  /** A metric or a query can become a tool of its own, on servers that agents
   *  use already: that is said before. */
  private askForTools(entry: SemanticEntry) {
    const service = this.service();
    this.planned([entry]).subscribe(lines => {
      if (this.gone(service)) return;
      if (!lines) this.approve(entry, []);
      else {
        this.confirm(
          {
            title: this.t('approve.title', { name: entry.name }),
            message: lines,
            confirm: this.t('approve.confirm'),
          },
          () => this.approve(entry, [], true)
        );
      }
    });
  }

  /** "Data agent: 6 to 7 tools."; empty where no tool is added. */
  private planned(entries: SemanticEntry[]): Observable<string> {
    const ids = entries
      .filter(({ kind }) => kind === 'metric' || kind === 'query')
      .map(({ id }) => id);
    const servers = (this.serving() ?? []).filter(
      s => s.semanticCatalog && s.semanticTools
    );
    if (!ids.length || !servers.length) return of('');
    return forkJoin(
      servers.map(s => this.api.plannedTools(s, this.service(), ids))
    ).pipe(
      map(all =>
        all
          .filter((one): one is PlannedTools => !!one)
          .map(one => this.t('approve.tools', { ...one }))
          .join(' ')
      )
    );
  }

  private namesOf(names: string[]): string {
    return listed(names, this.t, this.transloco.getActiveLang());
  }

  private receivers(asTools = false): string {
    return this.namesOf(
      (this.serving() ?? [])
        .filter(s => s.semanticCatalog && (!asTools || s.semanticTools))
        .map(s => s.label)
    );
  }

  /** Asks before approving and names who gets it. Servers that do not send
   *  yet are turned on with it, unless somebody says no. */
  private askToSend(
    title: string,
    confirm: string,
    then: (send: SemanticMcpServer[]) => void,
    entries: SemanticEntry[] = []
  ) {
    const off = this.off();
    const service = this.service();
    const here = service.toLowerCase();
    const alone = off.every(s => s.exposes?.every(name => name === here));
    const rows$ = alone
      ? of([])
      : // Without the others, nobody could say what else would be sent.
        this.api.overview().pipe(catchError(() => of(null)));
    forkJoin([rows$, this.planned(entries)]).subscribe(([rows, tools]) => {
      if (this.gone(service)) return;
      const others = new Set(
        off.flatMap(s => (rows ? othersOf(s, service, rows) : []))
      );
      const names = this.namesOf(off.map(s => s.label));
      const data: SemanticConfirmData = {
        title,
        message:
          [
            this.serving()
              ? this.sending()
                ? this.t('approveAll.to', { servers: this.receivers() })
                : off.length
                  ? ''
                  : this.t('approveAll.nobody')
              : this.t('approveAll.message'),
            tools,
          ]
            .filter(Boolean)
            .join(' ') || undefined,
        confirm,
        ...(rows &&
          off.length && {
            also: {
              label: this.t('approveAll.send', { servers: names }),
              note: others.size
                ? this.t('switch.onAlso', {
                    server: names,
                    names: this.namesOf([...others]),
                  })
                : undefined,
              on: true,
            },
          }),
      };
      this.confirm(data, () => then(data.also?.on ? off : []));
    });
  }

  /** Agents get what is approved from these servers from now on. */
  private sendTo(servers: SemanticMcpServer[]) {
    if (!servers.length) return;
    const service = this.service();
    forkJoin(
      servers.map(server =>
        this.api.setSemanticCatalog(server.id, true).pipe(
          map(() => server),
          catchError(err => {
            this.toastError(err);
            return of(null);
          })
        )
      )
    ).subscribe(done => {
      const on = done.filter((s): s is SemanticMcpServer => !!s);
      if (!on.length || this.gone(service)) return;
      on.forEach(({ id }) => this.switched({ id, on: true }));
      // Beside the entries they get the tool that looks them up.
      const adds = on.filter(s => s.hasLookup).map(s => s.label);
      this.toast('success', adds.length ? 'sentToTool' : 'sentTo', {
        servers: this.namesOf(adds),
      });
    });
  }

  private run<T>(
    entry: SemanticEntry,
    req: Observable<T>,
    done: string,
    apply: (result: T) => void
  ) {
    const { id, name } = entry;
    const service = this.service();
    this.setBusy(id, true);
    req.subscribe({
      next: result => {
        if (this.gone(service)) return;
        this.change(() => {
          this.setBusy(id, false);
          this.setProblem(id, null);
          apply(result);
        }, id);
        this.toast('success', done, {
          name,
          servers: this.receivers(done === 'approvedTool'),
        });
      },
      error: err => {
        if (this.gone(service)) return;
        this.change(() => {
          this.setBusy(id, false);
          this.setProblem(id, serverMessage(err, this.t));
        }, id);
      },
    });
  }

  // ----- approve all -----

  approveAll() {
    if (this.bulk()) return;
    const waiting = this.drafts().map(v => v.entry);
    this.askToSend(
      this.t('approveAll.title', { count: waiting.length }),
      this.t('approveAll.confirm'),
      send => {
        this.askedOnce = true;
        this.runApproveAll(waiting, send);
      },
      waiting
    );
  }

  private runApproveAll(waiting: SemanticEntry[], send: SemanticMcpServer[]) {
    const service = this.service();
    this.runAll(
      waiting,
      id => this.api.approve(service, id),
      (_, entry) => this.put(entry),
      { all: 'approvedAll', some: 'approvedSome', stopped: 'approveStopped' },
      () => {
        if (this.approved().length) this.sendTo(send);
      }
    );
  }

  // ----- delete all -----

  /** Out-of-date entries stay: those were approved, and need a look. */
  readonly deletable = computed(() =>
    this.drafts()
      .map(v => v.entry)
      .filter(e => e.status === 'draft')
  );

  deleteAll() {
    if (this.bulk()) return;
    const service = this.service();
    const waiting = this.deletable();
    this.confirm(
      {
        title: this.t('deleteAll.title', { count: waiting.length }),
        message: this.t('delete.messageDraft'),
        confirm: this.t('deleteAll.confirm'),
        danger: true,
      },
      () =>
        this.runAll(
          waiting,
          id => this.api.remove(service, id),
          id => this.removed(id),
          { all: 'deletedAll', some: 'deletedSome', stopped: 'deleteStopped' },
          () => this.recount()
        )
    );
  }

  private removed(id: number) {
    this.edits++;
    this.entries.set(this.entries().filter(e => e.id !== id));
  }

  /** A deleted entry's column comment can be used again. */
  private recount() {
    if (this.drafts().length) this.forgetComments();
    else this.countComments();
  }

  /**
   * One request at a time, so each refusal (a column that is gone, a filter
   * the database rejects) lands on its own row and results show as they
   * arrive. Stop takes effect before the next request; the one in flight
   * still lands.
   */
  private runAll<T>(
    waiting: SemanticEntry[],
    send: (id: number) => Observable<T>,
    apply: (id: number, result: T) => void,
    toasts: { all: string; some: string; stopped: string },
    after?: () => void
  ) {
    const total = waiting.length;
    let ok = 0;
    let failed = 0;
    this.bulkStopped = false;
    this.bulk.set({ done: 0, total });
    this.refocus('[data-testid="semantic-approve-all-stop"]');
    this.bulkSub = from(waiting)
      .pipe(
        concatMap(({ id }) =>
          this.bulkStopped
            ? EMPTY
            : send(id).pipe(
                map(result => ({ id, result, error: null })),
                catchError(err =>
                  of({ id, result: null, error: serverMessage(err, this.t) })
                )
              )
        )
      )
      .subscribe({
        next: r => {
          if (r.error === null) {
            ok++;
            apply(r.id, r.result as T);
            this.setProblem(r.id, null);
          } else {
            failed++;
            // Not announced one by one: the toast at the end speaks for them.
            this.setProblem(r.id, r.error, true);
          }
          this.bulk.set({ done: ok + failed, total });
        },
        complete: () => {
          this.bulk.set(null);
          after?.();
          this.refocus('.side h2');
          if (ok + failed < total) {
            this.toast('warning', toasts.stopped, { ok, total });
          } else if (failed) {
            this.toast('warning', toasts.some, { ok, failed });
          } else {
            this.toast('success', toasts.all, { ok });
          }
        },
      });
  }

  stopApproveAll() {
    this.bulkStopped = true;
  }

  // ----- agents -----

  /** Servers that send it since just now; who is connected has the old state. */
  readonly begun = signal<number[]>([]);

  switched({ id, on }: { id: number; on: boolean }) {
    this.begun.update(ids => [
      ...ids.filter(i => i !== id),
      ...(on ? [id] : []),
    ]);
    this.servers.set(
      this.servers()?.map(s =>
        s.id === id ? { ...s, semanticCatalog: on } : s
      ) ?? null
    );
  }

  // ----- more -----

  /** Moves approved entries the database no longer backs to the left side. */
  checkSchema() {
    const service = this.service();
    this.work(this.api.validate(service)).subscribe({
      next: result => {
        if (!this.gone(service)) this.checked(result);
      },
      error: err => this.toastError(err),
    });
  }

  private checked({ stale, unchecked = [] }: SemanticValidateResult) {
    const reasons = new Map(stale.map(s => [s.id, s.reason]));
    if (stale.length) this.edits++;
    this.change(() => {
      this.entries.set(
        this.entries().map(e =>
          reasons.has(e.id)
            ? { ...e, status: 'stale', stale_reason: reasons.get(e.id)! }
            : e
        )
      );
      this.markFresh([...reasons.keys()]);
      for (const u of unchecked) this.setProblem(u.id, u.reason, true);
    });
    const outcome = [
      ...(stale.length
        ? [this.t('toast.checkedStale', { count: stale.length })]
        : []),
      ...(unchecked.length
        ? [this.t('toast.checkedPartly', { count: unchecked.length })]
        : []),
    ];
    this.snackbar.openSnackBar(
      outcome.join('. ') || this.t('toast.checked'),
      outcome.length ? 'warning' : 'success'
    );
  }

  openJson() {
    if (!this.claimDialog()) return;
    const data: SemanticPreviewDialogData = {
      service: this.service(),
      servers: this.serving(),
      entries: this.approvedEntries(),
    };
    this.dialog
      .open(DfSemanticPreviewDialogComponent, {
        data,
        ...DF_DIALOG.middle,
        restoreFocus: this.opener(),
        viewContainerRef: this.viewContainerRef,
      })
      .afterClosed()
      .subscribe(() => (this.dialogBusy = false));
  }

  exportJson() {
    const service = this.service();
    this.work(this.api.export(service)).subscribe({
      next: doc =>
        saveRawAsFile(
          JSON.stringify(doc, null, 2),
          `semantic-${service}.json`,
          'json'
        ),
      error: err => this.toastError(err),
    });
  }
}
