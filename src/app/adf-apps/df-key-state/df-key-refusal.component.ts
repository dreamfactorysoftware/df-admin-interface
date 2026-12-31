import { NgFor, NgIf } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Subject,
  catchError,
  finalize,
  forkJoin,
  map,
  of,
  switchMap,
} from 'rxjs';
import {
  ACTIONS,
  EVERYTHING,
  tablePath,
  tick,
} from 'src/app/adf-roles/role-rows';
import { Caller } from 'src/app/shared/access/access.types';
import {
  ApiRecord,
  DfApiLookupService,
  tablesIn,
} from 'src/app/shared/components/df-scope-map/api-lookup.service';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from 'src/app/shared/components/df-select-search/df-select-search.component';
import { ROLE_SERVICE_TOKEN } from 'src/app/shared/constants/tokens';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { formatRelativeTime } from 'src/app/shared/utilities/access-usage';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { isAutoProvisionedService } from 'src/app/shared/utilities/user-services';
import { tablesWithout } from '../key-control/key-state';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

interface RoleRecord {
  roleServiceAccessByRoleId?: Array<{
    id: number;
    serviceId: number | null;
    component: string | null;
    verbMask: number;
    requestorMask: number;
    filters?: unknown[] | null;
  }>;
}

/**
 * Why the last call of a key was refused, and the change to its role that
 * would let such a call through. The server records that a call was refused but
 * not what it asked for, so the person names the table.
 */
@Component({
  selector: 'df-key-refusal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    TranslocoPipe,
    DfSearchPipe,
    DfSelectSearchComponent,
  ],
  templateUrl: './df-key-refusal.component.html',
  styleUrls: ['./df-key-refusal.component.scss'],
})
export class DfKeyRefusalComponent implements OnInit {
  @Input({ required: true }) caller!: Caller;
  /** The change is saved. Carries a GET that must work now, if there is one. */
  @Output() fixed = new EventEmitter<string | null>();

  readonly actions = ACTIONS;
  readonly apis = signal<ApiRecord[]>([]);
  readonly api = signal<ApiRecord | null>(null);
  /** Where the refusals of that day were, when that was only one API. */
  readonly refusedAt = signal<string | null>(null);
  readonly action = signal<(typeof ACTIONS)[number]>(ACTIONS[0]);
  /** Null while they are read, and when that failed. */
  readonly tables = signal<string[] | null>(null);
  /** What could not be read: without it nothing can be added. */
  readonly failed = signal<'apis' | 'tables' | null>(null);
  readonly table = signal<string | null>(null);
  readonly saving = signal(false);
  readonly error = signal('');
  /** The other keys that get the same. */
  readonly others = signal('');

  /** What the role does not allow yet in the chosen way. */
  readonly missing = computed(() => {
    const api = this.api();
    return api
      ? tablesWithout(
          this.caller.rows,
          api.name,
          this.tables() ?? [],
          this.action().mask
        )
      : [];
  });

  ago = '';

  private http = inject(HttpClient);
  private lookup = inject(DfApiLookupService);
  private paid = inject(DfPaidReadsService);
  private roles = inject(ROLE_SERVICE_TOKEN);
  private transloco = inject(TranslocoService);
  private destroyRef = inject(DestroyRef);
  private chosen = new Subject<ApiRecord>();

  trackById = (_: number, api: ApiRecord) => api.id;
  trackByValue = (_: number, value: unknown) => value;

  @Input() set callers(all: Caller[]) {
    this.others.set(
      all
        .filter(
          other =>
            other.roleId === this.caller?.roleId &&
            other.keyId !== this.caller?.keyId
        )
        .map(({ name }) => name)
        .join(', ')
    );
  }

