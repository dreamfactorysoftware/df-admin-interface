/**
 * Tools tab: which services this server exposes and which of their tools are
 * on, the global and custom tools, who can connect, and a summary of what an
 * agent gets. For `system_mcp` it renders the fixed System API catalog as two
 * capability groups with the same tri-states, fractions, rail and preview.
 *
 * All counts and derivations funnel through McpEditorStore / mcp-effective;
 * mutations go through store methods + touch(). The shell owns Save.
 */
import { DF_DIALOG, DF_SHEET } from 'src/app/shared/constants/dialog';
import { CommonModule } from '@angular/common';
import {
  Component,
  DoCheck,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  isSystemReadTool,
  SystemMcpTool,
} from 'src/app/adf-services/df-service-details/system-mcp-tools';
import { FormsModule } from '@angular/forms';
import { Observable, Subscription } from 'rxjs';
import {
  aggregatorsFor,
  GLOBAL_TOOLS,
  LAZY_FACADE_TOOLS,
  LAZY_THRESHOLD_BYTES,
  McpServiceKind,
  McpToolDef,
  McpVerbGroup,
  SEMANTICS_TOOL,
  groupsOf,
  verbsFor,
  WRITE_VERBS,
} from '../mcp-catalog';
import {
  CatalogStats,
  EffectiveBreakdown,
  ExposedRow,
  GroupState,
  McpBackendService,
  dbVerbs,
  emittedDbToolName,
  formatKb,
  formatTokens,
  groupState,
  isCustomToolServed,
  isVerbServed,
  toolKey,
  verbReach,
} from '../mcp-effective';
import { McpServerApiService } from '../mcp-server-api.service';
import { McpEditorStore } from '../mcp-store';
import {
  DfMcpPickerComponent,
  McpPickerResult,
  applyPickerResult,
} from '../df-mcp-picker/df-mcp-picker.component';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import { openTry } from '../df-mcp-try/df-mcp-try.component';
import {
  DfMcpPreviewComponent,
  McpPreviewData,
} from '../df-mcp-preview/df-mcp-preview.component';
import { DfMcpAccessComponent } from '../df-mcp-access/df-mcp-access.component';
import { DfMcpCustomToolDialogComponent } from './df-mcp-custom-tool-dialog.component';
import {
  DfMcpRemoveDialogComponent,
  McpRemoveDialogResult,
} from './df-mcp-remove-dialog.component';
import { DfMcpRenameDialogComponent } from './df-mcp-rename-dialog.component';
import { dialogOpener } from 'src/app/shared/utilities/dialog-opener';

type SwitchState = 'on' | 'off' | 'mixed';

interface GridHeadGroup {
  key: string;
  label: string;
  state: SwitchState;
  tip: string;
  verbs: readonly McpToolDef[];
  cols: Array<{
    verb: string;
    state: SwitchState;
    tip: string;
    verbs: readonly McpToolDef[];
  }>;
}

interface GridCellGroup {
  key: string;
  cells: Array<{
    verb: string;
    write: boolean;
    state: 'on' | 'off' | 'writes-off';
    tip: string;
  }>;
}

interface SystemGroup {
  key: 'sysread' | 'sysmod';
  label: string;
  warn: boolean;
  tools: SystemMcpTool[];
}

/** Tables with columns and relationships come from one of them. */
const SMALLEST_DB = ['get_data_model', 'get_table_data', 'aggregate_data'];
const SMALLEST_FILE = ['list_files', 'get_file'];
/** They tell several APIs apart. */
/** Several clicks in a row are one question. */
const SETTLE_MS = 250;
const FOR_SEVERAL = ['discover_services', 'list_apis'];

@Component({
  selector: 'df-mcp-tools',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatTooltipModule,
    DfAlertComponent,
    DfDisclosureComponent,
    DfMcpAccessComponent,
  ],
  templateUrl: './df-mcp-tools.component.html',
  styleUrls: ['./df-mcp-tools.component.scss'],
})
export class DfMcpToolsComponent implements OnChanges, DoCheck, OnDestroy {
  @Input({ required: true }) store!: McpEditorStore;
  @Input() loading = false;
  @Output() goToTab = new EventEmitter<'settings'>();

