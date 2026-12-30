/**
 * Access section of the Tools tab: which roles can use this MCP server
 * (granted flag, requests, denied and last seen from mcp-access, joined
 * with the real role rows and any API key bound to the role), a one-click
 * Grant for roles seen without one, and the access editor dialog to create
 * a role, add an existing one or edit a role's reach. Role writes are
 * immediate system/role saves — independent of the page's dirty bar.
 */
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { exhaustMap, filter, forkJoin, of } from 'rxjs';
import {
  Connection,
  connectionsOf,
} from 'src/app/adf-data-explorer/table-readers';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import { describeAccess } from 'src/app/shared/access/access-words';
import {
  TranslatableText,
  parseDfDate,
} from 'src/app/shared/utilities/access-usage';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import { AccessEditorMode, serverGrantRows, specsFor } from '../mcp-access';
import {
  DfMcpAccessApiService,
  McpAccess,
  McpApp,
  McpRole,
} from '../mcp-access-api.service';
import { McpContextService, savedApis } from '../mcp-context.service';
import { McpBackendService } from '../mcp-effective';
import { rowsThroughServer, toAccessRows } from '../mcp-reach';
import { McpEditorStore } from '../mcp-store';
import { DfCallerValuesComponent } from 'src/app/shared/access/df-caller-values.component';
import {
  DfRealValuesService,
  RealValues,
  Who,
} from 'src/app/shared/access/df-real-values.service';
import {
  DfMcpAccessEditorComponent,
  McpAccessEditorData,
  ROLE_ROUTE,
} from './df-mcp-access-editor.component';

export interface AccessListRow {
  roleId: number;
  name: string;
  granted: boolean;
  requests: number;
  denied: number;
  lastSeen: Date | null;
  keyName: string | null;
  /** Its only keys are stopped. */
  keyStopped?: boolean;
  /** Keys and people that come in with this role. */
  through?: string;
  /** False for ids mcp-access still reports but that were deleted ("#14"). */
  exists: boolean;
}

/**
 * Roles to list: every role mcp-access reports (granted or seen in the
 * window), plus roles holding a server grant it did not report. Granted
 * first, then by requests.
 */
export function buildAccessRows(
  serviceId: number,
  access: McpAccess | null,
  roles: McpRole[],
  apps: McpApp[]
): AccessListRow[] {
  const keyOf = (id: number) => {
    const app = apps.find(a => a.roleId === id);
    return { keyName: app?.name ?? null, keyStopped: !!app?.stopped };
  };
  const out = new Map<number, AccessListRow>();
  for (const r of access?.roles ?? []) {
    out.set(r.role_id, {
      roleId: r.role_id,
      name: r.name,
      granted: !!r.granted,
      requests: r.requests ?? 0,
      denied: r.denied ?? 0,
      lastSeen: parseDfDate(r.last_seen),
      ...keyOf(r.role_id),
      exists: roles.some(x => x.id === r.role_id),
    });
  }
  for (const role of roles) {
    if (out.has(role.id)) continue;
    if (specsFor(role.rows, [serviceId])[serviceId].level === 'none') continue;
    out.set(role.id, {
      roleId: role.id,
      name: role.name,
      granted: true,
      requests: 0,
      denied: 0,
      lastSeen: null,
      ...keyOf(role.id),
      exists: true,
    });
  }
  return [...out.values()].sort((a, b) =>
    a.granted === b.granted ? b.requests - a.requests : a.granted ? -1 : 1
  );
}

/** "key Portal, Paula signed in", or the stopped key where nobody comes in. */
export function throughRole(
  row: Pick<AccessListRow, 'roleId' | 'keyName' | 'keyStopped'>,
  connections: Connection[]
): string {
  const words = connections
    .filter(c => c.roleIds.includes(row.roleId))
    .map(c => (c.by === 'key' ? `key ${c.name}` : `${c.name} signed in`));
  if (!words.length && row.keyName) {
    words.push(`key ${row.keyName}${row.keyStopped ? ' (stopped)' : ''}`);
  }
  return words.join(', ');
}

interface RoleDoes {
  /** Empty when the server has one API: the words say enough then. */
  api: string;
  words: TranslatableText;
}

@Component({
  selector: 'df-mcp-access',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatDialogModule,
    RouterLink,
    TranslocoPipe,
    DfCallerValuesComponent,
  ],
  templateUrl: './df-mcp-access.component.html',
  styleUrls: ['./df-mcp-access.component.scss'],
})
export class DfMcpAccessComponent implements OnChanges {
  @Input({ required: true }) store!: McpEditorStore;

  readonly roleRoute = ROLE_ROUTE;
  loading = false;
  access: McpAccess | null = null;
  roles: McpRole[] = [];
  apps: McpApp[] = [];
  rows: AccessListRow[] = [];
  granting: number | null = null;
  /** Role -> what it can do through this server, per API. */
  does: Record<number, RoleDoes[]> = {};
  /** Role -> somebody who comes in with it; they all get the same. */
  who: Record<number, Who> = {};
  private known: RealValues | null = null;
  readonly admin: Who = { admin: null, ai: true };
  readonly trackByRole = (_: number, r: AccessListRow): number => r.roleId;

