import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterModule,
} from '@angular/router';
import { DfAuthService } from 'src/app/adf-user-management/services/df-auth.service';
import { DfBreakpointService } from 'src/app/shared/services/df-breakpoint.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
import { DfPresentationService } from '../../services/df-presentation.service';
import { DfSetupMeterComponent } from '../../setup/df-setup-meter.component';
import { Title } from '@angular/platform-browser';
import { DfSetupService } from '../../setup/df-setup.service';
import { routes } from 'src/app/routes';
import {
  accessibleRoutes,
  Breadcrumb,
  NOT_FOUND_PATH,
  generateBreadcrumb,
  recordLabelFromRouteData,
  transformRoutes,
  withoutRoute,
} from '../../utilities/route';
import { Nav } from '../../types/nav';
import { ROUTES } from '../../types/routes';
import { canViewAdmins } from '../../utilities/admins-access';
import { hasNoAdminAppRole } from '../../utilities/app-role';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { AsyncPipe, NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import { DfErrorService } from 'src/app/shared/services/df-error.service';
import { DfLicenseCheckService } from '../../services/df-license-check.service';
import { DfTrialService } from '../../services/df-trial.service';
import { combineLatest, filter, map, merge, of, switchMap } from 'rxjs';
import { DfNavService } from './df-nav.service';
import { isWithin, navSections } from './nav-sections';
import { DfCommandPaletteService } from '../df-command-palette/df-command-palette.service';
import { UntilDestroy } from '@ngneat/until-destroy';
import { DfThemeToggleComponent } from '../df-theme-toggle/df-theme-toggle.component';
import { DfLogoComponent } from '../df-logo/df-logo.component';
import { DfAuthPanelComponent } from '../df-auth-panel/df-auth-panel.component';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfPaywallService } from '../../services/df-paywall.service';
import { DfSystemConfigDataService } from '../../services/df-system-config-data.service';
import { DfServerSettingsService } from '../../services/df-server-settings.service';
import {
  AiBudgetsAvailabilityService,
  withoutNavRoute,
} from 'src/app/adf-ai-budgets/ai-budgets-availability.service';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
const OPEN_SECTIONS_KEY = 'navOpen';

function readOpenSections(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY) ?? 'null');
    if (Array.isArray(saved)) return saved;
  } catch {
    /* corrupt value: fall through to the default */
  }
  return [];
}

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-side-nav',
  templateUrl: './df-side-nav.component.html',
  styleUrls: ['./df-side-nav.component.scss'],
  standalone: true,
  imports: [
    MatSidenavModule,
    MatIconModule,
    MatToolbarModule,
    MatButtonModule,
    RouterModule,
    MatMenuModule,
    TranslocoPipe,
    AsyncPipe,
    NgIf,
    NgFor,
    NgTemplateOutlet,
    DfThemeToggleComponent,
    DfLogoComponent,
    DfAuthPanelComponent,
    DfSetupMeterComponent,
  ],
})
export class DfSideNavComponent implements OnInit {
  small = false;
  navOpen = false;
  isLoggedIn$ = this.userDataService.isLoggedIn$;
  userData$ = this.userDataService.userData$;
  /** Signed-in non-admin without a role for the admin app: pages cannot load data. */
  noAdminAppRole$ = this.userData$.pipe(map(hasNoAdminAppRole));
  hasError$ = this.errorService.hasError$;
  licenseCheck$ = this.licenseCheckService.licenseCheck$;
  /** Non-null on Docker trial instances; gates the subscription strip. */
  trial$ = this.trialService.trial$;
  licenseType = 'OPEN SOURCE';
  /** Sections the person opened; remembered between visits. */
  private openSections = new Set<string>(readOpenSections());
  /** The groups around the current page are open as well, unless closed here. */
  private closedHere = new Set<string>();
  /** Path of the section that holds the current page. */
  activeSection?: string;
  readonly searchKeys = /Mac|iPhone|iPad/.test(navigator.platform)
    ? '⌘K'
    : 'Ctrl K';

  constructor(
    private breakpointService: DfBreakpointService,
    private userDataService: DfUserDataService,
    private authService: DfAuthService,
    private router: Router,
    private errorService: DfErrorService,
    private licenseCheckService: DfLicenseCheckService,
    private transloco: TranslocoService,
    private snackbarService: DfSnackbarService,
    private paywallService: DfPaywallService,
    private systemConfigDataService: DfSystemConfigDataService,
    private commandPalette: DfCommandPaletteService,
    private trialService: DfTrialService,
    private serverSettingsService: DfServerSettingsService,
    private aiBudgetsAvailability: AiBudgetsAvailabilityService,
    private semanticAvailability: SemanticAvailabilityService,
    readonly presentation: DfPresentationService,
    readonly setup: DfSetupService,
    readonly navList: DfNavService,
    private title: Title
  ) {}