  /** A new store means a different service: drop per-service UI state. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['store']) {
      // A different store instance may reuse version numbers — never let the
      // local memo survive a store swap.
      this.localMemo.clear();
    }
    if (changes['store'] && !changes['store'].firstChange) {
      this.expanded.clear();
      this.selected.clear();
      this.railReachOpen = false;
      this.filterText = '';
      this.filterKind = 'all';
      this.filterModified = false;
    }
  }

  /* ---------------------- identity-stable derivations ---------------------- */
  /**
   * Local composites over the store's memoized derivations. The templates
   * iterate these with *ngFor every change-detection pass, so the arrays must
   * keep their identity between passes — otherwise the row DOM (including any
   * open mat-menu trigger inside it) is torn down on every pass. Keyed on the
   * store's version counter plus the local filter/search fields.
   */
  private localMemo = new Map<string, { key: string; value: unknown }>();

  private memoized<T>(name: string, key: string, compute: () => T): T {
    const hit = this.localMemo.get(name);
    if (hit && hit.key === key) return hit.value as T;
    const value = compute();
    this.localMemo.set(name, { key, value });
    return value;
  }

  /** trackBy on the stable row/service name. */
  readonly trackByName = (_: number, row: { name: string }): string => row.name;
  readonly trackBySvcName = (_: number, s: McpBackendService): string => s.name;
  readonly trackByToolVerb = (_: number, e: { tool: McpToolDef }): string =>
    e.tool.verb;
  readonly trackByKey = (_: number, g: { key: string }): string => g.key;
  readonly trackByVerb = (_: number, r: { verb: string }): string => r.verb;

  /** Services whose tools were opened, or closed where they start open. */
  expanded = new Set<string>();
  railReachOpen = false;

  /** Filter strip + bulk selection (appear above ~8 exposed rows). */
  filterText = '';
  filterKind: 'all' | 'db' | 'file' = 'all';
  filterModified = false;
  selected = new Set<string>();

  private groupsOfSystem: SystemGroup[] = [];
  private groupedTools: ReadonlyArray<SystemMcpTool> | null = null;

  /** The same groups as long as the server has the same tools. */
  get systemGroups(): SystemGroup[] {
    const tools = this.store.systemTools();
    if (tools.length !== this.groupedTools?.length) {
      this.groupedTools = tools;
      this.groupsOfSystem = [
        {
          key: 'sysread',
          label: 'Read system',
          warn: false,
          tools: tools.filter(isSystemReadTool),
        },
        {
          key: 'sysmod',
          label: 'Modify system',
          warn: true,
          tools: tools.filter(t => !isSystemReadTool(t)),
        },
      ];
    }
    return this.groupsOfSystem;
  }

  constructor(
    private dialog: MatDialog,
    private snackbar: DfSnackbarService,
    private server: McpServerApiService
  ) {}

  private seen = -1;
  private counting?: ReturnType<typeof setTimeout>;
  private asked = new Subscription();
  /** The server is asked how large the list on screen is. */
  sizing = false;

  ngDoCheck(): void {
    const { store } = this;
    if (store.version === this.seen) return;
    this.seen = store.version;
    clearTimeout(this.counting);
    this.asked.unsubscribe();
    this.sizing =
      !store.isSystemMcp &&
      store.dirty() &&
      store.catalogStats().source === 'estimate' &&
      this.sized !== store.draftKey() &&
      // The server does not know the unsaved ones.
      !store.cfg.customTools?.length;
    if (!this.sizing) return;
    const key = store.draftKey();
    this.counting = setTimeout(() => {
      this.asked = this.server.draftCatalog(store).subscribe(catalog => {
        this.sizing = false;
        this.sized = key;
        if (catalog) store.setDraftCatalog(key, catalog);
      });
    }, SETTLE_MS);
  }
  /** The last one asked for; an older server has no answer. */
  private sized = '';

  ngOnDestroy(): void {
    clearTimeout(this.counting);
    this.asked.unsubscribe();
  }

  /* ------------------------------ shared ------------------------------ */
  eff(): EffectiveBreakdown {
    return this.store.effective();
  }

  railTotal(): number {
    return this.store.totalTools();
  }

  railReadOnly(): boolean {
    return this.store.isSystemMcp
      ? this.sysModifyOn() === 0
      : this.eff().readOnly;
  }

  /** allow_writes=false on a data server: write tools are never served. */
  writesOff(): boolean {
    return !this.store.isSystemMcp && this.store.cfg.allowWrites === false;
  }

  stats(): CatalogStats {
    return this.store.catalogStats();
  }

  /** "~4.8k tokens per turn · 19 KB" — full vs facade when lazy. */
  sizeLine(): string {
    if (this.sizing) return 'Counting…';
    const c = this.stats();
    const size = c.lazy
      ? `${formatKb(c.facadeBytes)} facade instead of ${formatKb(c.bytes)}`
      : formatKb(c.bytes);
    return `${formatTokens(c.tokens)} tokens per turn · ${size}`;
  }

