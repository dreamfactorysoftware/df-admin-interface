import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Observable, catchError, map, of, switchMap } from 'rxjs';
import { countBy, countText } from 'src/app/shared/calls/call-counts';
import { knownSince } from 'src/app/shared/calls/call-words';
import { zoneText } from 'src/app/shared/calls/when';
import {
  DfCallCountsService,
  daysAgo,
} from 'src/app/shared/calls/df-call-counts.service';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ApiPort, ApiRow } from 'src/app/shared/setup/setup.types';
import { DfApiHealthService } from '../df-home-health/df-api-health.service';
import { newsTime } from '../news-time';
import { HomeColumn, homeCell, needsMask } from './home-cells';

const PAGE = 12;
const DAYS = 7;

const COLUMNS: Array<{ id: HomeColumn; port: ApiPort }> = [
  { id: 'who', port: 'key' },
  { id: 'personal', port: 'mask' },
  { id: 'limit', port: 'limit' },
  { id: 'agents', port: 'mcp' },
];

interface ApiCalls {
  calls: number;
  refused: number;
  errors: number;
  /** Errors of the reader, signed in without a key. */
  ownErrors?: number;
  /** Held back by a rate limit; missing where the server does not say. */
  limited?: number;
  /** Somebody tried it from these pages. */
  tested?: boolean;
  /** Per day; only the statistics know them. */
  days?: number[];
}

interface Calls {
  of: Map<string, ApiCalls>;
  atLeast: boolean;
  /** Since when they are known, where that is not the whole period. */
  since: string;
  /** APIs younger than the period; their calls begin there. */
  madeAt?: Map<string, Date>;
}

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

  private counts = inject(DfCallCountsService);
  private me = inject(DfUserDataService).userData?.id;
  private health = inject(DfApiHealthService);
  private transloco = inject(TranslocoService);
  private news = inject(DfNewsService);

  readonly zone = zoneText();
  /** undefined = on its way, null = this instance does not count calls. */
  readonly calls = toSignal(this.readCalls().pipe(catchError(() => of(null))));

  private readCalls(): Observable<Calls | null> {
    const since = daysAgo(DAYS);
    return this.counts.perApi(since).pipe(
      switchMap(counted =>
        counted
          ? of<Calls>({
              of: new Map(
                [...countBy(counted.rows, 'api')].map(([name, count]) => [
                  name,
                  {
                    ...count,
                    errors: count.failed,
                    ownErrors: counted.rows
                      .filter(
                        ({ service, appId, builtIn, userId }) =>
                          service === name &&
                          (appId === null || builtIn) &&
                          !!this.me &&
                          userId === this.me
                      )
                      .reduce((sum, { failed }) => sum + failed, 0),
                  },
                ])
              ),
              atLeast: counted.atLeast,
              since: knownSince({ since }, counted.recorded),
              madeAt: counted.madeAt,
            })
          : this.news.apiCalls(DAYS).pipe(
              map(({ rows, missing }): Calls | null =>
                rows.length || !missing.length
                  ? {
                      of: new Map(rows.map(row => [row.name, row])),
                      atLeast: false,
                      since: '',
                    }
                  : null
              )
            )
      )
    );
  }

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
      const needs = needsMask(row);
      return (needs ? 1e9 : 0) + (calls?.of.get(row.name)?.calls ?? 0);
    }
    const down = new Set(
      (this.health.check()?.failed ?? []).map(({ id }) => id)
    );
    return shown.map(row => {
      const counted = calls?.of.get(row.name);
      const text = (n = 0) => (n ? countText(n, calls?.atLeast) : '');
      const most = Math.max(1, ...(counted?.days ?? []));
      return {
        id: row.id,
        name: row.name,
        label: row.label,
        link: row.link,
        since: calls?.madeAt?.get(row.name)?.toISOString(),
        total: text(counted?.calls),
        refused: text(counted?.refused),
        onlyTested: !counted?.calls && !!counted?.tested,
        errors: this.errorText(counted, calls?.atLeast),
        down: down.has(row.id) ? this.downText(row.name) : '',
        limited: text(counted?.limited),
        bars: counted?.days?.map(n => Math.max(2, Math.round((n / most) * 18))),
        cells: this.columns().map(({ id }) => ({
          id,
          ...homeCell(row, id),
        })),
      };
    });
  });

  /** "4 errors, 3 by you" */
  private errorText(counted: ApiCalls | undefined, atLeast?: boolean): string {
    const { errors: n = 0, ownErrors: own = 0 } = counted ?? {};
    if (!n) return '';
    const t = (key: string, params: object) =>
      this.transloco.translate(key, params);
    const errors = t(n === 1 ? 'home.errorsOne' : 'home.errors', {
      n: countText(n, atLeast),
    });
    if (!own) return errors;
    return own === n
      ? t('home.byYou', { errors })
      : t('home.someByYou', { errors, n: own });
  }

  private downText(name: string): string {
    const since = this.health.failingSince()[name];
    return since
      ? this.transloco.translate('home.downSince', {
          when: newsTime(since, new Date(), this.transloco.getActiveLang()),
        })
      : this.transloco.translate('home.down');
  }

  /** A table with personal data has something to compare. */
  readonly canCompare = computed(
    () => !!this.setup.state()?.rows.some(row => row.personal?.columns)
  );
  readonly meeting = signal<'busy' | 'failed' | null>(null);
  private injector = inject(Injector);

  async openMeeting(): Promise<void> {
    if (this.meeting() === 'busy') return;
    this.meeting.set('busy');
    try {
      const { openMeetingPage } = await import('./meeting-page');
      const opened = await openMeetingPage(
        this.injector,
        this.setup.state()?.rows ?? []
      );
      this.meeting.set(opened ? null : 'failed');
    } catch {
      this.meeting.set('failed');
    }
  }

  trackRow = (_: number, row: { id: number }) => row.id;
  trackIndex = (index: number) => index;
  trackColumn = (_: number, column: { id: string }) => column.id;
}
