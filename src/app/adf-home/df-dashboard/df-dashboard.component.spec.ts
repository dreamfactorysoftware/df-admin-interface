import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { DfNewsService } from 'src/app/shared/news/df-news.service';
import { NewsItem } from 'src/app/shared/news/news.types';
import { DfSampleDataService } from 'src/app/shared/sample/df-sample-data.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { LaterChoices, deriveGoals } from 'src/app/shared/setup/goals.logic';
import { SetupFacts, deriveSetup } from 'src/app/shared/setup/setup.logic';
import { GoalState, SetupState } from 'src/app/shared/setup/setup.types';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { DfDashboardComponent } from './df-dashboard.component';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require('src/assets/i18n/en.json');

const EMPTY: SetupFacts = {
  services: [],
  groups: { pgsql: 'Database' },
  roles: [],
  apps: [],
  usage: [],
  limits: [],
  masking: null,
  baselines: null,
  mcp: [],
  admins: 1,
  catalog: null,
  channels: null,
  scripts: 0,
  tasks: 0,
  aauth: null,
  agentCalls: null,
  locked: [],
};
const ONE_API: SetupFacts = {
  ...EMPTY,
  services: [
    { id: 11, name: 'claims', label: 'Claims', type: 'pgsql', createdById: 1 },
  ],
};
const news = (id: string, over: Partial<NewsItem> = {}): NewsItem => ({
  id,
  kind: 'changed',
  tone: 'plain',
  text: `News ${id}`,
  at: new Date(),
  link: '/api-connections/api-keys/4',
  ...over,
});

