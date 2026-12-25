import { Component, computed, inject, signal } from '@angular/core';
import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@ngneat/transloco';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfPatchPanelComponent } from 'src/app/shared/setup/df-patch-panel.component';
import { DfPlatformPortsComponent } from 'src/app/shared/setup/df-platform-ports.component';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { DfSetupTextService } from 'src/app/shared/setup/setup-text.service';
import { headlineOf } from 'src/app/shared/utilities/app-error';
import { SetupId } from 'src/app/shared/setup/setup.types';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';

/**
 * Home: the next open step as the headline, then every API and what protects
 * it. People without admin rights see their shortcuts instead; the setup facts
 * are not theirs to read.
 */
@Component({
  selector: 'df-dashboard',
  templateUrl: './df-dashboard.component.html',
  styleUrls: ['./df-dashboard.component.scss'],
  standalone: true,
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    DfAlertComponent,
    DfErrorDetailComponent,
    DfSkeletonComponent,
    DfPatchPanelComponent,
    DfPlatformPortsComponent,
  ],
})
export class DfDashboardComponent {
  readonly setup = inject(DfSetupService);
  readonly text = inject(DfSetupTextService);
  readonly isAdmin = !!inject(DfUserDataService).userData?.isSysAdmin;

  readonly state = this.setup.state;
  readonly headlineOf = headlineOf;
  /** Steps skipped for now, so "Later" moves on without deciding. */
  private skipped = signal<ReadonlySet<SetupId>>(new Set());
  readonly next = computed(() =>
    this.setup.hidden()
      ? undefined
      : this.state()?.items.find(
          item => item.state === 'open' && !this.skipped().has(item.id)
        )
  );

  readonly createLinks = [
    { key: 'database', icon: 'database' },
    { key: 'network', icon: 'public' },
    { key: 'file', icon: 'folder' },
    { key: 'scripting', icon: 'code' },
  ];
  readonly shortcuts = [
    {
      key: 'nav.api-connections.api-docs.nav',
      path: '/api-connections/api-docs',
    },
    {
      key: 'nav.api-connections.data-explorer.nav',
      path: '/api-connections/data-explorer',
    },
    { key: 'nav.ai.chat.nav', path: '/ai/chat' },
    { key: 'nav.profile.header', path: '/profile' },
  ];

  constructor() {
    this.setup.revisit();
  }

  later(id: SetupId): void {
    this.skipped.update(set => new Set(set).add(id));
  }
}
