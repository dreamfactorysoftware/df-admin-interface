import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { TranslocoModule } from '@ngneat/transloco';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatTabsModule } from '@angular/material/tabs';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { API_KEY_HEADER } from 'src/app/shared/constants/http-headers';
import { DfSecretComponent } from '../df-secret/df-secret.component';

/**
 * A selectable identity the request can run as. Lets the card switch which key
 * (and, by extension, which role's scope) the snippets authenticate with, so
 * the same card proves "what a read-only key sees" vs "what an admin key sees".
 */
export interface ArtifactKeyOption {
  /** Already-translated display label, e.g. "Read-only demo key". */
  label: string;
  /** The literal API key value embedded in the snippets. */
  apiKey: string;
  /** Optional role name shown as a hint beside the label. */
  role?: string;
  /** A table its role can read; default: the card's sample table. */
  table?: string;
}

/** Framework/tab identity for the emitted copy events and per-block state. */
export type ArtifactBlock =
  | 'baseUrl'
  | 'authHeader'
  | 'curl'
  | 'javascript'
  | 'python'
  | 'mcp';

export type ArtifactFormat = 'json' | 'xml';

/**
 * A working request for one API: base URL, key header, and the same call as
 * curl, JavaScript, Python and an MCP client configuration. The host passes
 * the key; without one the snippets carry a placeholder.
 */
@Component({
  selector: 'df-artifact-card',
  templateUrl: './df-artifact-card.component.html',
  styleUrls: ['./df-artifact-card.component.scss'],
  standalone: true,
  imports: [
    DfSecretComponent,
    NgIf,
    NgFor,
    TranslocoModule,
    MatTabsModule,
    MatSelectModule,
    MatFormFieldModule,
    MatButtonModule,
    MatIconModule,
  ],
})
export class DfArtifactCardComponent {
  /** The service whose API this card proves. Drives the derived base URL. */
  @Input() serviceName = '';
  /**
   * Fully-qualified service base, e.g. `https://host/api/v2/db`. When omitted
   * it is derived from the current origin + `/api/v2/{serviceName}`.
   */
  @Input() baseUrl?: string;
  /** The literal API key embedded in the snippets. Absent => placeholder + CTA. */
  @Input() apiKey?: string;
  /** Table the sample request reads from. */
  @Input() sampleTable = 'your_table';
  /** The database is empty, so the sample path names no real table. */
  @Input() noTables = false;
  /**
   * Optional role/key switcher options. With 0-1 entries the switcher collapses
   * to the single `apiKey`; with 2+ it becomes a live `mat-select`.
   */
  @Input() keys: ArtifactKeyOption[] = [];
  /**
   * Optional override for the MCP endpoint the config block points at.
   * Defaults to `{baseUrl}/_mcp` (sibling of `_table` / `_schema`).
   */
  @Input() mcpUrl?: string;

  /** Fired when the "create one" affordance is used (no key present). */
  @Output() createKey = new EventEmitter<void>();
  /** Fired after a block is copied, carrying which block. */
  @Output() copied = new EventEmitter<ArtifactBlock>();

  /** Selected key value; null until a switcher choice is made. */
  selectedKey: string | null = null;
  /** Response format applied to the REST snippets. */
  format: ArtifactFormat = 'json';
  /** The block most recently copied, for the transient "Copied" state. */
  copiedBlock: ArtifactBlock | null = null;

  readonly headerName = API_KEY_HEADER;
  readonly tabs = ['curl', 'javascript', 'python', 'mcp'] as const;

  private readonly origin =
    typeof window !== 'undefined' && window.location
      ? window.location.origin
      : '';
  private copyTimer?: ReturnType<typeof setTimeout>;

  /** Normalized switcher options: caller list, else one synthesized from apiKey. */
  get keyOptions(): ArtifactKeyOption[] {
    if (this.keys?.length) {
      return this.keys;
    }
    if (this.apiKey) {
      return [{ label: 'Default key', apiKey: this.apiKey }];
    }
    return [];
  }

