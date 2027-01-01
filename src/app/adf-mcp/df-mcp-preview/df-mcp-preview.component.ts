/**
 * "What an agent sees" preview drawer (§3.7) — the exact final list a
 * client's tools/list returns, grouped by origin, with an always-present
 * Excluded section that names WHY every absent thing is absent, a
 * First response / Full catalog switch when lazy delivery engages, and a
 * Copy tools/list JSON audit export. Read-only: it never mutates the store.
 *
 * Opened as a right-side sheet (MatDialog positioned right, full height).
 * Handles both service types: `mcp` derives from the shared effective math,
 * `system_mcp` applies the same math to the fixed System API catalog.
 */
import { CommonModule } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Observable } from 'rxjs';
import { DF_SHEET } from 'src/app/shared/constants/dialog';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { systemMcpTools } from 'src/app/adf-services/df-service-details/system-mcp-tools';
import {
  aggregatorsFor,
  GLOBAL_TOOLS,
  LAZY_FACADE_TOOLS,
  McpToolDef,
  SEMANTICS_TOOL,
  WRITE_VERBS,
  groupsOf,
  verbsFor,
} from '../mcp-catalog';
import {
  CatalogStats,
  McpBackendService,
  dbVerbs,
  emittedDbToolName,
  formatKb,
  formatTokens,
  groupState,
  isCustomToolServed,
  isVerbServed,
  isWriteCapableCustomTool,
  toolKey,
  verbReach,
} from '../mcp-effective';
import { McpEditorStore } from '../mcp-store';
import { McpServerApiService, McpToolDetails } from '../mcp-server-api.service';
import { openTry } from '../df-mcp-try/df-mcp-try.component';

export interface McpPreviewData {
  store: McpEditorStore;
}

/** Ends with the tab that the list leads to, if one was chosen there. */
export function openPreview(
  dialog: MatDialog,
  store: McpEditorStore
): Observable<'settings' | undefined> {
  return dialog
    .open<
      DfMcpPreviewComponent,
      McpPreviewData,
      'settings'
    >(DfMcpPreviewComponent, { data: { store }, ...DF_SHEET })
    .afterClosed();
}

interface PreviewItem {
  name: string;
  description: string;
  /** e.g. the merged enum line "service: crm, hr (2 of 3)". */
  meta?: string;
}

interface Argument {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

/** What the server says about a tool, ready to show. */
interface Served {
  /** The first sentence; the rest opens. */
  first: string;
  description: string;
  args: Argument[];
  tokens: number | null;
}

function servedOf({
  description,
  inputSchema,
  tokens,
}: McpToolDetails): Served {
  const all = inputSchema?.properties;
  const required = new Set(inputSchema?.required ?? []);
  return {
    first:
      /^.*?[.;](?=\s|$)/s.exec(description)?.[0].replace(/;$/, '') ??
      description,
    description,
    args: Object.entries(all && !Array.isArray(all) ? all : {}).map(
      ([name, arg]) => ({
        name,
        type: arg.enum?.join(', ') ?? [arg.type ?? ''].flat().join(' or '),
        required: required.has(name),
        description: arg.description ?? '',
      })
    ),
    tokens: tokens ?? null,
  };
}

interface PreviewGroup {
  label: string;
  items: PreviewItem[];
}

interface ExcludedItem {
  name: string;
  reason: string;
  /** Switched on in Settings. */
  settings?: boolean;
}

/** With one API there is nothing to tell apart. */
const whereOf = (on: string[], total: number): string | undefined =>
  total > 1
    ? `service: ${on.join(', ')} (${on.length} of ${total})`
    : undefined;

@Component({
  selector: 'df-mcp-preview',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDialogModule,
    MatIconModule,
  ],
  templateUrl: './df-mcp-preview.component.html',
  styleUrls: ['./df-mcp-preview.component.scss'],
})
export class DfMcpPreviewComponent implements OnInit {
  groups: PreviewGroup[] = [];
  excluded: ExcludedItem[] = [];
  total = 0;
  /** Approved metrics and queries are served as tools of their own. */
  namedTools = false;
  /** Size / lazy / tokens: the server's numbers when saved, else simulated. */
  stats!: CatalogStats;
  lazyEngaged = false;
  lazyAuto = true;
  /** 'first' = the lazy discovery facade; 'full' = the whole catalog. */
  view: 'first' | 'full' = 'full';