  ngOnInit(): void {
    const { lastDeniedAt } = this.caller;
    this.ago = lastDeniedAt
      ? formatRelativeTime(
          lastDeniedAt,
          Date.now(),
          this.transloco.getActiveLang() || 'en'
        )
      : '';
    this.chosen
      .pipe(
        switchMap(({ name }) =>
          this.lookup.paths(name).pipe(
            map(tablesIn),
            catchError(() => of(null))
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(tables => {
        this.tables.set(tables);
        this.failed.set(tables ? null : 'tables');
      });

    forkJoin({
      apis: this.lookup.apis().pipe(
        catchError(() => {
          this.failed.set('apis');
          return of([]);
        })
      ),
      refused: lastDeniedAt ? this.refusedApis(lastDeniedAt) : of([]),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ apis, refused }) => {
        const own = (api: ApiRecord) => Number(isAutoProvisionedService(api));
        const sorted = [...apis]
          .filter(({ isActive }) => isActive)
          .sort(
            (a, b) => own(a) - own(b) || labelOf(a).localeCompare(labelOf(b))
          );
        this.apis.set(sorted);
        const find = (name: string | null) =>
          sorted.find(api => api.name === name);
        const [first] = refused;
        if (refused.length === 1) {
          const only = find(first);
          this.refusedAt.set(only ? labelOf(only) : null);
        }
        // An API it already works with is the likeliest.
        const { rows, lastService } = this.caller;
        const known = refused.find(name =>
          rows.some(row => row.service === name)
        );
        this.choose(
          find(known ?? null) ??
            find(lastService) ??
            find(first ?? null) ??
            sorted[0]
        );
      });
  }

  /** The APIs that refused calls on the day of the refusal, most first. The
   *  statistics count per API, not per key. */
  private refusedApis(at: Date) {
    const day = at.toISOString().slice(0, 10);
    return this.http
      .get<{
        resource?: Array<{
          serviceName: string;
          status: number;
          value: number;
        }>;
      }>(`${BASE_URL}/system/statistics/daily`, {
        params: {
          from: day,
          to: day,
          view: 'failed',
          group_by: 'service,status',
        },
        context: silent(),
      })
      .pipe(
        map(({ resource }) => {
          const counts = new Map<string, number>();
          for (const { serviceName, status, value } of resource ?? []) {
            if (!serviceName || (status !== 401 && status !== 403)) continue;
            counts.set(serviceName, (counts.get(serviceName) ?? 0) + value);
          }
          return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
        }),
        catchError(() => of([] as string[]))
      );
  }

  labelOf = labelOf;

  /** By hand. What this block picks by itself reads nothing that can cost
   *  money. */
  pick(api: ApiRecord): void {
    this.paid
      .ask([api.name])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.choose(api));
  }

  choose(api: ApiRecord | undefined): void {
    if (!api) return;
    this.api.set(api);
    this.table.set(null);
    this.tables.set(null);
    this.failed.set(null);
    this.chosen.next(api);
  }

  chooseAction(action: (typeof ACTIONS)[number]): void {
    this.action.set(action);
    if (!this.missing().includes(this.table() ?? '')) this.table.set(null);
  }

  /** The API has no tables, so it can only be given as a whole. */
  get whole(): boolean {
    return this.tables()?.length === 0;
  }

  /** Adds to the role what is missing, and nothing else. */
  add(): void {
    const { roleId } = this.caller;
    const api = this.api();
    const table = this.table();
    if (!roleId || !api || (!table && !this.whole) || this.saving()) return;
    const { mask, name } = this.action();
    this.saving.set(true);
    this.error.set('');
    const quiet = { showSpinner: false, errorHandling: 'toast-off' as const };
    this.roles
      .get<RoleRecord>(roleId, {
        related: 'role_service_access_by_role_id',
        ...quiet,
      })
      .pipe(
        switchMap(role => {
          const rows = (role.roleServiceAccessByRoleId ?? []).map(row => ({
            id: row.id,
            service: row.serviceId === api.id ? api.name : row.serviceId && '#',
            component: row.component,
            verbMask: row.verbMask,
            requestorMask: row.requestorMask,
            filtered: !!row.filters?.length,
          })) as Array<Parameters<typeof tick>[0][number] & { id: number }>;
          const path = table ? tablePath(table) : EVERYTHING;
          const { change, add } = tick(rows, api.name, path, mask, true);
          return this.roles.patch(
            roleId,
            {
              roleServiceAccessByRoleId: [
                ...change.map(({ row, verbMask }) => ({
                  id: row.id,
                  verbMask,
                })),
                ...(add
                  ? [{ serviceId: api.id, requestorMask: 1, ...add }]
                  : []),
              ],
            },
            { ...quiet, snackbarSuccess: 'apps.refused.added' }
          );
        }),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () =>
          this.fixed.emit(
            table && name === 'read'
              ? `${encodeURIComponent(api.name)}/_table/${encodeURIComponent(table)}?limit=1`
              : null
          ),
        error: err => this.error.set(normalizeError(err).message),
      });
  }
}

function labelOf(api: ApiRecord): string {
  return api.label || api.name;
}
