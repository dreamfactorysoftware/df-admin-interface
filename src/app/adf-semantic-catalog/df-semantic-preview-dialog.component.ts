import { NgFor, NgIf } from '@angular/common';
import { Component, Inject, OnDestroy, OnInit, inject } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, catchError, map, of, throwError } from 'rxjs';
import { TableReadersService } from 'src/app/adf-data-explorer/services/table-readers.service';
import {
  ReaderSources,
  connectionsOf,
} from 'src/app/adf-data-explorer/table-readers';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfLineService } from 'src/app/shared/shell/df-line.service';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { askAs } from 'src/app/shared/live/ask-as';
import {
  SemanticEntry,
  SemanticMcpServer,
  SemanticPreviewBlock,
  Translate,
  requestUrl,
  serverMessage,
} from './semantic-catalog';
import { DfSemanticReachComponent } from './df-semantic-reach.component';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import { catalogReach } from './semantic-reach';

export interface SemanticPreviewDialogData {
  service: string;
  /** Who gets how much of it. */
  servers: SemanticMcpServer[] | null;
  entries: SemanticEntry[];
}

/** How long a copy button says "Copied". */
const COPIED_MS = 2000;

interface Receiver {
  id: number;
  name: string;
  apiKey: string;
}

/**
 * "What agents receive": the exact `semantics` block that MCP get_data_model
 * hands an agent for this database, by the key it uses, and the request that
 * returns the same block. It begins with a key that receives something, first
 * of the agent somebody comes from.
 */
@Component({
  selector: 'df-semantic-preview-dialog',
  standalone: true,
  templateUrl: './df-semantic-preview-dialog.component.html',
  styleUrls: ['./df-semantic-preview-dialog.component.scss'],
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
    DfSemanticReachComponent,
    DfSkeletonComponent,
  ],
})
export class DfSemanticPreviewDialogComponent implements OnInit, OnDestroy {
  private api = inject(SemanticCatalogApiService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);

  private address = inject(DfServerAddressService);

  private readers = inject(TableReadersService);
  private palette = inject(DfLineService);
  private reading?: Subscription;

  /** Keys that a server with this catalog lets in. */
  receivers: Receiver[] = [];
  /** Null: an administrator, who is sent all of it. */
  receiver: Receiver | null = null;
  /** The MCP tool with the same answer. */
  tool: string | null = null;
  loading = true;
  error = '';
  /** '' = nothing is approved yet, so agents receive no block. */
  json = '';
  copied: 'json' | 'url' | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: SemanticPreviewDialogData
  ) {}

  get url(): string {
    return requestUrl(
      {
        method: 'GET',
        path: `${encodeURIComponent(this.data.service)}/_spec`,
        query: { model: 'semantics' },
      },
      this.address.origin()
    );
  }

  ngOnInit(): void {
    this.address.load().subscribe();
    const [server] = this.sending;
    if (server) {
      this.api
        .catalogTool(server, this.data.service)
        .subscribe(tool => (this.tool = tool));
    }
    if (!this.data.entries.length || !this.sending.length) return this.load();
    this.readers
      .sources()
      .pipe(catchError(() => of(null)))
      .subscribe(sources => {
        this.receivers = sources ? this.receiversOf(sources) : [];
        const served = sources ? this.servedKeys(sources) : new Set();
        this.receiver =
          this.receivers.find(({ name }) => served.has(name)) ??
          this.receivers[0] ??
          null;
        this.load();
      });
  }

  private get sending(): SemanticMcpServer[] {
    return (this.data.servers ?? []).filter(s => s.semanticCatalog);
  }

  /** Those of the server that was open last come first. */
  private receiversOf(sources: ReaderSources): Receiver[] {
    const visited = this.palette
      .recent()
      .map(address => Number(/^\/ai\/mcp\/(\d+)/.exec(address)?.[1]));
    const rank = (id: number) => visited.indexOf(id) + 1 || Infinity;
    const servers = this.sending
      .flatMap(({ id }) => sources.servers?.find(s => s.id === id) ?? [])
      .sort((a, b) => (rank(a.id) < rank(b.id) ? -1 : 1));
    const ids = new Set(
      servers.flatMap(server =>
        connectionsOf(sources, server)
          .filter(({ by }) => by === 'key')
          .map(({ id }) => id)
      )
    );
    return [...ids].flatMap(id => {
      const key = sources.keys?.find(k => k.id === id);
      return key?.apiKey ? [key] : [];
    });
  }

  /** Names of the keys whose role lets something of the catalog through. */
  private servedKeys(sources: ReaderSources): Set<string> {
    const { service, entries } = this.data;
    return new Set(
      this.sending
        .flatMap(({ id }) => sources.servers?.find(s => s.id === id) ?? [])
        .flatMap(s => catalogReach(sources, s, service, entries) ?? [])
        .filter(({ count }) => count > 0)
        .flatMap(({ keys }) => keys)
    );
  }

  choose(receiver: Receiver | null): void {
    this.receiver = receiver;
    this.load();
  }

  load() {
    this.loading = true;
    this.error = '';
    this.reading?.unsubscribe();
    const { service } = this.data;
    const block$ = this.receiver
      ? askAs(
          `${BASE_URL}/${encodeURIComponent(service)}/_spec?model=semantics`,
          this.receiver.apiKey
        ).pipe(
          map(
            ({ body }) =>
              (body as { semantics?: SemanticPreviewBlock | null } | null)
                ?.semantics ?? null
          ),
          // The role may not read it; the line above offers to allow it.
          catchError(err =>
            err.status === 401 || err.status === 403
              ? of(null)
              : throwError(() => err)
          )
        )
      : this.api.preview(service);
    this.reading = block$.subscribe({
      next: (block: SemanticPreviewBlock | null) => {
        this.json = block ? JSON.stringify({ semantics: block }, null, 2) : '';
        this.loading = false;
      },
      error: err => {
        this.error = serverMessage(err, this.t);
        this.loading = false;
      },
    });
  }

  copy(what: 'json' | 'url') {
    const text = what === 'json' ? this.json : this.url;
    this.copied = this.clipboard.copy(text) ? what : null;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.copied = null), COPIED_MS);
  }

  trackId = (_: number, { id }: Receiver) => id;

  ngOnDestroy(): void {
    this.reading?.unsubscribe();
    clearTimeout(this.timer);
  }

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);
}
