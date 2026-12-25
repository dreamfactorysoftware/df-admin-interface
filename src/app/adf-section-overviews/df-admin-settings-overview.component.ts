import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { ROUTES } from '../shared/types/routes';
import { canViewAdmins } from '../shared/utilities/admins-access';
import { TranslocoService } from '@ngneat/transloco';
import {
  DfSectionListComponent,
  SectionGroup,
  injectCounts,
  injectNavLabel,
  injectSetupStatus,
} from './df-section-list.component';

const ADMIN = `/${ROUTES.ADMIN_SETTINGS}`;
const ADMINS = `${ADMIN}/${ROUTES.ADMINS}`;
/** Pages that hold no records of their own. */
const ABOUT: Record<string, string> = {
  [`${ADMIN}/${ROUTES.SCHEMA}`]: 'schema',
  [`${ADMIN}/${ROUTES.SCHEMA_CONTRACTS}`]: 'schemaContracts',
  [`${ADMIN}/${ROUTES.FILES}`]: 'files',
};
const USERS = `${ADMIN}/${ROUTES.USERS}`;
const PAGES = [
  ADMINS,
  USERS,
  `${ADMIN}/${ROUTES.SCHEMA}`,
  `${ADMIN}/${ROUTES.SCHEMA_CONTRACTS}`,
  `${ADMIN}/${ROUTES.FILES}`,
];

/** /admin-settings */
@Component({
  selector: 'df-admin-settings-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DfSectionListComponent],
  template: `<df-section-list [groups]="groups()"></df-section-list>`,
})
export class DfAdminSettingsOverviewComponent {
  private status = injectSetupStatus();
  private label = injectNavLabel();
  private transloco = inject(TranslocoService);
  private users = injectCounts().records('system/user');
  private user = toSignal(inject(DfUserDataService).userData$);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );

  // Admins stays out until the session says this user may open it, the rule
  // the list guard and the sidebar follow.
  readonly groups = computed<SectionGroup[]>(() => [
    {
      cards: PAGES.filter(
        route =>
          route !== ADMINS || canViewAdmins(this.user(), this.environment())
      ).map(route => ({
        title: this.label(route),
        route,
        ...(ABOUT[route] && {
          meta: this.transloco.translate(
            `sectionOverviews.about.${ABOUT[route]}`
          ),
        }),
        ...(route === ADMINS && this.status('admin')),
        ...(route === USERS && this.users()),
      })),
    },
  ]);
}
