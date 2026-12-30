/** The databases whose own column comments could tell agents what the columns
 *  mean, for as long as somebody has not looked through them. */
import { NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { SemanticCatalogApiService } from 'src/app/adf-semantic-catalog/semantic-catalog-api.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { savedApis } from './mcp-context.service';
import { McpPaidService } from './mcp-paid.service';
import { McpEditorStore } from './mcp-store';

/** More would be a list to work through, not an offer. */
const MOST = 3;

@Component({
  selector: 'df-mcp-comments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, RouterLink],
  template: `
    <p *ngFor="let api of found(); trackBy: trackName">
      {{ api.label }} has {{ api.count }} column
      {{ api.count === 1 ? 'comment' : 'comments' }}.
      <a
        [routerLink]="[catalog, api.name]"
        [queryParams]="{ server: store.service.id }"
        data-testid="mcp-comments"
        >Review them for agents</a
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
export class DfMcpCommentsComponent implements OnInit {
  @Input({ required: true }) store!: McpEditorStore;

  private api = inject(SemanticCatalogApiService);
  private paid = inject(McpPaidService);
  readonly catalog = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
  readonly found = signal<
    Array<{ name: string; label: string; count: number }>
  >([]);

  ngOnInit(): void {
    const databases = savedApis(this.store)
      .filter(api => api.kind === 'db' && !this.paid.asksFirst(api))
      .slice(0, MOST);
    if (!databases.length) return;
    forkJoin(
      databases.map(({ name, label }) =>
        // Only counts; nothing is added. An older server has no catalog.
        this.api.seedDryRun(name).pipe(
          map(({ entries }) => ({ name, label, count: entries?.length ?? 0 })),
          catchError(() => of({ name, label, count: 0 }))
        )
      )
    ).subscribe(all => this.found.set(all.filter(({ count }) => count)));
  }

  readonly trackName = (_: number, { name }: { name: string }) => name;
}
