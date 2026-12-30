import { NgFor, NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfEmptyStateComponent } from 'src/app/shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { ROUTES } from 'src/app/shared/types/routes';
import { SemanticCatalogApiService } from './semantic-catalog-api.service';
import {
  SemanticMcpServer,
  SemanticOverviewRow,
  exposesService,
  overviewTotals,
} from './semantic-catalog';
import { isLeaving } from 'src/app/shared/utilities/route';

interface IndexRow {
  service: string;
  label: string;
  /** Only when the label does not already say it: two can share a label. */
  apiName: string | null;
  /** What waits for review: drafts, and entries that are out of date. */
  drafts: number;
  stale: number;
  approved: number;
  /** MCP servers that send this catalog; null until the list is in. */
  agents: string | null;
}

/** Fewer databases than this are found faster by looking than by typing. */
const SEARCH_ABOVE = 8;

/**
 * The semantic catalogs, one row per database. A server with a single
 * database has nothing to choose from, so it opens that catalog directly.
 */
@Component({
  selector: 'df-semantic-index',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-semantic-index.component.html',
  styleUrls: ['./df-semantic-index.component.scss'],
  imports: [
    NgIf,
    NgFor,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfSkeletonComponent,
  ],
})
export class DfSemanticIndexComponent implements OnInit {
  private api = inject(SemanticCatalogApiService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  readonly base = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
  readonly createLink = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/${ROUTES.DATABASE}/${ROUTES.CREATE}`;

  private overview = signal<SemanticOverviewRow[] | null>(null);
  /** undefined: still loading; null: this user cannot list services. */
  private servers = signal<SemanticMcpServer[] | null | undefined>(undefined);
  error = signal<'missing' | 'forbidden' | 'failed' | null>(null);
  query = signal('');

  readonly loading = computed(() => !this.overview() && !this.error());
  readonly showAgents = computed(() => this.servers() !== null);

  /** Databases with something to review first, then by name. */
  readonly rows = computed<IndexRow[]>(() => {
    const sending = this.servers()?.filter(
      s => s.isActive && s.semanticCatalog
    );
    return (this.overview() ?? [])
      .map(row => {
        const totals = overviewTotals(row);
        const label = row.label || row.service;
        return {
          service: row.service,
          label,
          apiName:
            label.toLowerCase() === row.service.toLowerCase()
              ? null
              : row.service,
          drafts: totals.draft + totals.stale,
          stale: totals.stale,
          approved: totals.approved,
          agents: sending
            ? sending
                .filter(s => exposesService(s, row.service))
                .map(s => s.label)
                .join(', ')
            : null,
        };
      })
      .sort(
        (a, b) =>
          Number(b.drafts > 0) - Number(a.drafts > 0) ||
          a.label.localeCompare(b.label, undefined, {
            numeric: true,
            sensitivity: 'base',
          }) ||
          a.service.localeCompare(b.service)
      );
  });

  readonly searchable = computed(() => this.rows().length > SEARCH_ABOVE);

  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return q
      ? this.rows().filter(
          r =>
            r.label.toLowerCase().includes(q) ||
            r.service.toLowerCase().includes(q)
        )
      : this.rows();
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set(null);
    // Leaving the page must drop the answer: it may navigate.
    this.api
      .overview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: rows => {
          if (isLeaving(this.router)) return;
          if (rows.length === 1) {
            // replaceUrl: Back then leaves the catalog instead of returning
            // here and being sent forward again.
            this.router.navigate([this.base, rows[0].service], {
              replaceUrl: true,
            });
            return;
          }
          this.overview.set(rows);
        },
        error: err =>
          this.error.set(
            err?.status === 404
              ? 'missing'
              : err?.status === 403
                ? 'forbidden'
                : 'failed'
          ),
      });
    this.api
      .mcpServers()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(servers => this.servers.set(servers));
  }

  trackByService = (_: number, row: IndexRow) => row.service;
}