  railWriteActive(): number {
    return this.store.isSystemMcp ? this.sysModifyOn() : this.eff().writeVerbs;
  }

  /* ------------------------------- rows ------------------------------- */
  serviceRows(): Array<{ name: string; svc: McpBackendService }> {
    return this.memoized('serviceRows', String(this.store.version), () =>
      this.store
        .rows()
        .filter((r): r is { name: string; svc: McpBackendService } => !!r.svc)
    );
  }

  orphanRows(): ExposedRow[] {
    return this.memoized('orphanRows', String(this.store.version), () =>
      this.store.rows().filter(r => !r.svc)
    );
  }

  showFilter(): boolean {
    return this.serviceRows().length > 8;
  }

  rowCountOf(kind: McpServiceKind): number {
    return this.serviceRows().filter(r => r.svc.kind === kind).length;
  }

  isModified(name: string): boolean {
    return this.store.dormantCurationCount(name) > 0;
  }

  visibleRows(): Array<{ name: string; svc: McpBackendService }> {
    const key = `${this.store.version}|${this.filterText}|${this.filterKind}|${this.filterModified}`;
    return this.memoized('visibleRows', key, () => {
      let rows = this.serviceRows();
      if (!this.showFilter()) return rows;
      const q = this.filterText.trim().toLowerCase();
      if (q) {
        rows = rows.filter(
          r =>
            r.name.toLowerCase().includes(q) ||
            r.svc.label.toLowerCase().includes(q)
        );
      }
      if (this.filterKind !== 'all') {
        rows = rows.filter(r => r.svc.kind === this.filterKind);
      }
      if (this.filterModified) {
        rows = rows.filter(r => this.isModified(r.name));
      }
      return rows;
    });
  }

  /** Lamps compare databases; a single one reads better as a list of tools. */
  inGrid(svc: McpBackendService): boolean {
    return this.rowCountOf(svc.kind) > 1;
  }

  anyGrid(): boolean {
    return this.serviceRows().some(r => this.inGrid(r.svc));
  }

  /** What is not in the grid starts open: its tools are nowhere else. */
  isExpanded(svc: McpBackendService): boolean {
    return this.expanded.has(svc.name) === this.inGrid(svc);
  }

  openTools(svc: McpBackendService): void {
    if (!this.isExpanded(svc)) this.toggleExpand(svc.name);
  }

  tryIt(tool: string, api?: string): void {
    openTry(this.dialog, {
      store: this.store,
      tool,
      api,
      as: this.store.who()?.id,
    });
  }

  toggleExpand(name: string): void {
    this.expanded.has(name)
      ? this.expanded.delete(name)
      : this.expanded.add(name);
  }

  /* --------------------------- access level --------------------------- */
  accessKind(svc: McpBackendService): string {
    return this.store.access(svc).kind;
  }

  accessDisplay(svc: McpBackendService): string {
    const labels: Record<string, string> = {
      full: 'Full',
      ro: 'Read-only',
      zero: 'No tools',
    };
    const kind = this.accessKind(svc);
    // What is chosen here counts only as far as the server allows writes.
    return kind === 'full' && this.store.cfg.allowWrites === false
      ? labels['ro']
      : (labels[kind] ?? 'Custom');
  }

  fractionText(svc: McpBackendService): string {
    const verbs = this.groupsFor(svc).flatMap(g => g.verbs);
    const on = verbs.filter(v => this.cellState(svc, v.verb) === 'on').length;
    return `${on} of ${verbs.length}`;
  }

  setFull(svc: McpBackendService): void {
    this.store.setServiceFull(svc);
  }

  setReadOnly(svc: McpBackendService): void {
    this.store.setServiceReadOnly(svc);
  }

  /* ------------------------------ grid ------------------------------ */
  // Rows double as a grid: one cell per tool, columns aligned across rows,
  // with column and group switches in a header above each kind.

  /** visibleRows with databases first, so each kind gets one header. */
  gridRows(): Array<{ name: string; svc: McpBackendService }> {
    const key = `${this.store.version}|${this.filterText}|${this.filterKind}|${this.filterModified}`;
    return this.memoized('gridRows', key, () => {
      const rows = this.visibleRows();
      return [
        ...rows.filter(r => r.svc.kind === 'db'),
        ...rows.filter(r => r.svc.kind !== 'db'),
      ];
    });
  }

  startsKind(i: number): boolean {
    const rows = this.gridRows();
    return i === 0 || rows[i - 1].svc.kind !== rows[i].svc.kind;
  }

  private groupLabel(g: McpVerbGroup): string {
    const short: Record<string, string> = {
      read: 'Read',
      schema: 'Schema',
      write: 'Write',
      procs: 'Procs',
      fread: 'Read',
      fwrite: 'Write',
    };
    return short[g.key] ?? g.label;
  }

