import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
} from 'rxjs';
import { DfDataMaskingApiService } from '../adf-data-masking/data-masking-api.service';
import { MaskingOverview } from '../adf-data-masking/data-masking.types';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { silent } from '../shared/utilities/http-contexts';
import { URLS } from '../shared/constants/urls';
import { SECURITY_BASELINE_URL } from '../adf-compliance/compliance-api.service';
import {
  MaskingState,
  countChecks,
  trueDetail,
} from '../adf-compliance/compliance-truth';
import {
  BaselineDetail,
  BaselineSummary,
} from '../adf-compliance/compliance.types';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  injectSectionGroups,
  injectSetupStatus,
} from './df-section-list.component';

const SECURITY = `/${ROUTES.API_SECURITY}`;

function maskingState(o: MaskingOverview | null): MaskingState | null {
  if (!o?.mode) return null;
  const { masked = 0, review = 0, clear = 0 } = o.counts ?? {};
  return {
    mode: o.mode,
    columns: o.scan?.unknown
      ? -1
      : Math.max(masked + review + clear, o.scan?.columns ?? 0),
  };
}

/** /api-security, shown as Protection. */
@Component({
  selector: 'df-security-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DfSectionListComponent],
  template: `<df-section-list [groups]="groups()"></df-section-list>`,
})
export class DfSecurityOverviewComponent {
  private transloco = inject(TranslocoService);
  private paywall = inject(DfPaywallService);
  private systemConfig = inject(DfSystemConfigDataService);
  private maskingApi = inject(DfDataMaskingApiService);
  private status = injectSetupStatus();
  private http = inject(HttpClient);
  private masking = toSignal(this.maskingStatus());
  private baselines = toSignal(this.adoptedBaselines());
  private contracts = toSignal(this.lockedContracts());

  readonly groups = injectSectionGroups(SECURITY, {
    // Its mode and queue say more than how many databases are covered.
    [`${SECURITY}/${ROUTES.DATA_MASKING}`]: () => ({
      ...this.status('mask'),
      meta: this.masking(),
    }),
    [`${SECURITY}/${ROUTES.COMPLIANCE}`]: () => ({
      ...this.status('baseline'),
      ...(this.baselines() && { meta: this.baselines() }),
    }),
    [`${SECURITY}/${ROUTES.RATE_LIMITING}`]: () => {
      const { meta, locked } = this.status('limit');
      return locked ? { locked, next: undefined } : { meta };
    },
    [`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.SCHEMA_CONTRACTS}`]: () => ({
      meta: this.contracts(),
    }),
  });

  /** "HIPAA 10 of 14" for each baseline in use. */
  private adoptedBaselines(): Observable<string | undefined> {
    return this.unlessLocked(ROUTES.COMPLIANCE, 'security_baseline', () =>
      this.http
        .get<{ resource?: BaselineSummary[] }>(SECURITY_BASELINE_URL, {
          context: silent(),
        })
        .pipe(
          switchMap(res => {
            const adopted = (res.resource ?? []).filter(b => b.adopted);
            return adopted.length
              ? forkJoin([
                  this.maskingApi
                    .overview(true)
                    .pipe(catchError(() => of(null))),
                  ...adopted.map(({ id }) =>
                    this.http.get<BaselineDetail>(
                      `${SECURITY_BASELINE_URL}/${id}`,
                      { context: silent() }
                    )
                  ),
                ])
              : of([null]);
          }),
          map(([masking, ...details]) =>
            (details as BaselineDetail[])
              .map(detail => {
                // Settings that wait for masking do not count as passed.
                const { pass, checked } = countChecks(
                  trueDetail(detail, maskingState(masking as MaskingOverview))
                    .controls
                );
                return this.transloco.translate(
                  'sectionOverviews.baseline.score',
                  { name: detail.name, pass, of: checked }
                );
              })
              .join(' · ')
          )
        )
    );
  }

  private lockedContracts(): Observable<string | undefined> {
    return this.http
      .get<{
        summary?: { servicesTotal: number; servicesLocked: number };
      }>(URLS.SCHEMA_CONTRACT, { context: silent() })
      .pipe(
        map(({ summary }) =>
          summary
            ? this.transloco.translate(
                `sectionOverviews.${summary.servicesLocked ? 'contracts' : 'none'}`,
                { n: summary.servicesLocked, of: summary.servicesTotal }
              )
            : undefined
        ),
        catchError(() => of(undefined))
      );
  }

  /**
   * Data Masking's mode and queue. Licenses without the feature make no
   * request, and an instance without the package shows no line either.
   */
  private maskingStatus(): Observable<string | undefined> {
    return this.unlessLocked(ROUTES.DATA_MASKING, 'data_masking', () =>
      this.maskingApi.overview(true).pipe(map(o => this.describe(o)))
    );
  }

  private unlessLocked(
    route: ROUTES,
    resource: string,
    read: () => Observable<string | undefined>
  ): Observable<string | undefined> {
    const license =
      this.systemConfig.environment?.platform?.license ?? 'OPEN SOURCE';
    if (this.paywall.isFeatureLocked(route, license)) return of(undefined);
    return this.paywall.activatePaywall(resource).pipe(
      take(1),
      switchMap(missing => (missing ? of(undefined) : read())),
      catchError(() => of(undefined))
    );
  }

  private describe(o: MaskingOverview): string | undefined {
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(`sectionOverviews.masking.${key}`, params);
    if (!o?.mode) return undefined;
    if (o.scan?.status === 'running' && !o.scan.finishedAt) {
      return t('scanning');
    }
    if (!o.scan?.finishedAt && !o.scan?.columns) return t('notScanned');
    const masked = o.counts?.masked ?? 0;
    const review = o.counts?.review ?? 0;
    const mode = o.mode === 'on' || o.mode === 'preview' ? o.mode : 'off';
    return review && mode !== 'off'
      ? t(`${mode}Review`, { masked, review })
      : t(mode, { masked });
  }
}
