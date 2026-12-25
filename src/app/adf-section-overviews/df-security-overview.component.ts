import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { Observable, catchError, map, of, switchMap, take } from 'rxjs';
import { DfDataMaskingApiService } from '../adf-data-masking/data-masking-api.service';
import { MaskingOverview } from '../adf-data-masking/data-masking.types';
import { DfPaywallService } from '../shared/services/df-paywall.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { SetupId } from '../shared/setup/setup.types';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  SectionGroup,
  injectNavLabel,
  injectSetupStatus,
} from './df-section-list.component';

const SECURITY = `/${ROUTES.API_SECURITY}`;
const PAGES: Array<{ route: string; setup: SetupId }> = [
  { route: `${SECURITY}/${ROUTES.AUTHENTICATION}`, setup: 'sso' },
  { route: `${SECURITY}/${ROUTES.AAUTH}`, setup: 'aauth' },
  { route: `${SECURITY}/${ROUTES.RATE_LIMITING}`, setup: 'limit' },
  { route: `${SECURITY}/${ROUTES.DATA_MASKING}`, setup: 'mask' },
  { route: `${SECURITY}/${ROUTES.COMPLIANCE}`, setup: 'baseline' },
  {
    route: `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
    setup: 'role',
  },
  { route: `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`, setup: 'key' },
];

/** /api-security */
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
  private label = injectNavLabel();
  private masking = toSignal(this.maskingStatus());

  readonly groups = computed<SectionGroup[]>(() => [
    {
      cards: PAGES.map(({ route, setup }) => ({
        title: this.label(route),
        route,
        ...this.status(setup),
        // Its mode and queue say more than how many databases are covered.
        ...(setup === 'mask' && { meta: this.masking() }),
      })),
    },
  ]);

  /**
   * Data Masking's mode and queue. Licenses without the feature make no
   * request, and an instance without the package shows no line either.
   */
  private maskingStatus(): Observable<string | undefined> {
    const license =
      this.systemConfig.environment?.platform?.license ?? 'OPEN SOURCE';
    if (this.paywall.isFeatureLocked(ROUTES.DATA_MASKING, license)) {
      return of(undefined);
    }
    return this.paywall.activatePaywall('data_masking').pipe(
      take(1),
      switchMap(missing =>
        missing
          ? of(undefined)
          : this.maskingApi.overview(true).pipe(map(o => this.describe(o)))
      ),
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