  /** Column heads of one kind, with the state over all its services. */
  gridHead(kind: McpServiceKind): GridHeadGroup[] {
    return this.memoized(`head:${kind}`, String(this.store.version), () =>
      groupsOf(this.store.cfg, kind).map(g => ({
        key: g.key,
        label: this.groupLabel(g),
        state: this.columnState(kind, g.verbs),
        tip: this.columnTip(kind, g.label, g.verbs),
        verbs: g.verbs,
        cols: g.verbs.map(v => ({
          verb: v.verb,
          state: this.columnState(kind, [v]),
          tip: this.columnTip(kind, v.verb, [v]),
          verbs: [v],
        })),
      }))
    );
  }

  /** The lamps of one service. */
  rowCells(svc: McpBackendService): GridCellGroup[] {
    return this.memoized(`cells:${svc.name}`, String(this.store.version), () =>
      groupsOf(this.store.cfg, svc.kind).map(g => ({
        key: g.key,
        cells: g.verbs.map(v => ({
          verb: v.verb,
          write: WRITE_VERBS.has(v.verb),
          state: this.cellState(svc, v.verb),
          tip: this.cellTip(svc, v.verb),
        })),
      }))
    );
  }

  cellState(svc: McpBackendService, verb: string): 'on' | 'off' | 'writes-off' {
    if (!this.store.isToolEnabled(svc.name, verb)) return 'off';
    if (this.store.cfg.allowWrites === false && WRITE_VERBS.has(verb)) {
      return 'writes-off';
    }
    return 'on';
  }

  private cellTip(svc: McpBackendService, verb: string): string {
    const state = this.cellState(svc, verb);
    const what =
      state === 'on'
        ? 'served'
        : state === 'off'
          ? 'turned off'
          : 'blocked: writes are off for this server';
    return `${this.emittedName(svc, verb)} (${svc.name}): ${what}. Click to turn ${
      this.store.isToolEnabled(svc.name, verb) ? 'off' : 'on'
    }.`;
  }

  toggleCell(svc: McpBackendService, verb: string): void {
    this.store.setTool(
      svc.name,
      verb,
      !this.store.isToolEnabled(svc.name, verb)
    );
  }

  private exposedOfKind(kind: McpServiceKind): McpBackendService[] {
    return this.serviceRows()
      .filter(r => r.svc.kind === kind)
      .map(r => r.svc);
  }

  /** on / off / mixed over every exposed service of the kind. */
  columnState(kind: McpServiceKind, verbs: readonly McpToolDef[]): SwitchState {
    let on = 0;
    let total = 0;
    for (const svc of this.exposedOfKind(kind)) {
      for (const v of verbs) {
        total++;
        if (this.store.isToolEnabled(svc.name, v.verb)) on++;
      }
    }
    if (total === 0 || on === 0) return 'off';
    return on === total ? 'on' : 'mixed';
  }

  toggleColumn(kind: McpServiceKind, verbs: readonly McpToolDef[]): void {
    const enable = this.columnState(kind, verbs) !== 'on';
    for (const svc of this.exposedOfKind(kind)) {
      for (const v of verbs) this.store.setTool(svc.name, v.verb, enable);
    }
  }

  private columnTip(
    kind: McpServiceKind,
    label: string,
    verbs: readonly McpToolDef[]
  ): string {
    const n = this.exposedOfKind(kind).length;
    const where = `${n} exposed ${kind === 'db' ? 'database' : 'file service'}${n === 1 ? '' : 's'}`;
    return this.columnState(kind, verbs) === 'on'
      ? `Turn ${label} off in all ${where}`
      : `Turn ${label} on in all ${where}`;
  }

  /* ---------------------------- drill-ins ---------------------------- */
  groupsFor(svc: McpBackendService): readonly McpVerbGroup[] {
    return groupsOf(this.store.cfg, svc.kind);
  }

  groupStateOf(svc: McpBackendService, g: McpVerbGroup): GroupState {
    return groupState(svc, g, this.store.cfg.disabledTools);
  }

  /** "2 of 2 on", of the tools that clients see. */
  groupText(svc: McpBackendService, g: McpVerbGroup): string {
    const of = (state: string) =>
      g.verbs.filter(v => this.cellState(svc, v.verb) === state).length;
    const text = `${of('on')} of ${g.verbs.length} on`;
    return of('writes-off') ? `${text}, writes are off in Settings` : text;
  }