  constructor(
    public dialogRef: MatDialogRef<DfMcpPreviewComponent, 'settings'>,
    @Inject(MAT_DIALOG_DATA) public data: McpPreviewData,
    private snackbar: DfSnackbarService,
    private dialog: MatDialog,
    private server: McpServerApiService
  ) {}

  /** By tool; empty until the server has answered, or where it cannot. */
  served = new Map<string, Served>();
  private details = new Map<string, McpToolDetails>();

  /** Opens on top, so closing it leads back to this list. */
  tryIt(tool: string): void {
    openTry(this.dialog, {
      store: this.store,
      tool,
      as: this.store.who()?.id,
    });
  }

  get store(): McpEditorStore {
    return this.data.store;
  }

  ngOnInit(): void {
    this.store.isSystemMcp ? this.buildSystem() : this.buildMcp();
    this.stats = this.store.catalogStats();
    this.lazyEngaged = this.stats.lazy;
    // lazy_mode contract is 'auto'|'on'|'off' (parseMcpConfig normalizes).
    this.lazyAuto = this.store.cfg.lazyMode === 'auto';
    if (this.lazyEngaged) this.view = 'first';
    this.server.toolDetails(this.store).subscribe(tools => {
      this.details = new Map(tools.map(tool => [tool.name, tool]));
      this.served = new Map(tools.map(tool => [tool.name, servedOf(tool)]));
      if (this.store.isSystemMcp) {
        if (tools.length) this.showSystem(tools);
        return;
      }
      const named = tools.filter(({ name }) =>
        /(^|_)(metric|query)_/.test(name)
      );
      if (!named.length) return;
      this.namedTools = false;
      this.groups.push({
        label: `From the semantic catalog (${named.length})`,
        items: named,
      });
    });
  }

