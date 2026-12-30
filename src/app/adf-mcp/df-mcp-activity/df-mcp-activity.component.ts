/**
 * Activity tab: the single tool calls and the data they led to, where the
 * server keeps them; then who called and which tools they used, from the usage
 * report, which only counts. A tool can be turned off right where its calls are.
 */
import { DatePipe, NgFor, NgIf } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, forkJoin, of, switchMap } from 'rxjs';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { ROLE_ROUTE } from '../df-mcp-access/df-mcp-access-editor.component';
import type { McpTab } from '../df-mcp-details/df-mcp-details.component';
import { DfMcpToolCallsComponent } from '../df-mcp-tool-calls/df-mcp-tool-calls.component';
import { openTry } from '../df-mcp-try/df-mcp-try.component';
import { DfMcpAccessApiService, McpAccess } from '../mcp-access-api.service';
import { McpAgentApiService } from '../mcp-agent-api.service';
import { McpEditorStore } from '../mcp-store';
import {
  CallerActivity,
  McpUsage,
  ToolActivity,
  clientCalls,
  clientRows,
  newestFirst,
  toolActivity,
} from '../mcp-usage-view';

@Component({
  selector: 'df-mcp-activity',
  standalone: true,
  imports: [
    DatePipe,
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    RouterLink,
    DfMcpToolCallsComponent,
  ],
  templateUrl: './df-mcp-activity.component.html',
  styleUrls: ['./df-mcp-activity.component.scss'],
})
export class DfMcpActivityComponent implements OnChanges {
  @Input({ required: true }) store!: McpEditorStore;
  @Output() goToTab = new EventEmitter<McpTab>();

  readonly roleRoute = ROLE_ROUTE;
  state: 'loading' | 'ready' | 'empty' | 'failed' = 'loading';
  callers: CallerActivity[] = [];
  tools: ToolActivity[] = [];
  /** Moves when a test may have added a tool call. */
  version = 0;
  private reading?: Subscription;

  constructor(
    private api: McpAgentApiService,
    private accessApi: DfMcpAccessApiService,
    private callersApi: DfCallersService,
    private dialog: MatDialog
  ) {}

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    const { id, name } = this.store.service;
    this.reading?.unsubscribe();
    this.state = 'loading';
    this.reading = forkJoin({
      usage: this.api.clientUsage({ id, name }),
      errors: this.api.clientErrors({ id, name }),
      access: this.accessApi.access({ id, name }),
      keys: this.callersApi.all().pipe(catchError(() => of(null))),
    })
      .pipe(
        switchMap(read =>
          forkJoin({
            read: of(read),
            console: this.api.usage(id, { app_id: consoleApp(read.keys) }),
            signedIn: clientRows(read.usage).some(r => r.client_id)
              ? this.api.usage(id, {
                  client_id: clientRows(read.usage).find(r => r.client_id)!
                    .client_id!,
                })
              : of(null),
          })
        )
      )
      .subscribe(({ read, console, signedIn }) => {
        const { usage, errors, access, keys } = read;
        if (!usage) {
          this.state = 'failed';
          return;
        }
        const calls = clientCalls(usage);
        this.tools = toolActivity(usage, errors, console);
        this.callers = callersOf(usage, access, keys, signedIn);
        this.state = calls || this.callers.length ? 'ready' : 'empty';
      });
  }

  /** Tools a client gets and nobody has called. */
  get unused(): number {
    const used = this.tools.filter(t => this.store.isServedTool(t.name));
    return Math.max(0, this.store.savedTotalTools() - used.length);
  }

  try(tool: string): void {
    openTry(this.dialog, {
      store: this.store,
      tool,
      as: this.store.who()?.id,
    })
      .afterClosed()
      .subscribe(() => this.version++);
  }

  readonly trackByName = (_: number, row: { name: string }): string => row.name;
}

function consoleApp(keys: Caller[] | null): number {
  return keys?.find(k => k.name === 'admin' && !k.roleId)?.keyId ?? 1;
}

function callersOf(
  usage: McpUsage,
  access: McpAccess | null,
  keys: Caller[] | null,
  signedIn: McpUsage | null
): CallerActivity[] {
  const used = new Set((usage.by_app ?? []).map(r => r.app_id));
  const rows: CallerActivity[] = (access?.roles ?? [])
    .filter(role => role.requests > 0 || role.denied > 0)
    .map(role => ({
      roleId: /^#\d+$/.test(role.name) ? null : role.role_id,
      // The report knows a deleted role only by its number.
      name: /^#\d+$/.test(role.name) ? `Role ${role.name}, deleted` : role.name,
      through: (keys ?? [])
        .filter(k => k.roleId === role.role_id && used.has(k.keyId))
        .map(k => k.name)
        .join(', '),
      calls: role.requests,
      refused: role.denied,
      last: parseDfDate(role.last_seen),
    }));
  const admins = (signedIn?.by_role ?? []).find(r => !r.role_id);
  if (admins) {
    rows.push({
      roleId: null,
      name: 'Administrators',
      through: clientRows(signedIn)
        .map(r => r.client_name)
        .filter(name => !!name)
        .join(', '),
      calls: Number(admins.requests),
      refused: 0,
      last: null,
    });
  }
  return newestFirst(rows);
}
