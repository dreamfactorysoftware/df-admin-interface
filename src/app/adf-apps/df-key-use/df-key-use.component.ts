import { Clipboard } from '@angular/cdk/clipboard';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  OnChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { Params, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { Subscription, catchError, forkJoin, last, of, take } from 'rxjs';
import { AccessRow } from 'src/app/shared/access/access-rule';
import { inText } from 'src/app/shared/calls/when';
import { NO_TESTS } from 'src/app/shared/calls/activity-params';
import { countBy, countText } from 'src/app/shared/calls/call-counts';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfCallContextService } from 'src/app/shared/calls/df-call-context.service';
import { Call, Page, Used } from 'src/app/shared/calls/calls.types';
import {
  DfCallCountsService,
  daysAgo,
} from 'src/app/shared/calls/df-call-counts.service';
import { DfCallsService } from 'src/app/shared/calls/df-calls.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { recordedSince } from 'src/app/shared/calls/call-words';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import {
  AddressReply,
  DfKeyAddressesService,
} from '../df-key-addresses/key-addresses.service';
import { KEY_CALL_DAYS, sinceKey } from '../df-manage-apps/key-calls.service';
import type { KeyFigures } from '../df-key-state/df-key-state.component';
import {
  AddressUse,
  PersonalUse,
  addressUse,
  couldRead,
  personalUse,
  tablesRead,
} from './key-use';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { exactTime } from '../key-control/key-state';
import { isPrivate } from 'src/app/shared/utilities/local-address';
import { KeyDays, tooLittle, verdictOf } from './key-verdict';

/** So many answers are looked at for personal data. */
const MOST_CALLS = 1000;

type Figures = Pick<
  KeyFigures,
  'calls' | 'rows' | 'refused' | 'limited' | 'tests'
>;

/** One column of the table: 24 hours, which midnight does not cut, or 7
 *  days. */
interface Period {
  id: 'today' | 'week';
  /** The same period in Activity. */
  params: Params;
  figures: Figures | null;
  addresses: AddressUse | null;
  personal: PersonalUse | null;
}

/** What a key was used for, in 24 hours and in 7 days: how often, from where, and
 *  whether personal data was in the answers. */
@Component({
  selector: 'df-key-use',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    NgFor,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './df-key-use.component.html',
  styleUrls: ['./df-key-use.component.scss'],
})
export class DfKeyUseComponent implements OnChanges {
  @Input({ required: true }) appId!: number;
  /** Calls from before belong to another key that had this number. */
  @Input() created: string | null | undefined = null;
  /** Of the 7 days, counted where the state of the key is. */
  @Input({ required: true }) week!: KeyFigures;
  /** Another number reads again. */
  @Input() version = 0;
  /** For the summary: what the page knows of the key itself, line by line. */
  @Input() about: string[] = [];

  private counts = inject(DfCallCountsService);
  private calls = inject(DfCallsService);
  private from = inject(DfKeyAddressesService);
  private callers = inject(DfCallersService);
  private context = inject(DfCallContextService);
  private transloco = inject(TranslocoService);
  private clipboard = inject(Clipboard);
  private snackbar = inject(DfSnackbarService);
  private destroyRef = inject(DestroyRef);
  private reading = new Subscription();
  private readFor?: number;

  private shownWeek = signal<KeyFigures | null>(null);
  private dayStart = signal(new Date());
  private today = signal<Figures | null>(null);
  private replies = signal<Partial<Record<Period['id'], AddressReply | null>>>(
    {}
  );
  /** What was used, for the comparison. Undefined until it is read. */
  private used = signal<Pick<KeyDays, 'since' | 'week'> | null | undefined>(
    undefined
  );
  private usedToday = signal<Used[]>([]);
  /** Undefined until they are read, null when they could not be. */
  private answers = signal<Page<Call> | null | undefined>(undefined);

  /** There were more answers than were looked at. */
  readonly newest = computed(() => {
    const page = this.answers();
    return page && page.before !== null
      ? page.rows.length.toLocaleString('en-US')
      : '';
  });

  readonly periods = computed((): Period[] => {
    const start = this.dayStart();
    const rows = this.answers()?.rows;
    const { today, week } = this.replies();
    const personal = (calls?: Call[]) => (calls ? personalUse(calls) : null);
    return [
      {
        id: 'today',
        params: {
          key: this.appId,
          since: `${start.toISOString().slice(0, 19)}Z`,
        },
        figures: this.today(),
        addresses: addressUse(today ?? null),
        personal: personal(rows?.filter(({ at }) => at >= start)),
      },
      {
        id: 'week',
        params: { key: this.appId },
        figures: this.shownWeek(),
        addresses: addressUse(week ?? null),
        personal: personal(rows),
      },
    ];
  });