  constructor(
    private api: DfMcpAccessApiService,
    private dialog: MatDialog,
    private snackbar: DfSnackbarService,
    private contexts: McpContextService,
    private readers: TableReadersService,
    private values: DfRealValuesService
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['store']) this.load();
  }

  load(): void {
    const id = this.store?.service?.id;
    if (id == null) return;
    this.loading = true;
    forkJoin({
      access: this.api.access(this.store.service),
      roles: this.api.roles(),
      apps: this.api.apps(),
      sources: this.readers.sources(true),
      values: this.values.read(),
    }).subscribe(({ access, roles, apps, sources, values }) => {
      this.who = {};
      this.known = values;
      for (const caller of values?.callers ?? []) {
        if (caller.roleId && caller.id.startsWith(`mcp:${id}:`)) {
          this.who[caller.roleId] ??= { agent: caller.id };
        }
      }
      this.access = access;
      this.roles = roles;
      this.apps = apps;
      const { savedCfg } = this.store;
      const connections = connectionsOf(sources, {
        name: this.store.service.name,
        asksRole: savedCfg.requireRoleAccess,
        takesKeys: savedCfg.allowApiKeyAuth,
      });
      this.rows = buildAccessRows(id, access, roles, apps).map(row => ({
        ...row,
        through: throughRole(row, connections),
      }));
      this.loading = false;
      this.describe();
    });
  }

  private describe(): void {
    const { store } = this;
    if (store.isSystemMcp) return;
    this.contexts.load(store).subscribe(({ tables }) => {
      const apis = savedApis(store);
      const names = new Map(apis.map(a => [a.id as number, a.name]));
      this.does = {};
      for (const role of this.roles) {
        const rows = toAccessRows(role.rows, names);
        this.does[role.id] = apis.map(api => ({
          api: apis.length > 1 ? api.label || api.name : '',
          words: describeAccess(
            rowsThroughServer(rows, store.savedCfg, api),
            api.name,
            tables.get(api.name) ?? []
          ),
        }));
      }
    });
  }

  get granted(): AccessListRow[] {
    return this.rows.filter(r => r.granted);
  }

  get seen(): AccessListRow[] {
    // There is nothing to grant to a role that was deleted.
    return this.rows.filter(r => !r.granted && r.exists);
  }

  /** Whether the daemon gates connections on a role grant. */
  get requireRoleAccess(): boolean {
    return this.access?.require_role_access ?? this.store.cfg.requireRoleAccess;
  }

  get allowWrites(): boolean {
    return this.store.cfg.allowWrites;
  }

  /** Exposed services the role can be granted (need a service id). */
  backends(): McpBackendService[] {
    return this.store
      .rows()
      .map(r => r.svc)
      .filter((s): s is McpBackendService => !!s && s.id != null);
  }

  /** One click: grant read on this MCP server only. */
  grant(row: AccessListRow): void {
    const role = this.roles.find(r => r.id === row.roleId);
    if (!role) return;
    const rows = serverGrantRows(this.store.service.id, role.rows);
    if (rows.length === 0) return this.load();
    this.granting = row.roleId;
    this.api.patchRoleAccess(role.id, rows).subscribe({
      next: () => {
        this.granting = null;
        this.snackbar.openSnackBar(
          `${row.name} can now connect to this server.`,
          'success'
        );
        this.contexts.load(this.store, true);
        this.load();
      },
      error: err => {
        this.granting = null;
        this.snackbar.openSnackBar(normalizeError(err).message, 'error');
      },
    });
  }

  open(mode: AccessEditorMode, row?: AccessListRow): void {
    const data: McpAccessEditorData = {
      store: this.store,
      mode,
      backends: this.backends(),
      allowWrites: this.allowWrites,
      readAll: mode === 'create',
      roles: this.roles,
      role: row ? this.roles.find(r => r.id === row.roleId) : undefined,
      grantedIds: new Set(this.granted.map(r => r.roleId)),
      values: this.known,
    };
    const ref = this.dialog.open(DfMcpAccessEditorComponent, {
      data,
      ...DF_DIALOG.middle,
      // Unsaved picks must not vanish on a stray click or key.
      disableClose: true,
    });
    const { componentInstance: editor } = ref;
    ref
      .keydownEvents()
      .pipe(
        filter(({ key }) => key === 'Escape' && !editor.saving),
        exhaustMap(() =>
          editor.unsaved
            ? mcpConfirm(this.dialog, {
                title: 'Leave without saving?',
                text: 'What you chose for this role is lost.',
                action: 'Leave',
              })
            : of(true)
        )
      )
      .subscribe(leave => leave && ref.close(editor.done));
    ref.afterClosed().subscribe(saved => {
      if (!saved) return;
      this.contexts.load(this.store, true);
      this.store.touch(); // Connect may now show a created key
      this.load();
    });
  }
}