  get hasKey(): boolean {
    return this.keyOptions.length > 0;
  }

  /** The key literal to embed, or a placeholder when none exists yet. */
  get activeKey(): string {
    if (!this.hasKey) {
      return 'YOUR_API_KEY';
    }
    const chosen = this.keyOptions.find(k => k.apiKey === this.selectedKey);
    return (chosen ?? this.keyOptions[0]).apiKey;
  }

  /** A table the chosen key can read. */
  get activeTable(): string {
    return (
      this.keyOptions.find(k => k.apiKey === this.activeKey)?.table ??
      this.sampleTable
    );
  }

  /** Service base with any trailing slash trimmed. */
  get resolvedBase(): string {
    const explicit = (this.baseUrl ?? '').replace(/\/+$/, '');
    if (explicit) {
      return explicit;
    }
    return `${this.origin}${BASE_URL}/${this.serviceName}`;
  }

  /** The exact URL the sample request hits. */
  get endpointUrl(): string {
    return `${this.resolvedBase}/_table/${this.activeTable}?limit=5`;
  }

  get resolvedMcpUrl(): string {
    return (this.mcpUrl ?? `${this.resolvedBase}/_mcp`).replace(/\/+$/, '');
  }

  get acceptHeader(): string {
    return this.format === 'xml' ? 'application/xml' : 'application/json';
  }

  get curlSnippet(): string {
    return [
      `curl -X GET '${this.endpointUrl}' \\`,
      `  -H 'Accept: ${this.acceptHeader}' \\`,
      `  -H '${this.headerName}: ${this.activeKey}'`,
    ].join('\n');
  }

  get javascriptSnippet(): string {
    const parse = this.format === 'xml' ? 'text' : 'json';
    return [
      `const res = await fetch('${this.endpointUrl}', {`,
      `  headers: {`,
      `    'Accept': '${this.acceptHeader}',`,
      `    '${this.headerName}': '${this.activeKey}',`,
      `  },`,
      `});`,
      `const data = await res.${parse}();`,
      `console.log(data);`,
    ].join('\n');
  }

  get pythonSnippet(): string {
    const read = this.format === 'xml' ? 'res.text' : 'res.json()';
    return [
      `import requests`,
      ``,
      `res = requests.get(`,
      `    '${this.endpointUrl}',`,
      `    headers={`,
      `        'Accept': '${this.acceptHeader}',`,
      `        '${this.headerName}': '${this.activeKey}',`,
      `    },`,
      `)`,
      `print(${read})`,
    ].join('\n');
  }

  /**
   * MCP-client config (streamable-HTTP form). Drops straight into a Claude /
   * Cursor `mcpServers` block; the service's CRUD ops arrive as scoped tools,
   * governed by the same RBAC as the REST key.
   */
  get mcpSnippet(): string {
    const serverName = `dreamfactory-${this.serviceName || 'service'}`;
    return [
      `{`,
      `  "mcpServers": {`,
      `    "${serverName}": {`,
      `      "type": "http",`,
      `      "url": "${this.resolvedMcpUrl}",`,
      `      "headers": {`,
      `        "${this.headerName}": "${this.activeKey}"`,
      `      }`,
      `    }`,
      `  }`,
      `}`,
    ].join('\n');
  }

  snippet(tab: DfArtifactCardComponent['tabs'][number]): string {
    switch (tab) {
      case 'curl':
        return this.curlSnippet;
      case 'javascript':
        return this.javascriptSnippet;
      case 'python':
        return this.pythonSnippet;
      case 'mcp':
        return this.mcpSnippet;
    }
  }

  onCopy(block: ArtifactBlock, text: string): void {
    this.clipboard.copy(text);
    this.copiedBlock = block;
    this.copied.emit(block);
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => {
      this.copiedBlock = null;
    }, 1600);
  }

  trackByLabel(_index: number, option: ArtifactKeyOption): string {
    return option.apiKey;
  }

  constructor(private clipboard: Clipboard) {}
}