describe('DfDashboardComponent', () => {
  const state = signal<SetupState | null>(null);
  const goals = signal<GoalState | null>(null);
  const failure = signal<AppError | null>(null);
  const typeNames = signal({ pgsql: 'PostgreSQL', mysql: 'MySQL' });
  const setup = {
    state,
    goals,
    failure,
    typeNames,
    load: jest.fn(),
    hidden: signal(false),
    putAway: jest.fn(),
    revisit: jest.fn(),
  };
  const create = jest.fn<Observable<{ id: number; name: string }>, []>();
  const step = signal<string | null>(null);
  let last: Date | null;
  let items: Observable<NewsItem[]>;

  const use = (facts: SetupFacts, later: LaterChoices = {}) => {
    const next = deriveSetup(facts, new Set());
    state.set(next);
    goals.set(deriveGoals(next, facts, new Set(), later, Date.now()));
  };
  beforeEach(() => {
    failure.set(null);
    setup.hidden.set(false);
    last = new Date(Date.now() - 3 * 86_400_000);
    items = of([]);
    use(ONE_API);
  });

  function open(isSysAdmin = true) {
    TestBed.configureTestingModule({
      imports: [
        DfDashboardComponent,
        NoopAnimationsModule,
        RouterTestingModule,
        TranslocoTestingModule.forRoot({
          langs: { en },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
      providers: [
        { provide: DfSetupService, useValue: setup },
        { provide: DfUserDataService, useValue: { userData: { isSysAdmin } } },
        {
          provide: DfNewsService,
          useValue: {
            lastVisit: () => of(last),
            since: () => items,
            apiCalls: () =>
              of({
                rows: [
                  { name: 'claims', days: [0, 0, 1, 2, 0, 4, 5], calls: 12 },
                ],
                missing: [],
              }),
          },
        },
        { provide: DfSampleDataService, useValue: { create, step } },
      ],
    });
    const fixture = TestBed.createComponent(DfDashboardComponent);
    fixture.autoDetectChanges();
    return fixture;
  }
  const render = (isSysAdmin?: boolean): HTMLElement =>
    open(isSysAdmin).nativeElement;
  const at = (id: string) => `[data-testid="${id}"]`;
  const text = (root: Element, selector: string) =>
    root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

  describe('without an API', () => {
    beforeEach(() => use(EMPTY));

    it('asks one question with two doors, and counts nothing', () => {
      const page = render();
      expect(text(page, 'h1')).toBe('What should your first API serve?');
      expect(
        page.querySelector(at('home-create-mysql'))?.getAttribute('href')
      ).toBe('/api-connections/api-types/database/create?type=mysql');
      // What this installation cannot connect is not offered.
      expect(page.querySelector(at('home-create-oracle'))).toBeNull();
      expect(page.querySelector(at('home-create-sample'))).not.toBeNull();
      expect(page.querySelector('df-goal-steps')).toBeNull();
      expect(page.textContent).not.toMatch(/\d\/\d/);
    });

    it('makes the sample and lands on it', () => {
      const fixture = open();
      const router = TestBed.inject(Router);
      jest.spyOn(router, 'url', 'get').mockReturnValue('/home');
      const go = jest.spyOn(router, 'navigate').mockResolvedValue(true);
      const made = new Subject<{ id: number; name: string }>();
      create.mockReturnValue(made);
      const page: HTMLElement = fixture.nativeElement;
      page.querySelector<HTMLElement>(at('home-create-sample'))?.click();
      step.set('tables');
      fixture.detectChanges();
      expect(text(page, '.progress')).toBe('Creating two tables');
      step.set(null);
      made.next({ id: 40, name: 'sample_claims' });
      expect(go).toHaveBeenCalledWith([
        '/api-connections/api-types/database',
        40,
      ]);
    });

    it('says at the button that the sample was not made', () => {
      const fixture = open();
      create.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 500 }))
      );
      const page: HTMLElement = fixture.nativeElement;
      const button = page.querySelector<HTMLElement>(at('home-create-sample'));
      button?.click();
      fixture.detectChanges();
      expect(text(page, '[role=alert]')).toContain(
        'The sample API was not created.'
      );
      expect(button?.textContent?.trim()).toBe('Try again');
    });
  });

  describe('news', () => {
    it('starts with what happened, five at most', () => {
      items = of(['a', 'b', 'c', 'd', 'e', 'f'].map(id => news(id)));
      const page = render();
      expect(text(page, 'h1')).toMatch(/^Since \w+day$/);
      expect(page.querySelectorAll(`${at('home-news')} li`)).toHaveLength(5);
      expect(page.querySelector('.news a')?.getAttribute('aria-label')).toBe(
        'Open: News a'
      );
    });

    it('is one line when nothing happened', () => {
      const page = render();
      expect(text(page, 'h1')).toMatch(/^Quiet since \w+day$/);
      expect(page.querySelector(at('home-news'))).toBeNull();
    });

    it('does not call it quiet when the news could not be read', () => {
      items = throwError(() => new Error('x'));
      const page = render();
      expect(text(page, 'h1')).toMatch(/^Since/);
      expect(text(page, '.quiet')).toBe('The news could not be loaded.');
    });

    it('opens the page without them when they take long', fakeAsync(() => {
      items = NEVER;
      const fixture = open();
      const page: HTMLElement = fixture.nativeElement;
      expect(page.querySelector(at('home-apis'))).toBeNull();
      tick(700);
      fixture.detectChanges();
      expect(page.querySelector(at('home-apis'))).not.toBeNull();
      expect(text(page, 'h1')).toBe('Home');
    }));
  });

  it('shows who uses an API and what protects it, each with its place', () => {
    const page = render();
    const row = page.querySelector(at('home-api-claims')) as HTMLElement;
    const link = (id: string) =>
      row.querySelector(at(`home-${id}-claims`))?.getAttribute('href');
    expect(text(row, '.calls a')).toBe('12');
    expect(text(row, at('home-who-claims'))).toBe('Nobody');
    expect(link('who')).toBe('/api-connections/api-types/database/11?access=1');
    expect(link('limit')).toBe('/api-security/rate-limiting/create?service=11');
    // Masking could not be read here, so there is no column for it.
    expect(page.querySelectorAll('thead th')).toHaveLength(5);
  });

  it('makes one step stand out and links every open one', () => {
    const page = render();
    expect(page.querySelectorAll(at('next-step'))).toHaveLength(1);
    expect(text(page, at('next-step'))).toBe('Give access to Claims');
    page
      .querySelectorAll('li[data-state=open]')
      .forEach(open => expect(open.querySelector('a[href]')).not.toBeNull());
    expect(text(page, `${at('goal-live')} h3`)).toBe('Live 1/3');
  });

  it('keeps one line for a finished goal', () => {
    use({ ...ONE_API, admins: 2 }, { sso: 'never' });
    const page = render();
    const team = page.querySelector(`${at('goal-team')}[data-finished]`);
    expect(team?.querySelector('a')).toBeNull();
    expect(text(page, at('home-away'))).toBe('1 step put away');
  });

  it('shows no goals while they are hidden', () => {
    setup.hidden.set(true);
    expect(render().querySelector(at('home-goals'))).toBeNull();
  });

  const failed = (status: number) =>
    failure.set(
      normalizeError(
        new HttpErrorResponse({ status, error: { error: { message: 'boom' } } })
      )
    );

  it('says that it could not load, with Retry, and claims nothing', () => {
    failed(500);
    const page = render();
    expect(text(page, at('home-failed'))).toContain('The server hit an error.');
    expect(page.querySelector('df-home-apis, df-home-start')).toBeNull();
    page
      .querySelector<HTMLButtonElement>(`${at('home-failed')} button`)
      ?.click();
    expect(setup.load).toHaveBeenCalled();
  });

  it('tells an admin without access so', () => {
    failed(403);
    const page = render();
    expect(text(page, 'h1')).toBe('Home');
    expect(text(page, at('home-no-access'))).toBe(
      'You do not have access to the setup overview.'
    );
  });

  it('gives people without admin rights their pages only', () => {
    const page = render(false);
    expect(text(page, 'h1')).toBe('Home');
    expect(page.querySelector('df-home-apis')).toBeNull();
    expect(
      page.querySelector('a[href="/api-connections/api-docs"]')
    ).not.toBeNull();
  });
});