  private readonly mine =
    inject(DfSystemConfigDataService).environment.client?.ipAddress ?? '';
  /** Calls come from the address that the reader has here, too. In a private
   *  network that says little about who called. */
  readonly shared = computed(() =>
    isPrivate(this.mine) &&
    this.replies().week?.resource?.some(
      ({ address, calls }) => address === this.mine && calls
    )
      ? this.mine
      : ''
  );

  /** Nobody ever called from another one: then an address tells nothing. */
  readonly oneForAll = computed(() => {
    const week = this.replies().week;
    const called = (week?.resource ?? []).filter(({ calls }) => calls);
    return !!this.shared() && !week?.meta?.truncated && called.length === 1;
  });

  /** One sentence about the last 24 hours, once everything it compares is read. */
  readonly verdict = computed(() => {
    const [used, answers, { week }] = [
      this.used(),
      this.answers(),
      this.replies(),
    ];
    if (!used || answers === undefined || week === undefined) return null;
    const verdict = verdictOf({
      ...used,
      start: this.dayStart(),
      today: this.usedToday(),
      addresses: week,
      calls: answers?.before === null ? answers.rows : null,
      shared: this.shared(),
    });
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(`apps.use.verdict.${key}`, params);
    if (!verdict) {
      const why = tooLittle({
        ...used,
        start: this.dayStart(),
        today: this.usedToday(),
      });
      // Its first day and not the start of the log is why.
      const fresh =
        why?.key === 'days' &&
        used.since.getTime() === parseDfDate(this.created)?.getTime();
      return (
        why && {
          odd: false,
          // It says since when calls are recorded.
          dated: why.key === 'days' && !fresh,
          text: t(`untold.${fresh ? 'fresh' : why.key}`, {
            n: why.n,
            since: inText(used.since),
          }),
        }
      );
    }
    const { odd, compared } = verdict;
    const list = new Intl.ListFormat(this.transloco.getActiveLang());
    return {
      odd: !!odd.length,
      text: odd.length
        ? t('odd', {
            what: list.format(odd.map(({ key, params }) => t(key, params))),
          })
        : t('usual', {
            what: list.format(compared.map(what => t(`compared.${what}`))),
          }),
    };
  });

  /** The tables of today. Empty while not every call of today was read. */
  private readonly read = computed(() => {
    const page = this.answers();
    if (!page) return [];
    const { rows, before } = page;
    const start = this.dayStart();
    return before !== null && rows[rows.length - 1]?.at >= start
      ? []
      : tablesRead(rows.filter(({ at }) => at >= start));
  });
  /** "loan: 40 rows, no personal data" */
  readonly readToday = computed(() => {
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(`apps.use.read.${key}`, params);
    return this.read().map(({ table, rows, real, masked, unknown }) => ({
      table,
      text: [
        t(rows === 1 ? 'row' : 'rows', { n: rows.toLocaleString('en-US') }),
        ...(real.length ? [t('real', { names: real.join(', ') })] : []),
        ...(masked.length ? [t('masked', { names: masked.join(', ') })] : []),
        ...(unknown
          ? [t('unknown')]
          : real.length || masked.length
            ? []
            : [t('none')]),
      ].join(', '),
    }));
  });
  /** What the key may read. Null until it is read, or when that failed. */
  private readonly within = signal<{
    access: AccessRow[];
    personal: Map<string, Map<string, string[]>>;
  } | null>(null);
  readonly unread = computed(() => {
    const within = this.within();
    return within && this.read().length
      ? couldRead(within.access, within.personal, this.read())
          .map(({ table, columns }) =>
            this.transloco.translate<string>('apps.use.read.of', {
              table,
              names: columns.join(', '),
            })
          )
          .join('; ')
      : '';
  });
  /** Once, wherever it is said. */
  readonly since = computed(() => {
    const verdict = this.verdict();
    return verdict && 'dated' in verdict && verdict.dated
      ? ''
      : (this.shownWeek()?.since ?? '');
  });

  /** What the key could have read besides, once it read something today. */
  private readWithin(appId: number): void {
    if (!this.read().length) return;
    this.reading.add(
      forkJoin([this.callers.all().pipe(take(1)), this.context.personal()])
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(both => {
          const access = both?.[0].find(({ keyId }) => keyId === appId)?.rows;
          const personal = both?.[1];
          this.within.set(access && personal ? { access, personal } : null);
        })
    );
  }

  readonly noTests = NO_TESTS;
  readonly has = computed(() => {
    const periods = this.periods();
    const called = this.shownWeek()?.calls !== '0';
    return {
      rows: called,
      addresses: called && periods.some(p => p.addresses),
      personal: called && periods.some(p => p.personal),
      tests: periods.some(p => p.figures?.tests),
    };
  });

