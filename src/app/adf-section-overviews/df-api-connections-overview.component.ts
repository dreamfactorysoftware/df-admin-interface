import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { SetupId } from '../shared/setup/setup.types';
import { SERVICE_GROUPS } from '../shared/constants/serviceGroups';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  SectionGroup,
  injectCounts,
  injectNavLabel,
  injectSetupStatus,
} from './df-section-list.component';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const ALL_APIS = `${APIS}/${ROUTES.API_TYPES}`;
const API_BUILDER = `${ALL_APIS}/${ROUTES.API_BUILDER}`;
const API_DOCS = `${APIS}/${ROUTES.API_DOCS}`;
const DATA_EXPLORER = `${APIS}/${ROUTES.DATA_EXPLORER}`;
/** Pages that hold no records of their own. */
const ABOUT: Record<string, string> = {
  [API_DOCS]: 'apiDocs',
  [DATA_EXPLORER]: 'dataExplorer',
};
const PAGES: Array<{ route: string; setup?: SetupId }> = [
  { route: ALL_APIS, setup: 'api' },
  { route: API_BUILDER },
  { route: `${APIS}/${ROUTES.ROLE_BASED_ACCESS}`, setup: 'role' },
  { route: `${APIS}/${ROUTES.API_KEYS}`, setup: 'key' },
  { route: `${APIS}/${ROUTES.EVENT_SCRIPTS}`, setup: 'script' },
  { route: API_DOCS, setup: 'call' },
  { route: DATA_EXPLORER },
];

/** /api-connections */
@Component({
  selector: 'df-api-connections-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, TranslocoPipe, DfSectionListComponent],
  template: `
    <div class="action-bar">
      <a mat-flat-button color="primary" [routerLink]="createRoute">{{
        'setup.createApi' | transloco
      }}</a>
    </div>
    <df-section-list [groups]="groups()"></df-section-list>
  `,
})
export class DfApiConnectionsOverviewComponent {
  private status = injectSetupStatus();
  private label = injectNavLabel();
  private counts = injectCounts();
  private transloco = inject(TranslocoService);
  readonly createRoute = `${ALL_APIS}/${ROUTES.DATABASE}/${ROUTES.CREATE}`;
  readonly groups = computed<SectionGroup[]>(() => [
    {
      cards: PAGES.map(({ route, setup }) => ({
        title: this.label(route),
        route,
        ...(ABOUT[route] && {
          meta: this.transloco.translate(
            `sectionOverviews.about.${ABOUT[route]}`
          ),
        }),
        ...(setup && this.status(setup)),
        ...(route === API_BUILDER &&
          this.counts.services(SERVICE_GROUPS[ROUTES.API_BUILDER])),
      })),
    },
  ]);
}