  toggleGroup(svc: McpBackendService, g: McpVerbGroup): void {
    const enable = this.groupStateOf(svc, g) !== 'on';
    for (const v of g.verbs) this.store.setTool(svc.name, v.verb, enable);
  }

  toolEnabled(svc: McpBackendService, verb: string): boolean {
    return this.store.isToolEnabled(svc.name, verb);
  }

  setToolChecked(svc: McpBackendService, verb: string, checked: boolean): void {
    this.store.setTool(svc.name, verb, checked);
  }

  emittedName(svc: McpBackendService, verb: string): string {
    return emittedDbToolName(this.eff().effectiveStyle, svc.name, verb);
  }

  /** Other exposed databases a db curation pattern can be copied to. */
  copyTargets(svc: McpBackendService): McpBackendService[] {
    return this.memoized(
      `copyTargets:${svc.name}`,
      String(this.store.version),
      () =>
        this.serviceRows()
          .map(r => r.svc)
          .filter(s => s.kind === 'db' && s.name !== svc.name)
    );
  }

  /** Copy this service's disabled-verb pattern to a target (null = all). */
  copySelectionTo(
    source: McpBackendService,
    target: McpBackendService | null
  ): void {
    const targets = target ? [target] : this.copyTargets(source);
    if (targets.length === 0) return;
    for (const t of targets) {
      for (const v of dbVerbs(this.store.cfg)) {
        this.store.setTool(
          t.name,
          v.verb,
          this.store.isToolEnabled(source.name, v.verb)
        );
      }
    }
    const label = target ? target.name : 'all exposed databases';
    this.snackbar.openSnackBar(
      `Copied ${source.name}'s tool selection to ${label}.`,
      'success'
    );
  }

  /* ------------------------------ remove ------------------------------ */
  removeServices(names: string[], orphan = false): void {
    if (names.length === 0) return;
    this.dialog
      .open(DfMcpRemoveDialogComponent, {
        data: { names, orphan },
        ...DF_DIALOG.small,
        restoreFocus: dialogOpener(),
      })
      .afterClosed()
      .subscribe((res: McpRemoveDialogResult | undefined) => {
        if (!res) return;
        for (const n of names) this.store.removeService(n, res.clear);
        names.forEach(n => this.selected.delete(n));
        const what = names.length === 1 ? names[0] : `${names.length} services`;
        // §8 canonical string (singular): '… its tool selection is kept …'.
        const kept =
          names.length === 1
            ? `Removed ${what} — its tool selection is kept and restores if you expose it again.`
            : `Removed ${what} — their tool selections are kept and restore if you expose them again.`;
        this.snackbar.openSnackBar(
          res.clear
            ? `Removed ${what} and cleared the saved tool settings.`
            : kept,
          'success'
        );
      });
  }

  /* ------------------------------ orphans ----------------------------- */
  orphanText(name: string): string {
    return (
      `'${name}' no longer exists on this instance (renamed or deleted). ` +
      `Its ${this.store.dormantCurationCount(name)} saved tool settings are kept.`
    );
  }

  renameOrphan(name: string): void {
    this.dialog
      .open(DfMcpRenameDialogComponent, {
        data: { store: this.store, oldName: name },
        ...DF_DIALOG.small,
      })
      .afterClosed()
      .subscribe((newName: string | undefined) => {
        if (!newName) return;
        this.store.renameExposedEntry(name, newName);
        this.snackbar.openSnackBar(
          `Pointed the entry at ${newName} and renamed its saved tool settings.`,
          'success'
        );
      });
  }

  /* ------------------------------ picker ------------------------------ */
  openPicker(): void {
    this.dialog
      .open(DfMcpPickerComponent, {
        data: { store: this.store },
        ...DF_DIALOG.middle,
      })
      .afterClosed()
      .subscribe((res: McpPickerResult | undefined) => {
        if (!res || res.names.length === 0) return;
        applyPickerResult(this.store, res);
        this.snackbar.openSnackBar(
          `Exposed ${res.names.length} ${res.names.length === 1 ? 'service' : 'services'}.`,
          'success'
        );
      });
  }

  /* ------------------------------- bulk ------------------------------- */
  isSelected(name: string): boolean {
    return this.selected.has(name);
  }

  toggleSelected(name: string): void {
    this.selected.has(name)
      ? this.selected.delete(name)
      : this.selected.add(name);
  }

  private selectedServices(): McpBackendService[] {
    return this.serviceRows()
      .filter(r => this.selected.has(r.name))
      .map(r => r.svc);
  }

  bulkReadOnly(): void {
    this.selectedServices().forEach(s => this.store.setServiceReadOnly(s));
  }

