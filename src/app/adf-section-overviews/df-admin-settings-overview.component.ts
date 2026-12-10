import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  DfSectionLandingComponent,
  SectionLandingAction,
  SectionLandingGroup,
  SectionLandingNote,
} from '../shared/components/df-section-landing/df-section-landing.component';
import { ROUTES } from '../shared/types/routes';
import { combineLatest } from 'rxjs';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import { DfSystemConfigDataService } from '../shared/services/df-system-config-data.service';
import {
  canManageAdmins,
  canViewAdmins,
} from '../shared/utilities/admins-access';

@Component({
  selector: 'df-admin-settings-overview',
  standalone: true,
  imports: [CommonModule, DfSectionLandingComponent],
  template: `
    <df-section-landing
      eyebrow="Admin settings"
      title="Manage people, data, and diagnostics"
      description="Use this area for administrator accounts, users, schema work, files, and the existing diagnostic log viewer."
      [actions]="actions"
      [groups]="groups"
      [notes]="notes">
    </df-section-landing>
  `,
})
export class DfAdminSettingsOverviewComponent implements OnInit {
  private readonly userDataService = inject(DfUserDataService);
  private readonly systemConfigDataService = inject(DfSystemConfigDataService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly allActions: SectionLandingAction[] = [
    {
      label: 'Create admin',
      route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}/${ROUTES.CREATE}`,
      icon: 'person_add',
      primary: true,
    },
    {
      label: 'Create user',
      route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}/${ROUTES.CREATE}`,
      icon: 'group_add',
    },
  ];

  private readonly allGroups: SectionLandingGroup[] = [
    {
      title: 'People',
      cards: [
        {
          icon: 'supervisor_account',
          title: 'Admins',
          text: 'Manage administrator accounts for this DreamFactory instance.',
          route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`,
          action: 'Manage admins',
          category: 'admin',
        },
        {
          icon: 'groups',
          title: 'Users',
          text: 'Create, edit, and review users that authenticate into DreamFactory.',
          route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`,
          action: 'Manage users',
          category: 'admin',
        },
      ],
    },
    {
      title: 'Data management',
      cards: [
        {
          icon: 'schema',
          title: 'Schema',
          text: 'Review database services, tables, fields, and relationships.',
          route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.SCHEMA}`,
          action: 'Manage schema',
          category: 'data',
        },
        {
          icon: 'folder',
          title: 'Files',
          text: 'Browse configured file service containers and stored objects.',
          route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.FILES}`,
          action: 'Browse files',
          category: 'data',
        },
      ],
    },
    {
      title: 'Diagnostics',
      cards: [
        {
          icon: 'article',
          title: 'Logs',
          text: 'Open the existing log file browser for troubleshooting.',
          route: `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.LOGS}`,
          action: 'View logs',
          category: 'docs',
        },
      ],
    },
  ];

  // Admins entries stay out until the session says this user may open them:
  // the card follows canViewAdmins (the list guard and the side nav), the
  // "Create admin" action follows canManageAdmins.
  actions = this.withoutAdmins(this.allActions);
  groups = this.withoutAdminsCard(this.allGroups);

  ngOnInit(): void {
    combineLatest([
      this.userDataService.userData$,
      this.systemConfigDataService.environment$,
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([user, environment]) => {
        this.actions = canManageAdmins(user)
          ? this.allActions
          : this.withoutAdmins(this.allActions);
        this.groups = canViewAdmins(user, environment)
          ? this.allGroups
          : this.withoutAdminsCard(this.allGroups);
      });
  }

  private isAdminsRoute(route: string): boolean {
    return route.startsWith(`/${ROUTES.ADMIN_SETTINGS}/${ROUTES.ADMINS}`);
  }

  private withoutAdmins(actions: SectionLandingAction[]) {
    return actions.filter(a => !this.isAdminsRoute(a.route));
  }

  private withoutAdminsCard(groups: SectionLandingGroup[]) {
    return groups
      .map(g => ({
        ...g,
        cards: g.cards.filter(c => !this.isAdminsRoute(c.route)),
      }))
      .filter(g => g.cards.length);
  }

  readonly notes: SectionLandingNote[] = [
    {
      icon: 'admin_panel_settings',
      title: 'Admins are separate',
      text: 'Administrator accounts are managed separately from ordinary users and app roles.',
    },
    {
      icon: 'table_chart',
      title: 'Schema follows services',
      text: 'Schema tools are available for database services configured in this instance.',
    },
    {
      icon: 'bug_report',
      title: 'Logs stay here too',
      text: 'Logs also appear under System so operators can find them without retraining current users.',
    },
  ];
}
