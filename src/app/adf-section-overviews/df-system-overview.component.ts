import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  injectCounts,
  injectSectionGroups,
  injectSetupStatus,
} from './df-section-list.component';

const SYSTEM = `/${ROUTES.SYSTEM_SETTINGS}`;
const CONFIG = `${SYSTEM}/${ROUTES.CONFIG}`;

/** /system-settings */
@Component({
  selector: 'df-system-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DfSectionListComponent],
  template: `<df-section-list [groups]="groups()"></df-section-list>`,
})
export class DfSystemOverviewComponent {
  private transloco = inject(TranslocoService);
  private status = injectSetupStatus();
  private templates = injectCounts().records('system/email_template');
  private lookupKeys = injectCounts().records('system/lookup');
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  private platform = computed(() => this.environment()?.platform);

  readonly groups = injectSectionGroups(SYSTEM, {
    [`${CONFIG}/${ROUTES.SYSTEM_INFO}`]: () => ({
      meta: this.platform()?.version,
    }),
    [`${CONFIG}/${ROUTES.SERVER_SETTINGS}`]: () => {
      const level = this.platform()?.logLevel;
      return level
        ? { meta: this.t('logLevel', { level }) }
        : { meta: undefined };
    },
    [`/${ROUTES.ALERTS}`]: () => this.status('alert'),
    [`${SYSTEM}/${ROUTES.FILE_LOGS}`]: this.about('logs'),
    [`${SYSTEM}/${ROUTES.REPORTING}`]: this.about('reporting'),
    [`${SYSTEM}/${ROUTES.LOGS}`]: this.about('logstash'),
    [`${SYSTEM}/${ROUTES.SCHEDULER}`]: () => {
      const { meta, locked } = this.status('task');
      return locked ? { locked, next: undefined } : { meta };
    },
    [`${CONFIG}/${ROUTES.CACHE}`]: () => ({
      meta: this.platform()?.cacheDriver,
    }),
    [`${CONFIG}/${ROUTES.EMAIL_TEMPLATES}`]: this.templates,
    [`${CONFIG}/${ROUTES.GLOBAL_LOOKUP_KEYS}`]: this.lookupKeys,
    [`${CONFIG}/${ROUTES.CONFIG_PACKAGE}`]: this.about('configPackage'),
    [`${SYSTEM}/${ROUTES.DF_PLATFORM_APIS}`]: this.about('platformApis'),
    [`${CONFIG}/${ROUTES.INTERCOM}`]: this.about('intercom'),
  });

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(`sectionOverviews.${key}`, params);
  }

  /** For pages that hold no records of their own. */
  private about(key: string) {
    return () => ({ meta: this.t(`about.${key}`) });
  }
}
