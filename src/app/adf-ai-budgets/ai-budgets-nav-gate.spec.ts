import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { Nav } from 'src/app/shared/types/nav';
import { ROUTES } from 'src/app/shared/types/routes';
import { UserSession } from 'src/app/shared/types/user';
import { AiBudgetsAvailabilityService } from './ai-budgets-availability.service';

/**
 * The Budgets entry in the list every menu, search and page asks. It must stay hidden until the
 * server is known to have the budget API, for every kind of user: a root
 * admin gets the whole route table with no tab filter, so the gate cannot
 * live in the tab filter alone.
 */
describe('what is listed: AI Budgets entry', () => {
  let available$: BehaviorSubject<boolean>;
  let userData$: BehaviorSubject<UserSession | null>;
  let restrictedAccess$: BehaviorSubject<string[]>;

  const aiRoutes = (): ROUTES[] =>
    TestBed.inject(DfMayOpenService)
      .pages()
      .filter((item: Nav) => item.path.startsWith('/ai/'))
      .map((item: Nav) => item.route);

  function create(user: Partial<UserSession>, tabs: string[] = []) {
    userData$.next(user as UserSession);
    restrictedAccess$.next(tabs);
    TestBed.inject(DfMayOpenService);
  }

  beforeEach(() => {
    available$ = new BehaviorSubject<boolean>(false);
    userData$ = new BehaviorSubject<UserSession | null>(null);
    restrictedAccess$ = new BehaviorSubject<string[]>([]);
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [
        { provide: AiBudgetsAvailabilityService, useValue: { available$ } },
        {
          provide: DfUserDataService,
          useValue: {
            userData$,
            restrictedAccess$,
            isLoggedIn$: of(true),
            get userData() {
              return userData$.value;
            },
          },
        },
      ],
    });
  });

  const rootAdmin = { id: 1, isRootAdmin: true, isSysAdmin: true };
  // An admin limited to tabs: the server gives such an admin a role.
  const restrictedAdmin = {
    id: 2,
    isRootAdmin: false,
    isSysAdmin: true,
    roleId: 9,
    role_id: 9,
  };

  it('is hidden from a root admin until the server is known to have budgets', () => {
    create(rootAdmin);
    expect(aiRoutes()).toContain(ROUTES.AI_USAGE);
    expect(aiRoutes()).not.toContain(ROUTES.AI_BUDGETS);
  });

  it('appears once the check passes, with no reload', () => {
    create(rootAdmin);
    expect(aiRoutes()).not.toContain(ROUTES.AI_BUDGETS);
    available$.next(true);
    expect(aiRoutes()).toContain(ROUTES.AI_BUDGETS);
  });

  it('goes away again when the check stops passing', () => {
    available$.next(true);
    create(rootAdmin);
    expect(aiRoutes()).toContain(ROUTES.AI_BUDGETS);
    available$.next(false);
    expect(aiRoutes()).not.toContain(ROUTES.AI_BUDGETS);
  });

  it('leaves every other nav entry as it was', () => {
    create(rootAdmin);
    const hidden = JSON.stringify(TestBed.inject(DfMayOpenService).nav());
    available$.next(true);
    const shown = TestBed.inject(DfMayOpenService).nav();
    const rest = shown.map((group: Nav) => ({
      ...group,
      subRoutes: group.subRoutes?.filter(
        (item: Nav) => item.route !== ROUTES.AI_BUDGETS
      ),
    }));
    expect(JSON.stringify(rest)).toBe(hidden);
  });

  it('is hidden from a restricted admin whom the server refuses, like any dead link', () => {
    create(restrictedAdmin, ['apps']);
    expect(aiRoutes()).toContain(ROUTES.AI_USAGE);
    expect(aiRoutes()).not.toContain(ROUTES.AI_BUDGETS);
  });

  it('follows the tab model of its AI siblings when the server accepts a restricted admin', () => {
    available$.next(true);
    // No AI tab exists in the restricted admin model: the AI pages are always
    // allowed, and Budgets sits in that same list.
    create(restrictedAdmin, ['apps']);
    expect(aiRoutes()).toContain(ROUTES.AI_USAGE);
    expect(aiRoutes()).toContain(ROUTES.AI_BUDGETS);
    // The tab filter did run: a page whose tab is missing is gone.
    expect(
      TestBed.inject(DfMayOpenService)
        .nav()
        .flatMap((group: Nav) => group.subRoutes ?? [])
        .map((item: Nav) => item.route)
    ).not.toContain(ROUTES.RATE_LIMITING);
  });
});
