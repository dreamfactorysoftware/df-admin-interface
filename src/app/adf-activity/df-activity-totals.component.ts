import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@ngneat/transloco';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { Subject, debounceTime } from 'rxjs';
import { DfEmptyStateComponent } from '../shared/components/df-empty-state/df-empty-state.component';
import { DfSkeletonComponent } from '../shared/components/df-skeleton/df-skeleton.component';
import { DfNewsService } from '../shared/news/df-news.service';
import { joinRepeats } from '../shared/news/news.logic';
import { RECORDS } from '../shared/news/records';
import {
  Answer,
  ApiAnswer,
  ApiUse,
  Change,
  KeyUse,
  RecordType,
} from '../shared/news/news.types';
import { saveRawAsFile } from '../shared/utilities/file';
import {
  KeyFilter,
  changeWords,
  matchesKey,
  needsLook,
  shortTime,
  sortKeys,
  toCsv,
} from './activity.logic';

type View = 'calls' | 'changes';

interface KeyLine {
  key: KeyUse;
  note: string;
  used: string;
  /** Where the last call went, and how it ended if it did not work. */
  usedOn: string;
  refused: string;
  look: boolean;
  services: string;
}
interface ApiLine {
  api: ApiUse;
  bars: Array<{ height: number; title: string }>;
  summary: string;
}
interface ChangeLine {
  change: Change;
  when: string;
  what: string;
  details: string[];
  more: number;
}

const DAY = 86_400_000;
const PAGE = 50;
const DETAILS = 3;
const NOBODY = 'unknown';
/** Bars are 24px high. A day with calls is never invisible. */
const BAR = 24;

/** The calls a person sent with this key from these pages. */
function ownNote({ calls, others }: KeyUse): string {
  const own = (calls ?? 0) - (others.calls ?? 0);
  return own > 0 ? `${own.toLocaleString('en-US')} sent from here` : '';
}

/** What a server without logs of single calls and changes can say: totals per
 *  key and API, and the latest change of each record. */
