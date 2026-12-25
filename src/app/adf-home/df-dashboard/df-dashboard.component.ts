import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  NgFor,
  NgIf,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
} from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, map, of, switchMap, timer } from 'rxjs';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from 'src/app/shared/components/df-skeleton/df-skeleton.component';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { NewsItem } from 'src/app/shared/news/news.types';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfGoalStepsComponent } from 'src/app/shared/setup/df-goal-steps.component';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { openSetupSheet } from 'src/app/shared/setup/open-setup-sheet';
import { Goal } from 'src/app/shared/setup/setup.types';
import { headlineOf } from 'src/app/shared/utilities/app-error';
import { DfHomeApisComponent } from '../df-home-apis/df-home-apis.component';
import { DfHomeStartComponent } from '../df-home-start/df-home-start.component';
import { SinceText, newsTime, sinceText } from '../news-time';

const MAX_NEWS = 5;
/** The page opens without the news when they take longer than this. */
const WAIT_MS = 600;

interface News {
  since: SinceText;
  items: Array<NewsItem & { time: string }>;
  failed?: boolean;
}

/**
 * Home: what happened, every API and what protects it, then the goals. An
 * empty instance asks one question instead. People without admin rights see
 * their shortcuts; the setup facts are not theirs to read.
 */
@Component({
  selector: 'df-dashboard',
  templateUrl: './df-dashboard.component.html',
  styleUrls: ['./df-dashboard.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgFor,
    NgIf,
    NgSwitch,
    NgSwitchCase,
    NgSwitchDefault,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatDialogModule,
    TranslocoPipe,
    DfAlertComponent,
    DfErrorDetailComponent,
    DfGoalStepsComponent,
    DfHomeApisComponent,
    DfHomeStartComponent,
    DfSkeletonComponent,
  ],
})
export class DfDashboardComponent {
  readonly setup = inject(DfSetupService);
  readonly isAdmin = !!inject(DfUserDataService).userData?.isSysAdmin;
  private newsService = inject(DfNewsService);
  private transloco = inject(TranslocoService);
  private dialog = inject(MatDialog);

  readonly state = this.setup.state;
  readonly headlineOf = headlineOf;

  readonly news = toSignal(this.isAdmin ? this.readNews() : of(undefined));
  private waited = toSignal(timer(WAIT_MS).pipe(map(() => true)));
  /** Held back a moment, so the news do not push the page down. */
  readonly ready = computed(
    () =>
      !!this.state() &&
      (!this.state()?.rows.length || !!this.news() || !!this.waited())
  );

  readonly goals = this.setup.goals;
  readonly openGoals = computed(
    () => this.goals()?.goals.filter(goal => !goal.finished) ?? []
  );
  readonly finishedGoals = computed(
    () => this.goals()?.goals.filter(goal => goal.finished) ?? []
  );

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

  private readNews() {
    const locale = this.transloco.getActiveLang();
    return this.newsService.lastVisit().pipe(
      catchError(() => of(null)),
      switchMap(last => {
        const since = sinceText(last, new Date(), locale);
        return this.newsService.since(last).pipe(
          map(
            (items): News => ({
              since,
              items: items.slice(0, MAX_NEWS).map(item => ({
                ...item,
                time: item.at ? newsTime(item.at, new Date(), locale) : '',
              })),
            })
          ),
          catchError(() => of<News>({ since, items: [], failed: true }))
        );
      })
    );
  }

  async openSheet(heading: HTMLElement): Promise<void> {
    const sheet = await openSetupSheet(this.dialog);
    sheet.afterClosed().subscribe(() => {
      // The button is gone when everything was brought back.
      if (document.activeElement === document.body) heading.focus();
    });
  }

  trackNews = (_: number, item: NewsItem) => item.id;
  trackGoal = (_: number, goal: Goal) => goal.id;
}
