import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { DfServerSettingsService } from '../shared/services/df-server-settings.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  SectionCard,
  SectionGroup,
  injectCounts,
  injectNavLabel,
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
  private label = injectNavLabel();
  private cors = injectCounts().records('system/cors');
  private templates = injectCounts().records('system/email_template');
  private lookupKeys = injectCounts().records('system/lookup');
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  // Same rule as the nav entry and the System Info link: the user may open it
  // and this backend has system/server_setting.
  private canOpenServerSettings = toSignal(
    inject(DfServerSettingsService).canOpen$
  );

  readonly groups = computed<SectionGroup[]>(() => {
    const platform = this.environment()?.platform;
    const page = (
      route: string,
      more?: Partial<SectionCard>,
      label = route
    ): SectionCard => ({ title: this.label(label), route, ...more });
    const about = (key: string) => ({
      meta: this.transloco.translate(`sectionOverviews.about.${key}`),
    });
    return [
      {
        cards: [
          page(`${CONFIG}/${ROUTES.SYSTEM_INFO}`, { meta: platform?.version }),
          ...(this.canOpenServerSettings()
            ? [
                page(`${CONFIG}/${ROUTES.SERVER_SETTINGS}`, {
                  meta:
                    platform?.logLevel &&
                    this.transloco.translate('sectionOverviews.logLevel', {
                      level: platform.logLevel,
                    }),
                }),
              ]
            : []),
          page(`${CONFIG}/${ROUTES.CORS}`, this.cors()),
          page(`${CONFIG}/${ROUTES.CACHE}`, { meta: platform?.cacheDriver }),
          page(`${CONFIG}/${ROUTES.CONFIG_PACKAGE}`, about('configPackage')),
          page(`${CONFIG}/${ROUTES.EMAIL_TEMPLATES}`, this.templates()),
          page(`${CONFIG}/${ROUTES.GLOBAL_LOOKUP_KEYS}`, this.lookupKeys()),
          page(`${CONFIG}/${ROUTES.INTERCOM}`, about('intercom')),
          page(`${SYSTEM}/${ROUTES.SCHEDULER}`, this.status('task')),
          page(`/${ROUTES.ALERTS}`, this.status('alert')),
          page(
            `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.LOGS}`,
            about('logs'),
            `${SYSTEM}/${ROUTES.FILE_LOGS}`
          ),
          page(`${SYSTEM}/${ROUTES.LOGS}`, about('logstash')),
          page(`${SYSTEM}/${ROUTES.REPORTING}`, about('reporting')),
          page(`${SYSTEM}/${ROUTES.DF_PLATFORM_APIS}`, about('platformApis')),
        ],
      },
    ];
  });
}
