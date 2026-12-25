import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  injectCounts,
  injectSectionGroups,
  injectSetupStatus,
} from './df-section-list.component';

const APIS = `/${ROUTES.API_CONNECTIONS}`;
const ALL_APIS = `${APIS}/${ROUTES.API_TYPES}`;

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
  private counts = injectCounts();
  private transloco = inject(TranslocoService);
  readonly createRoute = `${ALL_APIS}/${ROUTES.DATABASE}/${ROUTES.CREATE}`;

  readonly groups = injectSectionGroups(APIS, {
    [ALL_APIS]: () => this.status('api'),
    [`${APIS}/${ROUTES.API_DOCS}`]: () => this.about('apiDocs'),
    [`${APIS}/${ROUTES.DATA_EXPLORER}`]: () => this.about('dataExplorer'),
    [`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.SCHEMA}`]: () => this.about('schema'),
    [`${APIS}/${ROUTES.EVENT_SCRIPTS}`]: this.counts.records(
      'system/event_script',
      'name'
    ),
    [`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.FILES}`]: () => this.about('files'),
  });

  /** For pages that hold no records of their own. */
  private about(key: string) {
    return { meta: this.transloco.translate(`sectionOverviews.about.${key}`) };
  }
}