  // Ruling: no separate 'Enable all tools' bulk item — Full access already IS
  // enable-all (setServiceFull clears every disabled key for the service).
  bulkFull(): void {
    this.selectedServices().forEach(s => this.store.setServiceFull(s));
  }

  /** Sources for the bulk 'Copy curation from…' menu: every exposed database. */
  bulkCopySources(): McpBackendService[] {
    return this.memoized('bulkCopySources', String(this.store.version), () =>
      this.serviceRows()
        .map(r => r.svc)
        .filter(s => s.kind === 'db')
    );
  }

  /** True when the selection contains at least one database to copy onto. */
  bulkCopyShown(): boolean {
    return (
      this.selectedServices().some(s => s.kind === 'db') &&
      this.bulkCopySources().length > 0
    );
  }

  /**
   * Copy the source's disabled-verb pattern to every selected database
   * (the bulk answer to "make 30 identical DBs identical", §3.5).
   */
  bulkCopyFrom(source: McpBackendService): void {
    const targets = this.selectedServices().filter(
      s => s.kind === 'db' && s.name !== source.name
    );
    if (targets.length === 0) return;
    for (const t of targets) {
      for (const v of dbVerbs(this.store.cfg)) {
        this.store.setTool(
          t.name,
          v.verb,
          this.store.isToolEnabled(source.name, v.verb)
        );
      }
    }
    this.snackbar.openSnackBar(
      `Copied ${source.name}'s tool selection to ${targets.length} selected ` +
        `${targets.length === 1 ? 'database' : 'databases'}.`,
      'success'
    );
  }

  bulkRemove(): void {
    this.removeServices([...this.selected]);
  }

  clearSelection(): void {
    this.selected.clear();
  }

  /* --------------------------- global tools --------------------------- */
  /** Global tools plus the cross-service ones the exposed services unlock. */
  globalToolList(): Array<{ tool: McpToolDef }> {
    return this.memoized('globalToolList', String(this.store.version), () => {
      const e = this.eff();
      return [
        ...GLOBAL_TOOLS,
        ...aggregatorsFor(e.dbServices, e.fileServices),
      ].map(tool => ({ tool }));
    });
  }

  globalFractionText(): string {
    const list = this.globalToolList();
    const on = list.filter(e =>
      this.store.isBareToolEnabled(e.tool.verb)
    ).length;
    return `${on} of ${list.length}`;
  }

  bareEnabled(verb: string): boolean {
    return this.store.isBareToolEnabled(verb);
  }

  setBareChecked(verb: string, checked: boolean): void {
    this.store.setBareTool(verb, checked);
  }

  /* --------------------------- custom tools --------------------------- */
  customTools(): any[] {
    return this.store.cfg.customTools ?? [];
  }

  customEnabled(tool: any): boolean {
    return tool?.enabled !== false && tool?.enabled !== 0;
  }

  setCustomEnabled(tool: any, enabled: boolean): void {
    tool.enabled = enabled;
    this.store.touch();
  }

  customSummary(tool: any): string {
    if (tool?.toolType === 'function') {
      return tool?.description || 'Server-side function';
    }
    return `${tool?.httpMethod || 'GET'} ${tool?.url || ''}`.trim();
  }

  addCustomTool(): void {
    this.dialog
      .open(DfMcpCustomToolDialogComponent, {
        data: { store: this.store },
        ...DF_DIALOG.middle,
        // The dialog confirms Esc/backdrop dismissal itself when dirty.
        disableClose: true,
      })
      .afterClosed()
      .subscribe(tool => {
        if (!tool) return;
        // New tools carry no id; the daemon assigns one on save.
        this.store.cfg.customTools = [...this.customTools(), tool];
        this.store.touch();
      });
  }

  editCustomTool(tool: any): void {
    this.dialog
      .open(DfMcpCustomToolDialogComponent, {
        data: {
          store: this.store,
          tool,
          as: this.store.who()?.id,
        },
        ...DF_DIALOG.middle,
        // The dialog confirms Esc/backdrop dismissal itself when dirty.
        disableClose: true,
      })
      .afterClosed()
      .subscribe(updated => {
        if (!updated) return;
        const i = this.customTools().indexOf(tool);
        if (i >= 0) {
          this.store.cfg.customTools = [
            ...this.customTools().slice(0, i),
            updated,
            ...this.customTools().slice(i + 1),
          ];
          this.store.touch();
        }
      });
  }

  deleteCustomTool(tool: any): void {
    mcpConfirm(this.dialog, {
      title: `Delete ${tool?.name}?`,
      text: 'It is gone for good once you save.',
      action: 'Delete tool',
      destructive: true,
    }).subscribe(yes => {
      if (!yes) return;
      this.store.cfg.customTools = this.customTools().filter(t => t !== tool);
      this.store.touch();
    });
  }

