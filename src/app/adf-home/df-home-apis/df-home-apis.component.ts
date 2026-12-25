import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@ngneat/transloco';
import { catchError, map, of } from 'rxjs';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ApiPort, ApiRow } from 'src/app/shared/setup/setup.types';
import { HomeColumn, homeCell } from './home-cells';

const PAGE = 12;
const DAYS = 7;

const COLUMNS: Array<{ id: HomeColumn; port: ApiPort }> = [
  { id: 'who', port: 'key' },
  { id: 'personal', port: 'mask' },
  { id: 'limit', port: 'limit' },
  { id: 'agents', port: 'mcp' },
];

/** Every API with who uses it and what protects it. */
@Component({
  selector: 'df-home-apis',
  templateUrl: './df-home-apis.component.html',
  styleUrls: ['./df-home-apis.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, RouterLink, MatButtonModule, TranslocoPipe],
})
export class DfHomeApisComponent {
  private setup = inject(DfSetupService);
  readonly showAll = signal(false);

  /** undefined = on its way, null = this instance does not count calls. */
  readonly calls = toSignal(
    inject(DfNewsService)
      .apiCalls(DAYS)
      .pipe(
        map(({ rows, missing }) =>
          rows.length || !missing.length
            ? new Map(rows.map(row => [row.name, row]))
            : null
        ),
        catchError(() => of(null))
      )
  );

  /** Only what could be read and what the license has. */
  readonly columns = computed(() => {
    const items = this.setup.state()?.items ?? [];
    return COLUMNS.filter(({ port }) =>
      items.some(item => item.id === port && !item.locked)
    );
  });
  readonly total = computed(() => this.setup.state()?.rows.length ?? 0);
  readonly rows = computed(() => {
    const rows = this.setup.state()?.rows ?? [];
    const calls = this.calls();
    const shown =
      this.showAll() || rows.length <= PAGE
        ? rows
        : // The ones that matter most, when they do not all fit.
          [...rows].sort((a, b) => weight(b) - weight(a)).slice(0, PAGE);
    function weight(row: ApiRow): number {
      const needs = row.steps.mask === 'open' && row.personal?.readable;
      return (needs ? 1e9 : 0) + (calls?.get(row.name)?.calls ?? 0);
    }
    return shown.map(row => {
      const counted = calls?.get(row.name);
      const most = Math.max(1, ...(counted?.days ?? []));
      return {
        id: row.id,
        name: row.name,
        label: row.label,
        link: row.link,
        total: counted?.calls ?? 0,
        bars: counted?.days.map(n => Math.max(2, Math.round((n / most) * 18))),
        cells: this.columns().map(({ id }) => ({ id, ...homeCell(row, id) })),
      };
    });
  });

  trackRow = (_: number, row: { id: number }) => row.id;
  trackColumn = (_: number, column: { id: string }) => column.id;
}