  ngOnChanges(): void {
    const { appId } = this;
    this.shownWeek.set(this.week);
    const created = parseDfDate(this.created);
    const dayStart = sinceKey(daysAgo(1), created);
    const since = sinceKey(daysAgo(KEY_CALL_DAYS), created);
    this.dayStart.set(dayStart);
    this.reading.unsubscribe();
    this.reading = new Subscription();
    this.used.set(undefined);
    if (appId !== this.readFor) {
      this.readFor = appId;
      this.within.set(null);
      this.replies.set({});
      this.answers.set(undefined);
    }
    this.reading.add(
      this.counts
        .read({ appId, since: dayStart }, { tests: true })
        .pipe(
          last(),
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(counted => {
          this.usedToday.set(counted?.rows ?? []);
          if (counted?.rows.some(row => row.ok || row.refused || row.failed)) {
            this.readWeek(appId, since);
          }
          const count = counted && countBy(counted.rows, 'key').get(appId);
          const text = (n = 0, atLeast = !!counted?.atLeast) =>
            n ? countText(n, atLeast) : '';
          this.today.set(
            counted && {
              calls: text(count?.calls) || '0',
              rows: text(count?.rows) || '0',
              refused: text(count?.refused),
              limited: text(count?.limited),
              tests: text(count?.tests, counted.tests === 'atLeast'),
            }
          );
        })
    );
    if (this.week.calls === '0') return;
    for (const [id, start] of [
      ['today', dayStart],
      ['week', since],
    ] as const) {
      this.reading.add(
        this.from
          .read(appId, start)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(reply =>
            this.replies.update(all => ({ ...all, [id]: reply }))
          )
      );
    }
    this.reading.add(
      this.calls
        .collect(
          paging =>
            this.calls.calls({
              appId,
              since,
              console: false,
              ...paging,
            }),
          MOST_CALLS
        )
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(page => {
          this.answers.set(page);
          this.readWithin(appId);
        })
    );
  }

  /** Only for a key that was used today: the others have nothing to compare. */
  private readWeek(appId: number, since: Date): void {
    this.reading.add(
      this.calls
        .summary({ appId, since })
        .pipe(
          catchError(() => of(null)),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(week => {
          const from = week && recordedSince(week);
          this.used.set(
            week && !week.truncated && from
              ? { week: week.rows, since: from > since ? from : since }
              : null
          );
        })
    );
  }

  /** For whoever asks what the key was used for. */
  private summary(): string {
    const t = (key: string, params = {}) =>
      this.transloco.translate<string>(`apps.summary.${key}`, params);
    const [today, week] = this.periods();
    const calls = ({ id, figures }: Period) =>
      figures && [
        t(id, { calls: figures.calls, rows: figures.rows }),
        ...(figures.refused ? [t('refused', { n: figures.refused })] : []),
      ];
    const page = this.answers();
    const answered = page?.rows.filter(({ outcome }) => outcome === 'ok') ?? [];
    const tables = (reads: boolean) => [
      ...new Set(
        answered.flatMap(({ verb, table }) =>
          table && (verb === 'GET') === reads ? [table] : []
        )
      ),
    ];
    const last = page?.rows[0];
    return [
      ...this.about,
      last
        ? t(last.clientIp ? 'lastFrom' : 'last', {
            when: exactTime(last.at),
            from: last.clientIp,
          })
        : `${t('lastCall')} ${
            this.week.last ||
            this.transloco.translate('apps.facts.noneSince', {
              since: this.week.known,
            })
          }`,
      last && last !== answered[0] && answered[0]
        ? t('lastAnswered', { when: exactTime(answered[0].at) })
        : '',
      calls(today)?.join(', '),
      calls(week)?.join(', '),
      ...(['read', 'changed'] as const).map(key => {
        const names = tables(key === 'read').join(', ');
        return names && t(key, { names });
      }),
      ...this.readToday().map(({ table, text }) =>
        t('readToday', { table, text })
      ),
      this.unread() && t('could', { names: this.unread() }),
      this.newest() && t('newest', { n: this.newest() }),
      this.verdict()?.text,
      this.oneForAll() &&
        this.transloco.translate<string>('apps.use.oneForAll', {
          address: this.shared(),
        }),
      this.since(),
    ]
      .filter(Boolean)
      .join('\n');
  }

  copySummary(): void {
    if (this.clipboard.copy(this.summary())) {
      this.snackbar.openSnackBar('apps.summary.copied', 'success');
    }
  }

  /** The list below says which columns, table by table. */
  named = ({ id }: Period): boolean =>
    id === 'today' && !!this.readToday().length;

  trackTable = (_: number, { table }: { table: string }) => table;
  trackPeriod = (_: number, { id }: Period) => id;
}