  /* ------------------------------ mcp ------------------------------ */
  private buildMcp(): void {
    const s = this.store;
    const cfg = s.cfg;
    const disabled = cfg.disabledTools;
    const eff = s.effective();
    const style = eff.effectiveStyle;
    const rows = s.rows();
    const liveRows = rows.filter(
      (r): r is { name: string; svc: McpBackendService } => !!r.svc
    );
    const activeDbs = liveRows
      .map(r => r.svc)
      .filter(v => v.active && v.kind === 'db');
    const activeFiles = liveRows
      .map(r => r.svc)
      .filter(v => v.active && v.kind === 'file');

    // Global group: always-served globals + the aggregators the daemon registers.
    const aggregators = aggregatorsFor(activeDbs.length, activeFiles.length);
    const served = GLOBAL_TOOLS.filter(t => !disabled.has(t.verb));
    const itemOf = ({ verb, description }: McpToolDef): PreviewItem => ({
      name: verb,
      description,
    });
    const globalItems = served.filter(t => !t.agentsOnly).map(itemOf);
    for (const t of aggregators) {
      if (!disabled.has(t.verb)) {
        globalItems.push({ name: t.verb, description: t.description });
      }
    }
    this.groups.push({
      label: `Global (${globalItems.length})`,
      items: globalItems,
    });
    const agentItems = served.filter(t => t.agentsOnly).map(itemOf);
    if (agentItems.length) {
      this.groups.push({
        label: `In addition for agents with a key of their own (${agentItems.length})`,
        items: agentItems,
      });
    }

    // Database group.
    const dbItems: PreviewItem[] = [];
    if (activeDbs.length > 0) {
      if (style === 'merged') {
        for (const v of dbVerbs(cfg)) {
          const reach = verbReach(v.verb, cfg, s.backendServices);
          if (reach.on.length === 0) continue;
          dbItems.push({
            name: v.verb,
            description: v.description,
            meta: whereOf(reach.on, reach.total),
          });
        }
        this.groups.push({
          label: `Databases (${dbItems.length})`,
          items: dbItems,
        });
      } else {
        for (const db of activeDbs) {
          for (const v of dbVerbs(cfg)) {
            if (isVerbServed(cfg, db.name, v.verb)) {
              dbItems.push({
                name: emittedDbToolName('prefixed', db.name, v.verb),
                description: v.description,
              });
            }
          }
        }
        this.groups.push({
          label: `Databases (${dbItems.length})`,
          items: dbItems,
        });
      }
    }

    // File group: merged style shares one verb across the file services, the
    // same way databases do, so the names lose their service prefix.
    const fileItems: PreviewItem[] = [];
    if (activeFiles.length > 0) {
      if (style === 'merged') {
        for (const v of verbsFor('file')) {
          const on = activeFiles
            .filter(f => isVerbServed(cfg, f.name, v.verb))
            .map(f => f.name);
          if (on.length === 0) continue;
          fileItems.push({
            name: v.verb,
            description: v.description,
            meta: whereOf(on, activeFiles.length),
          });
        }
        this.groups.push({
          label: `File storage (${fileItems.length})`,
          items: fileItems,
        });
      } else {
        for (const f of activeFiles) {
          for (const v of verbsFor('file')) {
            if (isVerbServed(cfg, f.name, v.verb)) {
              fileItems.push({
                name: toolKey(f.name, v.verb),
                description: v.description,
              });
            }
          }
        }
        this.groups.push({
          label: `File storage (${fileItems.length})`,
          items: fileItems,
        });
      }
    }

    // Custom group.
    const customItems: PreviewItem[] = (cfg.customTools ?? [])
      .filter((t: any) => isCustomToolServed(cfg, t))
      .map((t: any) => ({
        name: t.name ?? '',
        description: t.description ?? '',
      }));
    if (customItems.length > 0) {
      this.groups.push({
        label: `Custom (${customItems.length})`,
        items: customItems,
      });
    }

    /* ----------------------- Excluded — always present ----------------------- */
    // 1. Not exposed (aggregate).
    const unexposed = s.backendServices.filter(
      b => !cfg.exposedServices.includes(b.name)
    );
    if (unexposed.length > 0) {
      const names = unexposed.map(u => u.name);
      const shown = names.slice(0, 3).join(', ');
      const more = names.length > 3 ? `, +${names.length - 3} more` : '';
      this.excluded.push({ name: shown + more, reason: 'not exposed' });
    }
    // 1b. Server-wide read-only switch.
    if (cfg.allowWrites === false) {
      const hidden = (cfg.customTools ?? []).filter(
        (t: any) =>
          t?.enabled !== false &&
          t?.enabled !== 0 &&
          isWriteCapableCustomTool(t)
      ).length;
      this.excluded.push({
        name: 'write & execute tools' + (hidden ? ` + ${hidden} custom` : ''),
        reason: 'writes are off for this server',
      });
    }
    // 2. Inactive exposed services.
    for (const r of liveRows) {
      if (!r.svc.active) {
        this.excluded.push({ name: r.name, reason: 'service inactive' });
      }
    }
    // 3. Orphans — exposed entries matching no live service.
    for (const r of rows) {
      if (!r.svc) {
        this.excluded.push({
          name: r.name,
          reason: 'no service with this name exists',
        });
      }
    }
    // 4. Curation: whole groups off per service; loose per-tool offs (prefixed).
    for (const r of liveRows) {
      if (!r.svc.active) continue;
      for (const g of groupsOf(cfg, r.svc.kind)) {
        const st = groupState(r.svc, g, disabled);
        if (st === 'off') {
          this.excluded.push({
            name: `${r.name} · ${g.label.toLowerCase()}`,
            reason: 'turned off',
          });
        } else if (
          st === 'part' &&
          (style === 'prefixed' || r.svc.kind === 'file')
        ) {
          for (const v of g.verbs) {
            if (disabled.has(toolKey(r.name, v.verb))) {
              this.excluded.push({
                name: toolKey(r.name, v.verb),
                reason: 'turned off',
              });
            }
          }
        }
      }
    }
    // 5. Merged: verbs off in every exposed database.
    if (style === 'merged' && activeDbs.length > 0) {
      for (const v of dbVerbs(cfg)) {
        // Already covered by the server-wide "writes are off" entry.
        if (cfg.allowWrites === false && WRITE_VERBS.has(v.verb)) continue;
        const reach = verbReach(v.verb, cfg, s.backendServices);
        if (reach.on.length === 0) {
          this.excluded.push({
            name: v.verb,
            reason: 'turned off in every exposed database',
          });
        }
      }
    }
    // 6. Aggregators absent below two databases.
    if (activeDbs.length < 2) {
      this.excluded.push({
        name: 'cross-database aggregators',
        reason: 'served only with two or more databases',
      });
    }
    // 6b. The semantic catalog is opt-in.
    if (activeDbs.length > 0 && !cfg.semanticCatalog) {
      this.excluded.push({
        name: SEMANTICS_TOOL.verb,
        reason: 'the semantic catalog is off',
        settings: true,
      });
    }
    // 7. Disabled globals / aggregators (bare names).
    for (const t of GLOBAL_TOOLS) {
      if (disabled.has(t.verb)) {
        this.excluded.push({ name: t.verb, reason: 'turned off' });
      }
    }
    for (const t of aggregators) {
      if (disabled.has(t.verb)) {
        this.excluded.push({ name: t.verb, reason: 'turned off' });
      }
    }
    // 8. Disabled custom tools.
    for (const t of cfg.customTools ?? []) {
      if (t?.enabled === false || t?.enabled === 0) {
        this.excluded.push({
          name: t.name ?? '',
          reason: 'turned off',
        });
      }
    }

    this.namedTools = cfg.semanticTools && activeDbs.length > 0;
    this.total = s.totalTools();
  }