  ngOnInit(): void {
    combineLatest([
      this.breakpointService.isSmallScreen,
      this.isLoggedIn$,
    ]).subscribe(([small, loggedIn]) => {
      this.small = small;
      this.navOpen = loggedIn && !small;
    });
    this.userData$
      .pipe(
        switchMap(userData => {
          if (userData?.isRootAdmin) {
            return of(null);
          }
          if (
            userData?.isSysAdmin &&
            (!userData.roleId || !userData?.id || !userData?.role_id)
          ) {
            return of(null);
          }
          if (
            userData?.isSysAdmin &&
            (userData.roleId || userData?.id || userData?.role_id)
          ) {
            return this.userDataService.restrictedAccess$;
          }
          if (userData?.roleId || userData?.id || userData?.role_id) {
            return of([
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
            ]);
          }
          return of([]);
        })
      )
      .subscribe(accessByTabs => {
        this.accessByTabs = accessByTabs;
        this.rebuildNav();
      });
    // Admins follows the same rule as its route guard, so nobody is shown
    // a link that only sends them back Home. Other admins on Gold depend on
    // the root admin's setting, which the environment carries.
    combineLatest([
      this.userData$,
      this.systemConfigDataService.environment$,
    ]).subscribe(([userData, environment]) => {
      const canOpen = canViewAdmins(userData, environment);
      if (canOpen !== this.canOpenAdmins) {
        this.canOpenAdmins = canOpen;
        this.rebuildNav();
      }
    });
    // Server Settings needs a backend that has system/server_setting. The
    // entry stays out until that is known, then the nav is rebuilt once.
    this.serverSettingsService.canOpen$.subscribe(canOpen => {
      if (canOpen !== this.canOpenServerSettings) {
        this.canOpenServerSettings = canOpen;
        this.rebuildNav();
      }
    });
    // The Budgets entry shows only once the server is known to have the
    // budget API and to accept this user. It starts hidden for everyone,
    // root admins included, who skip the tab filter.
    this.aiBudgetsAvailability.available$.subscribe(available => {
      if (available !== this.aiBudgetsAvailable) {
        this.aiBudgetsAvailable = available;
        this.rebuildNav();
      }
    });
    // The same for the Semantic Catalog entry (df-semantic).
    this.semanticAvailability.available$.subscribe(available => {
      if (available !== this.semanticAvailable) {
        this.semanticAvailable = available;
        this.rebuildNav();
      }
    });
    this.systemConfigDataService.environment$
      .pipe(map(env => env.platform?.license ?? 'OPEN SOURCE'))
      .subscribe(license => (this.licenseType = license));
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        const before = this.activeSection;
        this.findActiveSection();
        if (this.activeSection !== before) this.closedHere.clear();
        if (this.small) this.navOpen = false;
        this.showCurrent();
      });
    // The page name in the browser tab: once the route is known, when a page
    // publishes its record's name, and when the translations arrive.
    merge(
      this.router.events.pipe(filter(event => event instanceof NavigationEnd)),
      this.snackbarService.pageLabel$,
      this.transloco.selectTranslation()
    ).subscribe(() => {
      const key = this.currentCrumb?.translationKey;
      const page = key
        ? this.transloco.translate(key)
        : (this.pageLabelOverride ?? this.currentCrumbLabel);
      const known = page && page !== key;
      this.title.setTitle(known ? `${page} | DreamFactory` : 'DreamFactory');
    });
    this.setup.start();
  }

  private accessByTabs: Array<string> | null = null;
  private canOpenServerSettings = false;
  private canOpenAdmins = false;
  private aiBudgetsAvailable = false;
  private semanticAvailable = false;

  private rebuildNav(): void {
    const nav = this.accessByTabs
      ? accessibleRoutes(transformRoutes(routes), this.accessByTabs)
      : transformRoutes(routes);
    const withAdmins = this.canOpenAdmins
      ? nav
      : withoutRoute(nav, ROUTES.ADMINS);
    const withSettings = this.canOpenServerSettings
      ? withAdmins
      : withoutRoute(withAdmins, ROUTES.SERVER_SETTINGS);
    const withBudgets = this.aiBudgetsAvailable
      ? withSettings
      : withoutNavRoute(withSettings, ROUTES.AI_BUDGETS);
    this.navList.nav.set(
      navSections(
        this.semanticAvailable
          ? withBudgets
          : withoutNavRoute(withBudgets, ROUTES.AI_SEMANTIC_CATALOG)
      )
    );
    this.navList.noteOpened();
    this.findActiveSection();
    this._breadCrumbsUrl = undefined;
  }

  /** Home writes its own headline. */
  get ownsHeading(): boolean {
    return this.router.url.split('?')[0] === `/${ROUTES.HOME}`;
  }

  /** Last breadcrumb = the current page; rendered as the content H1. */
  get currentCrumb() {
    const crumbs = this.breadCrumbs;
    return crumbs.length ? crumbs[crumbs.length - 1] : undefined;
  }

  /** Punch 5: detail pages publish their entity label keyed by URL
   * (DfSnackbarService.setPageLabel); prefer it over a raw dynamic URL
   * segment (e.g. the numeric service id) for the H1. URL keying means a
   * stale label can never title another page. */
  get pageLabelOverride(): string | undefined {
    const crumb = this.currentCrumb;
    if (!crumb || crumb.translationKey) {
      return undefined;
    }
    const override = this.snackbarService.pageLabel$.value;
    return override && override.url === this.router.url
      ? override.label
      : undefined;
  }

  logout() {
    this.authService.logout();
  }

  isActive(nav: Nav) {
    // Redirect-backed items (linkPath, e.g. API Builder) must match on
    // their destination URL: the redirect's own path never appears in
    // router.url, so matching nav.path alone can never highlight them.
    return isWithin(
      this.router.url.split('?')[0].split('#')[0],
      this.navLink(nav)
    );
  }

  // Nav routes are static, so the label key is computed once per route
  // instead of allocating split/join intermediates on every CD cycle.
  private navLabelCache = new Map<string, string>();
  navLabel(route: string) {
    let label = this.navLabelCache.get(route);
    if (label === undefined) {
      const segments = route.replace('/', '').split('/').join('.');
      label = `nav.${segments}.nav`;
      this.navLabelCache.set(route, label);
    }
    return label;
  }

  navLink(nav: Nav) {
    return nav.linkPath ?? nav.path;
  }
  // Memoized on router.url: generateBreadcrumb walks the route table
  // recursively and allocates arrays per visited route, and the side-nav
  // renders on every page, so this ran on every CD tick app-wide.
  private _breadCrumbs: ReturnType<typeof generateBreadcrumb> = [];
  private _breadCrumbsUrl?: string;
  /** False while the last crumb is a record's raw URL segment. */
  private lastCrumbNamed = true;
  get breadCrumbs() {
    if (this._breadCrumbsUrl !== this.router.url) {
      this._breadCrumbsUrl = this.router.url;
      const route = this.currentRoute();
      this._breadCrumbs =
        route.routeConfig?.path === NOT_FOUND_PATH
          ? [{ label: '', translationKey: 'nav.notFound.header' }]
          : generateBreadcrumb(routes, this.router.url);
      this.nameRecordCrumb(this._breadCrumbs, route);
      this.placeInSection(this._breadCrumbs);
    }
    return this._breadCrumbs;
  }

  /** The path starts at the section that lists the page. */
  private placeInSection(crumbs: Breadcrumb[]): void {
    const section = this.navList
      .nav()
      .find(nav => nav.subRoutes && this.lists(nav));
    const path = section?.path.slice(1);
    if (!path || crumbs.length < 2 || crumbs[0].path === path) return;
    crumbs[0] = { label: path, path, translationKey: `nav.${path}.header` };
  }

  /** The crumb before the last one, when it is a record's raw id. */
  private parentRecordCrumb?: Breadcrumb;

  /**
   * A detail route ends in the record's id (/rate-limiting/7, /users/12), so
   * the crumb generated from the URL reads "7". Replace it with the record's
   * own name, taken from the data the route's resolver has already fetched.
   * When no resolver names the record, the label its page publishes stands in
   * (see currentCrumbLabel), and until then the raw segment.
   */
  private nameRecordCrumb(
    crumbs: Breadcrumb[],
    route: ActivatedRouteSnapshot
  ): void {
    this.lastCrumbNamed = true;
    this.parentRecordCrumb = undefined;
    const last = crumbs[crumbs.length - 1];
    // translationKey marks a static segment (its label comes from i18n); only
    // dynamic segments print the raw URL text.
    if (!last || last.translationKey) {
      return;
    }
    const isRecord = (crumb?: Breadcrumb) =>
      !!crumb &&
      !crumb.translationKey &&
      Object.values(route.params ?? {}).includes(crumb.label);
    // A trailing static segment (:id/scope) names a page of the record before.
    if (!isRecord(last)) {
      const parent = crumbs[crumbs.length - 2];
      this.parentRecordCrumb = isRecord(parent) ? parent : undefined;
      return;
    }
    const label = recordLabelFromRouteData(route.data);
    if (label) {
      last.label = label;
    }
    this.lastCrumbNamed = !!label;
  }

  private currentRoute(): ActivatedRouteSnapshot {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    return route;
  }

  linkCrumbLabel(crumb: Breadcrumb): string {
    const published = this.snackbarService.pageLabel$.value;
    return (
      (crumb === this.parentRecordCrumb &&
        published?.url === this.router.url &&
        published.record) ||
      crumb.label
    );
  }

  /** The current page in the breadcrumb: the published page label when the
   *  crumb would otherwise print the record's raw URL segment. */
  get currentCrumbLabel(): string | undefined {
    return (
      (!this.lastCrumbNamed && this.pageLabelOverride) ||
      this.currentCrumb?.label
    );
  }

  handleNavClick(nav: Nav) {
    // Leaf nav items now route via [routerLink] on <a>; this handler only
    // clears any route-level error banner so the new page starts clean.
    // Kept as a (click) handler rather than a router-event subscription
    // because we want to wipe the error *before* the navigation renders.
    this.errorService.error = null;
    // Still useful for programmatic callers (keyboard shortcuts / search)
    // that don't trigger the anchor. No-op when the anchor has already
    // navigated to the same URL.
    const linkPath = this.navLink(nav);
    if (this.router.url !== linkPath) {
      this.router.navigate([linkPath]);
    }
  }

  @ViewChild('navEntries') private navEntries?: ElementRef<HTMLElement>;

  /** Scrolls the entry of the current page into view, once it is rendered.
   *  Not with scrollIntoView: in Chrome the next Tab would then start there. */
  showCurrent(): void {
    setTimeout(() => {
      const nav = this.navEntries?.nativeElement;
      const box = nav?.closest('.mat-drawer-inner-container');
      const entry = nav?.querySelector('a.active');
      if (!box || !entry) return;
      const view = box.getBoundingClientRect();
      const { top, bottom } = entry.getBoundingClientRect();
      if (top < view.top) box.scrollTop -= view.top - top;
      else if (bottom > view.bottom) box.scrollTop += bottom - view.bottom;
    });
  }

  isOpen(nav: Nav): boolean {
    return (
      this.openSections.has(nav.path) ||
      (!this.closedHere.has(nav.path) &&
        (nav.path === this.activeSection || this.lists(nav)))
    );
  }

  /** Closed: open it and go to its overview. Open: go to the overview, or
   *  close it when already there. */
  toggleSection(nav: Nav): void {
    if (this.isOpen(nav) && this.isExactly(nav)) {
      this.setOpen(nav, false);
    } else {
      this.setOpen(nav, true);
      this.handleNavClick(nav);
    }
  }

  setOpen(nav: Nav, open: boolean): void {
    if (open) {
      this.openSections.add(nav.path);
      this.closedHere.delete(nav.path);
    } else {
      this.openSections.delete(nav.path);
      this.closedHere.add(nav.path);
    }
    localStorage.setItem(
      OPEN_SECTIONS_KEY,
      JSON.stringify([...this.openSections])
    );
  }

  /** The current page is one of its entries. */
  private lists(nav: Nav): boolean {
    return (nav.subRoutes ?? []).some(
      sub => this.isActive(sub) || this.lists(sub)
    );
  }

  /** By what a section lists; its address only decides for the overview. */
  private findActiveSection(): void {
    const sections = this.navList.nav().filter(nav => nav.subRoutes);
    this.activeSection = (
      sections.find(nav => this.isExactly(nav)) ??
      sections.find(nav => this.lists(nav)) ??
      sections.find(nav => this.isActive(nav))
    )?.path;
  }

  isExactly(nav: Nav): boolean {
    return this.router.url.split('?')[0] === this.navLink(nav);
  }

  /** Stable data-testid for a leaf nav item. */
  navTestId(path: string): string {
    return `nav-${this.normalizePath(path)}`;
  }

  /** Stable data-testid for a nav category (expansion panel header). */
  navGroupTestId(path: string): string {
    return `nav-group-${this.normalizePath(path)}`;
  }

  trackByNavPath = (_: number, item: Nav) => item.path;

  private normalizePath(path: string): string {
    return path.replace(/^\/+/, '').replace(/\//g, '-') || 'root';
  }

  handleSearchClick() {
    this.commandPalette.toggle();
  }

  handleLanguageChange(language: string) {
    this.transloco.setActiveLang(language);
    localStorage.setItem('language', language);
  }

  get activeLanguage() {
    return this.transloco.getActiveLang();
  }

  get availableLanguages() {
    return this.transloco.getAvailableLangs() as string[];
  }

  isFeatureLocked(route: string, licenseType: string): boolean {
    return this.paywallService.isFeatureLocked(route, licenseType);
  }
}
