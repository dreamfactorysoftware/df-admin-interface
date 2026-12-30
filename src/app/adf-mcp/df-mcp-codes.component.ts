/** Under an answer with short codes in it: what the model cannot know of them,
 *  and the way to the place where somebody says it. */
import { NgIf } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { Observable, Subscription, catchError, map, of, switchMap } from 'rxjs';
import { SemanticCatalogApiService } from 'src/app/adf-semantic-catalog/semantic-catalog-api.service';
import { SemanticEntry } from 'src/app/adf-semantic-catalog/semantic-catalog';
import { ROUTES } from 'src/app/shared/types/routes';
import { McpPaidService } from './mcp-paid.service';

/** Columns that are named one by one. */
const MOST = 3;

interface Said {
  key: string;
  names: string;
  count: number;
}

/** Whether the entry says something of this column. */
export function tells(
  { kind, definition }: Pick<SemanticEntry, 'kind' | 'definition'>,
  table: string,
  column: string
): boolean {
  const targets: Array<{ table?: string; field?: string }> =
    kind === 'term'
      ? [definition?.maps_to ?? {}]
      : kind === 'note'
        ? (definition?.applies_to ?? [])
        : [];
  return targets.some(to => to.table === table && to.field === column);
}

@Component({
  selector: 'df-mcp-codes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIf, RouterLink, TranslocoPipe],
  template: `
    <p *ngIf="said() as s" data-testid="mcp-codes">
      {{
        'codes.' + s.key | transloco: { names: s.names, count: s.count }
      }}&ngsp;<a
        class="df-link"
        [routerLink]="[catalog, api]"
        [queryParams]="{ server }"
        >{{ 'codes.' + s.key + 'Go' | transloco }}</a
      >
    </p>
  `,
  styles: [
    `
      p {
        margin: 0;
      }
    `,
  ],
})
export class DfMcpCodesComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) api = '';
  @Input({ required: true }) table = '';
  @Input({ required: true }) columns: string[] = [];
  /** The server passes on what is approved. */
  @Input() passesOn = false;
  /** The server the answer came from; it leads on the other page. */
  @Input() server?: number;

  readonly catalog = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
  readonly said = signal<Said | null>(null);
  private readonly semantic = inject(SemanticCatalogApiService);
  private readonly paid = inject(McpPaidService);
  private asked?: Subscription;
  private last = '';

  ngOnChanges(): void {
    const now = JSON.stringify([
      this.api,
      this.table,
      this.columns,
      this.passesOn,
    ]);
    if (now === this.last) return;
    this.last = now;
    this.asked?.unsubscribe();
    this.said.set(null);
    if (!this.api || !this.table || !this.columns.length) return;
    // A server without a catalog has no place to lead to.
    this.asked = this.semantic
      .list(this.api)
      .pipe(
        switchMap(entries => this.find(entries)),
        catchError(() => of(null))
      )
      .subscribe(said => this.said.set(said));
  }

  ngOnDestroy(): void {
    this.asked?.unsubscribe();
  }

  private find(entries: SemanticEntry[]): Observable<Said | null> {
    const { api, table, columns } = this;
    const about = (column: string, status?: string) =>
      entries.some(
        entry =>
          (!status || entry.status === status) && tells(entry, table, column)
      );
    const unknown = columns.filter(
      column => !(this.passesOn && about(column, 'approved'))
    );
    if (!unknown.length) return of(null);
    const names = unknown.slice(0, MOST).join(', ');
    const said = (key: string, count = 0): Said => ({ key, names, count });
    if (unknown.every(column => about(column, 'approved'))) {
      return of(said('notSent'));
    }
    const waiting = unknown.filter(column => about(column)).length;
    if (waiting) return of(said('waiting'));
    // Looking for comments reads the whole schema.
    return this.paid.asksFirstBy(api).pipe(
      switchMap(asks =>
        asks
          ? of(0)
          : this.semantic.seedDryRun(api).pipe(
              map(({ entries: found }) => found?.length ?? 0),
              catchError(() => of(0))
            )
      ),
      map(count =>
        count
          ? said(count === 1 ? 'comment' : 'comments', count)
          : said('nothing')
      )
    );
  }
}