@UntilDestroy()
@Component({
  selector: 'df-activity-totals',
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
    DfEmptyStateComponent,
    DfSkeletonComponent,
  ],
  templateUrl: './df-activity-totals.component.html',
  styleUrls: ['./df-activity-totals.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DfActivityTotalsComponent implements OnInit {
  private news = inject(DfNewsService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly keyFilters: Array<[KeyFilter, string]> = [
    ['all', 'All'],
    ['today', 'Used today'],
    ['refused', 'Refused'],
    ['unused', 'Never used'],
  ];

  readonly view = signal<View>('calls');
  readonly days = signal(7);
  readonly show = signal<KeyFilter>('all');
  readonly find = signal('');
  readonly by = signal('');
  readonly type = signal<RecordType | ''>('');
  readonly shown = signal(PAGE);

  private now = signal(new Date());
  readonly keys = signal<(Answer<KeyUse> & { counted: boolean }) | null>(null);
  readonly apis = signal<ApiAnswer | null>(null);
  readonly changes = signal<Answer<Change> | null>(null);

  readonly missing = computed(() =>
    (this.view() === 'calls'
      ? [...(this.keys()?.missing ?? []), ...(this.apis()?.missing ?? [])]
      : (this.changes()?.missing ?? [])
    ).join(', ')
  );

  // ─── Calls ────────────────────────────────────────────────────────────

  /** Without the installer's keys that nobody uses. */
  private allKeys = computed(() =>
    sortKeys(
      (this.keys()?.rows ?? []).filter(k => !k.builtIn || k.lastUsedAt),
      this.now()
    )
  );
  readonly keyCounts = computed(() => {
    const own = this.allKeys().filter(k => !k.builtIn);
    return Object.fromEntries(
      this.keyFilters.map(([f]) => [
        f,
        own.filter(k => matchesKey(k, f, this.now())).length,
      ])
    );
  });
  readonly keyLines = computed(() => {
    const now = this.now();
    const text = this.find().trim().toLowerCase();
    if (!this.anyKeys()) return [];
    return this.allKeys()
      .filter(
        k =>
          matchesKey(k, this.show(), now) &&
          (this.show() === 'all' || !k.builtIn) &&
          k.name.toLowerCase().includes(text)
      )
      .map(
        (key): KeyLine => ({
          key,
          note: key.builtIn
            ? key.name === 'admin'
              ? 'this interface'
              : 'built in'
            : !key.active
              ? key.calledWhileStopped
                ? 'stopped, still being called'
                : 'stopped'
              : ownNote(key),
          used: shortTime(key.lastUsedAt, now),
          usedOn: [
            key.lastService,
            (key.lastStatus ?? 0) >= 400 && `answered ${key.lastStatus}`,
          ]
            .filter(Boolean)
            .join(', '),
          refused: shortTime(key.lastDeniedAt, now),
          look: needsLook(key, now),
          services: key.services
            .map(s => `${s.label} ${s.requests.toLocaleString('en-US')}`)
            .join(', '),
        })
      );
  });
  readonly anyKeys = computed(() => this.allKeys().some(k => !k.builtIn));

  /** Older servers do not count calls per API. */
  readonly hasApiCalls = computed(() => {
    const answer = this.apis();
    return (
      !answer ||
      (answer.counted && !(answer.missing.length && !answer.rows.length))
    );
  });
  readonly apiLines = computed(() => {
    const answer = this.apis();
    if (!answer) return [];
    // One scale for all rows, so that a busy API looks busy.
    const top = Math.max(1, ...answer.rows.flatMap(r => r.days));
    const labels = answer.dates.map(dayLabel);
    return answer.rows.map((api): ApiLine => {
      const busiest = Math.max(...api.days);
      return {
        api,
        bars: api.days.map((n, i) => ({
          height: n ? Math.max(2, Math.round((n / top) * BAR)) : 0,
          title: `${labels[i]}: ${calls(n)}`,
        })),
        summary: api.calls
          ? `${labels[0]} to ${labels[labels.length - 1]}, most on ${
              labels[api.days.indexOf(busiest)]
            }: ${calls(busiest)}`
          : 'No calls',
      };
    });
  });

  // ─── Changes ──────────────────────────────────────────────────────────

  readonly people = computed(() => {
    const all = new Map<string, string>();
    for (const { by } of this.changes()?.rows ?? []) {
      all.set(by?.ref ?? NOBODY, by?.name ?? 'Not recorded');
    }
    // A link may ask for somebody who changed nothing in this period.
    const asked = this.by();
    if (asked && !all.has(asked)) all.set(asked, asked);
    return [...all].sort((a, b) => a[1].localeCompare(b[1]));
  });
  readonly types = computed(() => {
    const all = new Set((this.changes()?.rows ?? []).map(c => c.type));
    const asked = this.type();
    if (asked) all.add(asked);
    return [...all].map(
      t =>
        [t, RECORDS[t].many[0].toUpperCase() + RECORDS[t].many.slice(1)] as [
          RecordType,
          string,
        ]
    );
  });
  private changeRows = computed(() => {
    const text = this.find().trim().toLowerCase();
    return joinRepeats(
      (this.changes()?.rows ?? []).filter(
        c =>
          (!this.by() || (c.by?.ref ?? NOBODY) === this.by()) &&
          (!this.type() || c.type === this.type()) &&
          `${c.name} ${c.key} ${c.by?.name ?? ''}`.toLowerCase().includes(text)
      )
    );
  });
  readonly changeCount = computed(() => this.changeRows().length);
  readonly changeLines = computed(() =>
    this.changeRows()
      .slice(0, this.shown())
      .map(
        (change): ChangeLine => ({
          change,
          when: shortTime(change.at, this.now()),
          what: changeWords(change),
          details: change.details.slice(0, DETAILS),
          more: Math.max(0, change.details.length - DETAILS),
        })
      )
  );
  readonly filtered = computed(
    () => !!(this.find().trim() || this.by() || this.type())
  );

  private typed$ = new Subject<string>();

  ngOnInit(): void {
    this.typed$
      .pipe(debounceTime(300), untilDestroyed(this))
      .subscribe(q => this.go({ q: q || null }));
    this.route.queryParams.pipe(untilDestroyed(this)).subscribe(q => {
      const days = Number(q['days']) === 30 ? 30 : 7;
      const view: View = q['view'] === 'changes' ? 'changes' : 'calls';
      const show = this.keyFilters.find(([f]) => f === q['show']);
      const same = this.view() === view && this.days() === days;
      this.view.set(view);
      this.days.set(days);
      this.show.set(show?.[0] ?? 'all');
      this.find.set(String(q['q'] ?? ''));
      this.by.set(String(q['by'] ?? ''));
      this.type.set(q['type'] in RECORDS ? q['type'] : '');
      this.shown.set(PAGE);
      if (!same || !this.loadedFor(view)) this.load();
    });
  }

  /** Filters live in the address: they survive a reload and can be sent on. */
  go(change: Params): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: change,
      queryParamsHandling: 'merge',
      replaceUrl: !('view' in change),
    });
  }

  setFind(text: string): void {
    this.find.set(text);
    this.shown.set(PAGE);
    this.typed$.next(text);
  }

  setView(view: View): void {
    this.go({ view: view === 'calls' ? null : view, q: null });
  }

  clear(): void {
    this.go({ q: null, by: null, type: null, show: null });
  }

  refresh(): void {
    this.news.forget();
    this.load();
  }

  createKey(): void {
    void this.router.navigate(['/api-connections/api-keys/create']);
  }

  createApi(): void {
    void this.router.navigate(['/api-connections/api-types/database/create']);
  }

  more(): void {
    this.shown.update(n => n + PAGE);
  }

  exportKeys(): void {
    this.save('keys', [
      [
        'Key',
        'Active',
        'Last call (UTC)',
        'Last API',
        'Last status',
        'Last refused (UTC)',
        'Calls in 30 days',
        'Busiest APIs in 30 days',
      ],
      ...this.keyLines().map(({ key, services }) => [
        key.name,
        key.active ? 'yes' : 'no',
        iso(key.lastUsedAt),
        key.lastService,
        key.lastStatus,
        iso(key.lastDeniedAt),
        key.calls,
        services,
      ]),
    ]);
  }

  exportApis(): void {
    const answer = this.apis();
    if (!answer) return;
    this.save('apis', [
      [
        'API',
        ...answer.dates.map(d => d.toISOString().slice(0, 10)),
        'Calls',
        'Refused',
        'Errors',
      ],
      ...answer.rows.map(a => [
        a.label,
        ...a.days,
        a.calls,
        a.refused,
        a.errors,
      ]),
    ]);
  }

  exportChanges(): void {
    this.save('changes', [
      ['Time (UTC)', 'Who', 'Change', 'Name', 'Times', 'Details'],
      ...this.changeRows().map(c => [
        iso(c.at),
        c.by?.ref ?? '',
        changeWords(c),
        c.name,
        c.count,
        c.details.join('; '),
      ]),
    ]);
  }

  trackKey = (_: number, l: KeyLine): number => l.key.id;
  trackApi = (_: number, l: ApiLine): string => l.api.name;
  trackChange = (_: number, l: ChangeLine): string => l.change.id;
  trackFirst = (_: number, e: [string, string]): string => e[0];
  trackIndex = (i: number): number => i;

  private loadedFor(view: View): boolean {
    return view === 'calls' ? !!this.apis() : !!this.changes();
  }

  private load(): void {
    this.now.set(new Date());
    const days = this.days();
    if (this.view() === 'calls') {
      this.news
        .keys()
        .pipe(untilDestroyed(this))
        .subscribe(keys => this.keys.set(keys));
      this.news
        .apiCalls(days)
        .pipe(untilDestroyed(this))
        .subscribe(apis => days === this.days() && this.apis.set(apis));
    } else {
      this.news
        .changes(new Date(Date.now() - days * DAY))
        .pipe(untilDestroyed(this))
        .subscribe(rows => days === this.days() && this.changes.set(rows));
    }
  }

  private save(name: string, rows: Array<Array<string | number | null>>): void {
    const day = new Date().toISOString().slice(0, 10);
    saveRawAsFile(toCsv(rows), `${name}-${day}.csv`, 'csv');
  }
}

function calls(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'call' : 'calls'}`;
}
/** The server counts days in UTC. */
function dayLabel(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
function iso(date: Date | null): string {
  return date ? date.toISOString().slice(0, 19).replace('T', ' ') : '';
}
