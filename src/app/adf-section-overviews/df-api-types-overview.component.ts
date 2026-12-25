import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { DfSkeletonComponent } from '../shared/components/df-skeleton/df-skeleton.component';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfPatchPanelComponent } from '../shared/setup/df-patch-panel.component';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { SERVICE_GROUPS } from '../shared/constants/serviceGroups';
import { ROUTES } from '../shared/types/routes';
import {
  DfSectionListComponent,
  SectionGroup,
  injectCounts,
  injectNavLabel,
} from './df-section-list.component';

const ALL_APIS = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}`;
const TYPES = [
  ROUTES.DATABASE,
  ROUTES.NETWORK,
  ROUTES.FILE,
  ROUTES.SCRIPTING,
  ROUTES.API_BUILDER,
  ROUTES.UTILITY,
] as const;

/** /api-connections/api-types: every API, and a way to create each type. */
@Component({
  selector: 'df-api-types-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIf,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    DfPatchPanelComponent,
    DfSectionListComponent,
    DfSkeletonComponent,
  ],
  template: `
    <df-skeleton
      *ngIf="isAdmin && !setup.state() && !setup.failure()"
      variant="card"
      [count]="1"></df-skeleton>
    <df-patch-panel
      *ngIf="setup.state()?.rows?.length; else create"></df-patch-panel>
    <ng-template #create>
      <div class="action-bar">
        <a mat-flat-button color="primary" [routerLink]="createRoute">{{
          'setup.createApi' | transloco
        }}</a>
      </div>
    </ng-template>
    <df-section-list [groups]="groups()"></df-section-list>
  `,
})
export class DfApiTypesOverviewComponent {
  readonly setup = inject(DfSetupService);
  readonly createRoute = `${ALL_APIS}/${ROUTES.DATABASE}/${ROUTES.CREATE}`;
  readonly isAdmin = !!inject(DfUserDataService).userData?.isSysAdmin;
  private transloco = inject(TranslocoService);
  private label = injectNavLabel();
  private counts = injectCounts();

  readonly groups = computed<SectionGroup[]>(() => {
    const rows = this.setup.state()?.rows ?? [];
    return [
      {
        title: rows.length
          ? this.transloco.translate('sectionOverviews.byType')
          : undefined,
        cards: TYPES.map(type => {
          const route = `${ALL_APIS}/${type}`;
          return {
            title: this.label(route),
            route,
            ...this.counts.services(SERVICE_GROUPS[type]),
            next: {
              label: this.label(`${route}/${ROUTES.CREATE}`),
              link: { path: `${route}/${ROUTES.CREATE}` },
            },
          };
        }),
      },
    ];
  });
}