  /* --------------------------- system_mcp --------------------------- */
  private buildSystem(): void {
    const s = this.store;
    const disabled = s.cfg.disabledTools;
    const all = systemMcpTools(s.draftsOnly);
    this.showSystem(all.filter(t => !disabled.has(t.name)));
    for (const t of all) {
      if (disabled.has(t.name)) {
        this.excluded.push({ name: t.name, reason: 'turned off' });
      }
    }
  }

  private showSystem(served: PreviewItem[]): void {
    this.groups = [{ label: `System API (${served.length})`, items: served }];
    this.total = served.length;
  }

  /* ------------------------------ view ------------------------------ */
  firstResponseItems(): PreviewItem[] {
    return LAZY_FACADE_TOOLS.map(t => ({
      name: t.verb,
      description: t.description,
    }));
  }

  /** Built once: *ngFor needs identity-stable arrays between CD passes. */
  private readonly firstResponseGroups: PreviewGroup[] = [
    {
      label: `Discovery tools (${LAZY_FACADE_TOOLS.length})`,
      items: this.firstResponseItems(),
    },
  ];

  visibleGroups(): PreviewGroup[] {
    if (this.lazyEngaged && this.view === 'first') {
      return this.firstResponseGroups;
    }
    return this.groups;
  }

  /* trackBy on stable keys, so open tooltips/DOM survive CD passes. */
  readonly trackByLabel = (_: number, g: PreviewGroup): string => g.label;
  readonly trackByItemName = (_: number, i: PreviewItem): string => i.name;
  readonly trackByArgument = (_: number, a: Argument): string => a.name;
  readonly trackByExcluded = (_: number, i: ExcludedItem): string =>
    `${i.name}|${i.reason}`;

  tokenLabel(): string {
    const src = this.stats.source === 'server' ? '' : ' (estimate)';
    return `${formatTokens(this.stats.tokens)} tokens per turn${src}`;
  }

  lazyLabel(): string {
    if (!this.lazyEngaged) {
      return `${formatKb(this.stats.bytes)}, sent in full`;
    }
    // Engaged + not auto means lazy_mode 'on' (always on-demand).
    const how = this.lazyAuto ? 'auto' : 'always on';
    return `on demand (${how}): ${formatKb(this.stats.facadeBytes)} first instead of ${formatKb(this.stats.bytes)}`;
  }

  /** How an agent reaches the full catalog through the facade. */
  readonly lazyFlow =
    'Agents call search_tools to find a tool, describe_tool for its schema, ' +
    'then call_tool to run it; fetch_more pages long results.';

  copyJson(): void {
    const list = this.visibleGroups()
      .flatMap(g => g.items)
      .map(({ name, description }) => {
        const { inputSchema, ...tool } = this.details.get(name) ?? {
          description,
        };
        return {
          name,
          description: tool.description,
          ...(inputSchema ? { inputSchema } : {}),
        };
      });
    const json = JSON.stringify(list, null, 2);
    navigator.clipboard?.writeText(json).catch(() => undefined);
    this.snackbar.openSnackBar('tools/list JSON copied.', 'success');
  }

  close(): void {
    this.dialogRef.close();
  }
}
