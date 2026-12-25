import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { catchError, of } from 'rxjs';
import { DfCallersService } from '../shared/access/df-callers.service';
import { Caller } from '../shared/access/access.types';
import { SERVICE_GROUPS } from '../shared/constants/serviceGroups';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  injectCounts,
  injectSectionGroups,
  injectSetupStatus,
} from './df-section-list.component';

const DAY_MS = 86_400_000;

/** The one thing worth knowing about the keys: refused, then stopped. A key
 *  without a role is not refused as a surprise; the installer's have none. */
export function keyFact(
  keys: readonly Caller[],
  now = Date.now()
): { key: string; n: number } | null {
  const refused = keys.filter(
    k =>
      k.roleId !== null &&
      k.lastDeniedAt &&
      now - k.lastDeniedAt.getTime() < DAY_MS
  ).length;
  if (refused) return { key: 'refused', n: refused };
  const stopped = keys.filter(k => !k.active).length;
  return stopped ? { key: 'stopped', n: stopped } : null;
}

/** /admin-settings, shown as Access: keys, roles, people and sign-in. */
@Component({
  selector: 'df-admin-settings-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DfSectionListComponent],
  template: `<df-section-list [groups]="groups()"></df-section-list>`,
})
export class DfAdminSettingsOverviewComponent {
  private transloco = inject(TranslocoService);
  private status = injectSetupStatus();
  private counts = injectCounts();
  private callers = toSignal(
    inject(DfCallersService)
      .all()
      .pipe(catchError(() => of(undefined)))
  );
  private keys = computed(() => {
    const callers = this.callers();
    if (!callers) return {};
    const t = (key: string, params = {}) =>
      this.transloco.translate(`sectionOverviews.${key}`, params);
    if (!callers.length) return { meta: t('none') };
    const fact = keyFact(callers);
    return {
      meta: [callers.length, fact && t(`keys.${fact.key}`, { n: fact.n })]
        .filter(Boolean)
        .join(' · '),
    };
  });

  readonly groups = injectSectionGroups(`/${ROUTES.ADMIN_SETTINGS}`, {
    [`/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`]: this.keys,
    [`/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`]:
      this.counts.records('system/role'),
    [`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`]:
      this.counts.records('system/user'),
    [`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`]:
      this.counts.records('system/admin'),
    [`/${ROUTES.API_SECURITY}/${ROUTES.AUTHENTICATION}`]: () => ({
      ...this.status('sso'),
      ...this.counts.services(
        SERVICE_GROUPS[ROUTES.AUTHENTICATION],
        'sectionOverviews.sso.open'
      ),
    }),
    [`/${ROUTES.API_SECURITY}/${ROUTES.AAUTH}`]: () => this.status('aauth'),
    [`/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.CORS}`]:
      this.counts.records('system/cors'),
  });
}