  /* -------------------------------- rail ------------------------------- */
  railBreakdown(): string[] {
    if (this.store.isSystemMcp) {
      const read = this.sysGroupOn(this.systemGroups[0]);
      const mod = this.sysGroupOn(this.systemGroups[1]);
      return [`${read} read system`, `${mod} modify system`];
    }
    const e = this.eff();
    const out: string[] = [];
    if (e.dbServices > 0) {
      out.push(
        e.dbServices === 1
          ? `${e.dbTools} database`
          : `${e.dbTools} database, writing to ${e.writeReachDb} of ` +
              `${e.dbServices} databases`
      );
    }
    if (e.fileServices > 0) {
      // §8 canonical: '84 file (14 services × 6)' — the multiplier is only
      // truthful when every file service serves its full verb set.
      const perFile = verbsFor('file').length;
      const times =
        e.fileTools === e.fileServices * perFile ? ` × ${perFile}` : '';
      out.push(
        `${e.fileTools} file (${e.fileServices} ${e.fileServices === 1 ? 'service' : 'services'}${times})`
      );
    }
    out.push(`${e.globalTools} global`);
    if (e.aggregators > 0) {
      out.push(`${e.aggregators} cross-database aggregators`);
    }
    if (e.customTools > 0) out.push(`${e.customTools} custom`);
    // The total is what the server says, so the lines have to add up to it.
    const others = this.railTotal() - e.total;
    if (others > 0) {
      const from = this.store.cfg.semanticTools
        ? 'from metrics and verified queries'
        : 'added by the server';
      out.push(`${others} ${from}`);
    }
    if (others < 0) out.push(`${-others} left out by the server`);
    return out;
  }

  servingLine(): string | null {
    const c = this.stats();
    if (!c.lazy) return null;
    const n = LAZY_FACADE_TOOLS.length;
    // lazy_mode contract is auto|on|off; engaged + not auto means 'on'.
    return this.store.cfg.lazyMode === 'auto'
      ? `Delivered on demand (auto): the catalog (${formatKb(c.bytes)}) exceeds ${formatKb(LAZY_THRESHOLD_BYTES)}, so clients first see ${n} discovery tools.`
      : `Delivered on demand (always on): clients first see ${n} discovery tools.`;
  }

  makeReadOnly(): void {
    if (this.store.isSystemMcp) {
      const mod = this.systemGroups[1].tools.filter(t =>
        this.store.isBareToolEnabled(t.name)
      );
      this.askReadOnly(`${mod.length} write and execute tools`).subscribe(
        yes => {
          if (yes) mod.forEach(t => this.store.setBareTool(t.name, false));
        }
      );
      return;
    }
    const e = this.eff();
    // makeReadOnly also disables write-capable custom tools (function tools,
    // non-GET API tools) — say so whenever any exist.
    const customs =
      e.writeCapableCustoms > 0
        ? ` and ${e.writeCapableCustoms} custom ${e.writeCapableCustoms === 1 ? 'tool' : 'tools'}`
        : '';
    this.askReadOnly(
      `${e.writeVerbs} write and execute tools across ` +
        `${e.writeReach} ${e.writeReach === 1 ? 'service' : 'services'}${customs}`
    ).subscribe(yes => {
      if (yes) this.store.makeReadOnly();
    });
  }

  /** What it takes to read, and nothing else. */
  private smallestVerbs(svc: McpBackendService): Set<string> {
    return new Set(
      svc.kind === 'db' ? [...SMALLEST_DB, SEMANTICS_TOOL.verb] : SMALLEST_FILE
    );
  }

  private verbsOf(svc: McpBackendService): string[] {
    return this.groupsFor(svc).flatMap(g => g.verbs.map(v => v.verb));
  }

  /** Global tools with nothing to do here. */
  private get idleTools(): string[] {
    return this.store.rows().length === 1 ? FOR_SEVERAL : [];
  }

  isSmallest(): boolean {
    if (this.idleTools.some(tool => this.store.isBareToolEnabled(tool))) {
      return false;
    }
    return this.serviceRows().every(({ svc }) => {
      const keep = this.smallestVerbs(svc);
      return this.verbsOf(svc).every(
        verb => this.store.isToolEnabled(svc.name, verb) === keep.has(verb)
      );
    });
  }

  get keepsAsking(): boolean {
    return (
      !!this.serviceRows().length &&
      !this.store.isSystemMcp &&
      this.isSmallest() &&
      this.store.isBareToolEnabled('request_access')
    );
  }

