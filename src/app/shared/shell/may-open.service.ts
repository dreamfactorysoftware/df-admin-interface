import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  Observable,
  catchError,
  combineLatest,
  map,
  of,
  switchMap,
} from 'rxjs';
import {
  AiBudgetsAvailabilityService,
  withoutNavRoute,
} from 'src/app/adf-ai-budgets/ai-budgets-availability.service';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { routes } from 'src/app/routes';
import { DfServerSettingsService } from '../services/df-server-settings.service';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { DfUserDataService } from '../services/df-user-data.service';
import { Nav } from '../types/nav';
import { ROUTES } from '../types/routes';
import { UserSession } from '../types/user';
import { canViewAdmins } from '../utilities/admins-access';
import {
  accessibleRoutes,
  transformRoutes,
  withoutRoute,
} from '../utilities/route';
import { isOn, isWithin, navPages, navSections } from './everything-map';
import { Who, rulesFor, whoIs } from './who';

/** What a person who is no administrator finds, whatever the role says. */
const USER_TABS = [
  'apps',
  'users',
  'roles',
  'services',
  'apidocs',
  'schema/data',
  'files',
  'scripts',
  'systemInfo',
  'limits',
  'scheduler',
];

const HOME = `/${ROUTES.HOME}`;
const KEYS = `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`;
const ROLES = `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`;
/** For everybody who is signed in. */
const OPEN = [`/${ROUTES.EVERYTHING}`, `/${ROUTES.PROFILE}`];
/** Who decides about personal data is asked and shown to full administrators
 *  only, by the server too; a check of the server calls every API. */
const FULL_ONLY = [
  `/${ROUTES.API_SECURITY}/${ROUTES.DECIDERS}`,
  `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.HEALTH}`,
];
/** Second addresses of a page. */
const ALIASES: ReadonlyArray<[other: string, page: string]> = [
  [`/${ROUTES.API_SECURITY}/${ROUTES.API_KEYS}`, KEYS],
  [`/${ROUTES.API_SECURITY}/${ROUTES.ROLE_BASED_ACCESS}`, ROLES],
];

/**
 * Which pages this person is shown. The menu, Everything, the line on top and
 * the pages themselves ask here and nowhere else, so all of them offer the
 * same. It decides what is shown; the guards of the route table and the server
 * decide what is allowed.
 */
@Injectable({ providedIn: 'root' })
export class DfMayOpenService {
  private users = inject(DfUserDataService);

  private tabs = toSignal(
    this.users.userData$.pipe(switchMap(user => this.tabsOf(user))),
    { requireSync: true }
  );

  // Admins follows the same rule as its route guard, so nobody is shown a link
  // that only sends them back. Other admins on Gold depend on the root admin's
  // setting, which the environment carries.
  private admins = toSignal(
    combineLatest([
      this.users.userData$,
      inject(DfSystemConfigDataService).environment$,
    ]).pipe(map(([user, environment]) => canViewAdmins(user, environment))),
    { initialValue: false }
  );
  // These three start hidden, for root admins too, until the server is known to
  // have the page and to accept this person.
  private settings = known(inject(DfServerSettingsService).canOpen$);
  private budgets = known(inject(AiBudgetsAvailabilityService).available$);
  private semantic = known(inject(SemanticAvailabilityService).available$);

  private user = toSignal(this.users.userData$, { requireSync: true });

  /** The pages in their groups. */
  readonly nav = computed<readonly Nav[]>(() => {
    const tabs = this.tabs();
    let nav = transformRoutes(routes);
    if (tabs) nav = accessibleRoutes(nav, tabs);
    if (!this.admins()) nav = withoutRoute(nav, ROUTES.ADMINS);
    if (!this.settings()) nav = withoutRoute(nav, ROUTES.SERVER_SETTINGS);
    if (!this.budgets()) nav = withoutNavRoute(nav, ROUTES.AI_BUDGETS);
    if (!this.semantic()) {
      nav = withoutNavRoute(nav, ROUTES.AI_SEMANTIC_CATALOG);
    }
    return navSections(nav);
  });

  /** The same without the groups. */
  readonly pages = computed<readonly Nav[]>(() => navPages(this.nav()));

  /** Who is looking. */
  readonly who = computed<Who>(() => whoIs(this.user()));

  readonly seesRules = computed(() => rulesFor(this.who(), this.tabs()));

  /** The pages of a group, by the address of its old overview page. */
  pagesOf(group: string): readonly Nav[] {
    return this.nav().find(({ path }) => path === group)?.subRoutes ?? [];
  }

  /** Whether to show a link to this address, with or without parameters. */
  mayOpen(address: string): boolean {
    const url = address.split(/[?#]/)[0].replace(/\/$/, '') || HOME;
    if (this.who() === 'nobody') return false;
    if (isWithin(url, HOME)) return this.seesRules();
    if (OPEN.some(page => isWithin(url, page))) return true;
    if (FULL_ONLY.some(page => isWithin(url, page))) {
      return this.who() === 'admin';
    }
    const real = ALIASES.find(([other]) => isWithin(url, other))?.[1] ?? url;
    return this.pages().some(
      page => isOn(real, page) || isWithin(page.path, real)
    );
  }

  /** Null stands for everything. The session says `role_id`, which arrives as
   *  `roleId`. */
  private tabsOf(user: UserSession | null) {
    if (user?.isRootAdmin || (user?.isSysAdmin && !user.roleId)) {
      return of(null);
    }
    if (user?.isSysAdmin) return this.users.restrictedAccess$;
    return of(user?.id ? USER_TABS : []);
  }
}

/** A question the server cannot answer leaves the page out. */
const known = (answer$: Observable<boolean>) =>
  toSignal(answer$.pipe(catchError(() => of(false))), { initialValue: false });
