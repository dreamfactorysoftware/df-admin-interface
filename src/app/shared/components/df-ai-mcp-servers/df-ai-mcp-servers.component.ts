import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, Input, OnInit, inject } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoModule } from '@ngneat/transloco';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { ROUTES } from 'src/app/shared/types/routes';
import {
  DfPickerListComponent,
  PickerId,
  PickerItem,
} from '../df-picker-list/df-picker-list.component';

interface McpServerRow {
  id: number;
  name: string;
  label?: string;
}

const toItem = (s: McpServerRow): PickerItem => ({
  // The form stores the API name; labels are free text and need not be unique.
  id: s.name,
  label: s.label || s.name,
  code: s.label && s.label !== s.name ? s.name : undefined,
});

@Component({
  selector: 'df-ai-mcp-servers',
  standalone: true,
  imports: [CommonModule, RouterLink, DfPickerListComponent, TranslocoModule],
  template: `
    <ng-container *transloco="let t; read: 'aiMcpServers'">
      <div class="ai-head">
        <h2>{{ t('title') }}</h2>
        <span *ngIf="servers.length">
          {{
            selected.length
              ? t('some', { selected: selected.length, n: servers.length })
              : t('all', { n: servers.length })
          }}
        </span>
        <a [routerLink]="mcpCreateLink" class="mcp-servers__action">{{
          t('connect')
        }}</a>
      </div>
      <p class="ai-note" *ngIf="loading">{{ t('loading') }}</p>
      <p class="ai-note bad" *ngIf="failed">{{ t('failed') }}</p>
      <p class="ai-note" *ngIf="!loading && !failed && !servers.length">
        {{ t('empty') }}
      </p>
      <p class="ai-note" *ngIf="servers.length > 0">
        {{ t(selected.length ? 'onlyThese' : 'nonePicked') }}
      </p>
      <df-picker-list
        *ngIf="!loading && servers.length > 0"
        [noun]="t('noun')"
        testId="mcp-servers"
        [items]="items"
        [selected]="selected"
        [truncated]="truncated"
        [remoteSearch]="searchServers"
        (toggle)="toggle($event)"></df-picker-list>
    </ng-container>
  `,
  styles: ["@use '../df-ai-section';"],
})
export class DfAiMcpServersComponent implements OnInit {
  /** Service form. Reads/writes config.mcpServers as a JSON array of MCP
   *  service NAMES (strings, not ids). */
  @Input({ required: true }) form!: FormGroup;

  private http = inject(HttpClient);

  loading = true;
  failed = false;
  servers: McpServerRow[] = [];
  items: PickerItem[] = [];
  /** True when the server capped the load; the picker then searches server-side. */
  truncated = false;

  /** The AI > MCP section's create route (/ai/mcp/create): the only create
   *  route df-mcp-route-shim renders the MCP create page for. */
  readonly mcpCreateLink = `/${ROUTES.AI}/${ROUTES.AI_MCP}/${ROUTES.CREATE}`;

  ngOnInit(): void {
    this.http
      .get<{ resource: McpServerRow[]; meta?: { count?: number } }>(
        `${BASE_URL}/system/service`,
        {
          params: {
            filter: 'type = "mcp"',
            fields: 'id,name,label',
            sort: 'name',
            include_count: 'true',
          },
        }
      )
      .subscribe({
        next: res => {
          this.servers = res.resource ?? [];
          this.items = this.servers.map(toItem);
          this.truncated =
            (res.meta?.count ?? this.servers.length) > this.servers.length;
          this.loading = false;
        },
        error: () => {
          this.failed = true;
          this.loading = false;
        },
      });
  }

  /** Server-side search for instances whose MCP list exceeded the load cap. */
  searchServers = (query: string): Observable<PickerItem[]> => {
    const q = query.replace(/["\\%]/g, '');
    return this.http
      .get<{ resource: McpServerRow[] }>(`${BASE_URL}/system/service`, {
        params: {
          fields: 'id,name,label',
          sort: 'name',
          limit: '50',
          filter: `(type = "mcp") and ((name like "%${q}%") or (label like "%${q}%"))`,
        },
      })
      .pipe(map(res => (res.resource ?? []).map(toItem)));
  };

  /** Current mcp_servers list from the form, normalized to service names. */
  get selected(): string[] {
    return this.parse(this.form.get('config.mcpServers')?.value);
  }

  toggle(id: PickerId): void {
    const name = String(id);
    const cur = this.selected;
    const next = cur.includes(name)
      ? cur.filter(x => x !== name)
      : [...cur, name];
    // The server keeps this as text and cannot store a list.
    this.form
      .get('config.mcpServers')
      ?.setValue(next.length ? JSON.stringify(next) : null);
    this.form.markAsDirty();
  }

  /** Backend stores mcp_servers as JSON. The form may hand it back already
   *  decoded (array) or still as a JSON string — handle both. */
  private parse(raw: unknown): string[] {
    if (Array.isArray(raw)) {
      return raw.map(String).filter(s => s.length > 0);
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(String).filter(s => s.length > 0);
        }
      } catch {
        return [];
      }
    }
    return [];
  }
}