  useSmallest(): void {
    for (const tool of this.idleTools) this.store.setBareTool(tool, false);
    for (const { svc } of this.serviceRows()) {
      const keep = this.smallestVerbs(svc);
      for (const verb of this.verbsOf(svc)) {
        this.store.setTool(svc.name, verb, keep.has(verb));
      }
    }
  }

  private askReadOnly(what: string): Observable<boolean> {
    return mcpConfirm(this.dialog, {
      title: 'Make this server read-only?',
      text: `Turns off all ${what}. You can undo it until you save.`,
      action: 'Make read-only',
    });
  }

  /**
   * The served tool names, from the same effective computation the rail's
   * total uses, without those made from the semantic catalog.
   */
  servedToolNames(): string[] {
    if (this.store.isSystemMcp) {
      return this.store
        .systemTools()
        .filter(t => this.store.isBareToolEnabled(t.name))
        .map(t => t.name);
    }
    const disabled = this.store.cfg.disabledTools;
    const style = this.eff().effectiveStyle;
    const live = this.serviceRows()
      .map(r => r.svc)
      .filter(s => s.active);
    const dbs = live.filter(s => s.kind === 'db');
    const files = live.filter(s => s.kind === 'file');
    const names: string[] = [];
    for (const t of GLOBAL_TOOLS) {
      if (!t.agentsOnly && !disabled.has(t.verb)) names.push(t.verb);
    }
    for (const t of aggregatorsFor(dbs.length, files.length)) {
      if (!disabled.has(t.verb)) names.push(t.verb);
    }
    if (style === 'merged') {
      for (const v of dbVerbs(this.store.cfg)) {
        if (dbs.some(d => isVerbServed(this.store.cfg, d.name, v.verb))) {
          names.push(v.verb);
        }
      }
    } else {
      for (const d of dbs) {
        for (const v of dbVerbs(this.store.cfg)) {
          if (isVerbServed(this.store.cfg, d.name, v.verb)) {
            names.push(toolKey(d.name, v.verb));
          }
        }
      }
    }
    for (const f of files) {
      for (const v of verbsFor('file')) {
        if (isVerbServed(this.store.cfg, f.name, v.verb)) {
          names.push(toolKey(f.name, v.verb));
        }
      }
    }
    for (const t of this.store.cfg.customTools ?? []) {
      if (isCustomToolServed(this.store.cfg, t) && t?.name) names.push(t.name);
    }
    return names;
  }

  /** Plain-text export, one served name per line. */
  copyToolList(): void {
    const names = this.servedToolNames();
    navigator.clipboard?.writeText(names.join('\n')).catch(() => undefined);
    this.snackbar.openSnackBar(
      `Copied ${names.length} tool ${names.length === 1 ? 'name' : 'names'}.`,
      'success'
    );
  }

  showReach(): boolean {
    return (
      !this.store.isSystemMcp &&
      this.eff().effectiveStyle === 'merged' &&
      this.eff().dbServices > 1
    );
  }

  reachList(): Array<{ verb: string; on: number; total: number }> {
    return this.memoized('reachList', String(this.store.version), () =>
      dbVerbs(this.store.cfg).map(v => {
        const r = verbReach(v.verb, this.store.cfg, this.store.backendServices);
        return { verb: v.verb, on: r.on.length, total: r.total };
      })
    );
  }

  openPreview(): void {
    const ref = this.dialog.open<
      DfMcpPreviewComponent,
      McpPreviewData,
      'settings'
    >(DfMcpPreviewComponent, {
      data: { store: this.store },
      ...DF_SHEET,
    });
    ref.afterClosed().subscribe(tab => tab && this.goToTab.emit(tab));
  }

  /* ----------------------------- system_mcp ---------------------------- */
  sysEnabledCount(): number {
    return this.store
      .systemTools()
      .filter(t => this.store.isBareToolEnabled(t.name)).length;
  }

  sysTotal(): number {
    return this.store.systemTools().length;
  }

  sysGroupOn(g: SystemGroup): number {
    return g.tools.filter(t => this.store.isBareToolEnabled(t.name)).length;
  }

  sysGroupState(g: SystemGroup): GroupState {
    const on = this.sysGroupOn(g);
    if (on === 0) return 'off';
    return on === g.tools.length ? 'on' : 'part';
  }

  sysToggleGroup(g: SystemGroup): void {
    const enable = this.sysGroupState(g) !== 'on';
    g.tools.forEach(t => this.store.setBareTool(t.name, enable));
  }

  sysModifyOn(): number {
    return this.sysGroupOn(this.systemGroups[1]);
  }
}
