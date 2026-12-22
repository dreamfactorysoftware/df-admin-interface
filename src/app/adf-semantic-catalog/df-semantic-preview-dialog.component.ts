import { NgIf } from '@angular/common';
import { Component, Inject, OnDestroy, OnInit, inject } from '@angular/core';
import { Clipboard } from '@angular/cdk/clipboard';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import {
  SemanticPreviewBlock,
  Translate,
  requestUrl,
  serverMessage,
} from './semantic-catalog';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';

export interface SemanticPreviewDialogData {
  service: string;
}

/** How long a copy button says "Copied". */
const COPIED_MS = 2000;

/**
 * "View as JSON": the exact `semantics` block MCP get_data_model hands an
 * agent for this database, and the request that returns the same block.
 */
@Component({
  selector: 'df-semantic-preview-dialog',
  standalone: true,
  templateUrl: './df-semantic-preview-dialog.component.html',
  styleUrls: ['./df-semantic-preview-dialog.component.scss'],
  imports: [
    NgIf,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    TranslocoPipe,
    DfSkeletonComponent,
  ],
})
export class DfSemanticPreviewDialogComponent implements OnInit, OnDestroy {
  private api = inject(SemanticCatalogApiService);
  private clipboard = inject(Clipboard);
  private transloco = inject(TranslocoService);

  readonly url: string;
  loading = true;
  error = '';
  /** '' = nothing is approved yet, so agents receive no block. */
  json = '';
  copied: 'json' | 'url' | null = null;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(@Inject(MAT_DIALOG_DATA) public data: SemanticPreviewDialogData) {
    this.url = requestUrl(
      {
        method: 'GET',
        path: `${encodeURIComponent(data.service)}/_spec`,
        query: { model: 'semantics' },
      },
      window.location.origin
    );
  }

  ngOnInit(): void {
    this.load();
  }

  load() {
    this.loading = true;
    this.error = '';
    this.api.preview(this.data.service).subscribe({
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

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  private readonly t: Translate = (key, params) =>
    this.transloco.translate(`semanticCatalog.${key}`, params);
}
