import { Injectable, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import {
  ActivatedRouteSnapshot,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Params,
  Router,
} from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { filter, merge } from 'rxjs';
import { routes } from 'src/app/routes';
import { DfSnackbarService } from '../services/df-snackbar.service';
import { ROUTES } from '../types/routes';
import {
  Breadcrumb,
  NOT_FOUND_PATH,
  generateBreadcrumb,
  recordLabelFromRouteData,
} from '../utilities/route';
import { OLD_OVERVIEWS, isWithin } from './everything-map';
import { Step, WayBack } from './way-back';

/** A name, or the key of one. */
interface Name {
  key?: string;
  label?: string;
}
/** A page to go back to. */
export type BackTo = Name & { path: string; query?: Params; testId?: string };
export interface PageHead extends Name {
  /** The page one came from. Not known, as after a reload: the list a record
   *  belongs to, else Everything. */
  back: BackTo | null;
}

const EVERYTHING = `/${ROUTES.EVERYTHING}`;
const NOT_FOUND = 'nav.notFound.header';
const PRODUCT = 'DreamFactory';
/** The words on top: from there on the way begins again. */
const WORDS = new Set([`/${ROUTES.HOME}`, EVERYTHING, `/${ROUTES.ACTIVITY}`]);
/** These write their own headline: the pages made for this interface. */
const OWN = [`/${ROUTES.HOME}`, EVERYTHING];
const OWN_EXACT = new Set([
  ...OLD_OVERVIEWS.map(([path]) => path),
  `/${ROUTES.API_SECURITY}/${ROUTES.DECIDERS}`,
  `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.HEALTH}`,
  `/${ROUTES.ACTIVITY}`,
]);
/** Records whose page begins with a sentence about them. */
const OWN_RECORD = new RegExp(`^/${ROUTES.AI}/${ROUTES.AI_MCP}/\\d+$`);
/** An API has two pages at one address: what it gives, and its settings. */
const API = new RegExp(
  `^/${ROUTES.API_CONNECTIONS}/${ROUTES.API_TYPES}/[^/]+/\\d+$`
);
/** Only group others: nothing to go back to. */
const NO_PAGE = new Set([
  ...OLD_OVERVIEWS.map(([path]) => path.slice(1)),
  `${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}`,
]);

const isNumber = ({ translationKey, label }: Breadcrumb) =>
  !translationKey && /^\d+$/.test(label);

/** What the page in view is called, on top of it and in the browser's tab. */
@Injectable({ providedIn: 'root' })
export class DfPageNameService {
  private router = inject(Router);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private title = inject(Title);

  /** Every time something about the name may be different. */
  private moved = signal(0);
  private shownTitle = '';
  private way = new WayBack();
  private left: { step: Step | null; back: boolean } | null = null;

  constructor() {
    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) this.leave(event);
      else if (event instanceof NavigationEnd) {
        this.arrive(event.urlAfterRedirects);
      } else if (
        event instanceof NavigationError ||
        (event instanceof NavigationCancel &&
          event.code !== NavigationCancellationCode.Redirect)
      ) {
        this.left = null;
      }
    });
    merge(
      this.router.events.pipe(filter(event => event instanceof NavigationEnd)),
      this.snackbar.pageLabel$,
      this.transloco.selectTranslation()
    ).subscribe(() => {
      this.moved.update(n => n + 1);
      this.nameTab();
    });
  }

  private leave({ navigationTrigger }: NavigationStart): void {
    // Sent on to another address: the page is left as the first one said.
    if (this.left) return;
    const url = this.router.url;
    const path = this.path();
    const label = this.shownTitle.replace(` | ${PRODUCT}`, '');
    // A form that made something is done, and signing in is no page.
    const nothing =
      !label ||
      label === PRODUCT ||
      path.endsWith(`/${ROUTES.CREATE}`) ||
      isWithin(path, `/${ROUTES.AUTH}`) ||
      this.route()?.routeConfig?.path === NOT_FOUND_PATH ||
      !!this.router.getCurrentNavigation()?.extras.replaceUrl;
    this.left = {
      step: nothing ? null : { url, label },
      back: navigationTrigger === 'popstate',
    };
  }

  private arrive(url: string): void {
    if (WORDS.has(url.split(/[?#]/)[0])) this.way.clear();
    else if (this.left) this.way.went(this.left.step, url, this.left);
    this.left = null;
  }

  private path(): string {
    return this.router.url.split(/[?#]/)[0];
  }

  private crumbs = computed(() => {
    this.moved();
    const route = this.route();
    if (route.routeConfig?.path === NOT_FOUND_PATH) {
      return [{ label: '', translationKey: NOT_FOUND }];
    }
    return this.named(generateBreadcrumb(routes, this.router.url), route);
  });

  /** The page one came from, with its filters. Null when it is not known: a
   *  page with a headline of its own then names the one above it. */
  readonly cameFrom = computed<BackTo | null>(() => {
    this.moved();
    const came = this.way.last;
    if (!came) return null;
    return {
      label: came.label,
      path: came.url.split(/[?#]/)[0],
      query: this.router.parseUrl(came.url).queryParams,
    };
  });

  readonly head = computed<PageHead | null>(() => {
    const crumbs = this.crumbs();
    const path = this.path();
    const last = crumbs[crumbs.length - 1];
    const lost = last?.translationKey === NOT_FOUND;
    if (!last || (!lost && this.ownsHeading(path))) return null;
    const parent = [...crumbs]
      .slice(0, -1)
      .reverse()
      .find(crumb => crumb.path && !NO_PAGE.has(crumb.path));
    // The settings of an API lead back to the API, wherever one came from.
    if (this.isSettings(path)) {
      return {
        ...this.name(last),
        back: {
          label: this.published()?.record ?? last.label,
          path,
          testId: 'settings-back',
        },
      };
    }
    const came = this.cameFrom();
    if (came) return { ...this.name(last), back: came };
    return {
      ...this.name(last),
      back: parent
        ? { ...this.parentName(parent, crumbs), path: `/${parent.path}` }
        : { key: 'nav.everything.header', path: EVERYTHING },
    };
  });

  private ownsHeading(path: string): boolean {
    return (
      OWN.some(page => isWithin(path, page)) ||
      OWN_EXACT.has(path) ||
      OWN_RECORD.test(path)
    );
  }

  /** What a page publishes for its own address. Keyed by it, so a name from
   *  before never stands on another page. */
  private published() {
    const said = this.snackbar.pageLabel$.value;
    return said && said.url === this.router.url ? said : null;
  }

  private name({ translationKey, label }: Breadcrumb): Name {
    return translationKey
      ? { key: translationKey }
      : { label: this.published()?.label ?? label };
  }

  private isSettings(path: string): boolean {
    return (
      API.test(path) &&
      this.router.parseUrl(this.router.url).queryParams['view'] === 'settings'
    );
  }

  private parentName(crumb: Breadcrumb, crumbs: Breadcrumb[]): Name {
    if (crumb.translationKey) return { key: crumb.translationKey };
    // The record a page below it belongs to: its name, not its number.
    const label = this.published()?.record;
    const above = crumbs[crumbs.indexOf(crumb) - 1];
    if (label || !above || !isNumber(crumb)) {
      return { label: label ?? crumb.label };
    }
    return { key: above.translationKey, label: above.label };
  }

  /**
   * A detail route ends in the record's id (/rate-limiting/7), so the crumb from
   * the address reads "7". The data its route has fetched knows the name, or
   * the page says it. A number is no name: until then, and for a page that has
   * none, it is the name of the page above it.
   */
  private named(
    crumbs: Breadcrumb[],
    route: ActivatedRouteSnapshot
  ): Breadcrumb[] {
    const last = crumbs[crumbs.length - 1];
    if (!last || last.translationKey) return crumbs;
    if (Object.values(route.params ?? {}).includes(last.label)) {
      last.label = recordLabelFromRouteData(route.data) ?? last.label;
      const above = crumbs[crumbs.length - 2];
      if (isNumber(last) && above && !this.published()?.label) {
        last.label = above.label;
        last.translationKey = above.translationKey;
      }
    }
    return crumbs;
  }

  private route(): ActivatedRouteSnapshot {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) route = route.firstChild;
    return route;
  }

  private nameTab(): void {
    const crumbs = this.crumbs();
    const last = crumbs[crumbs.length - 1];
    // Two pages of one address, Calls and Changes, name the tab themselves.
    const said = this.ownsHeading(this.path()) && this.published()?.label;
    const { key, label }: Name = said
      ? { label: said }
      : last
        ? this.name(last)
        : {};
    const page = key ? this.transloco.translate<string>(key) : label;
    // A key without its text yet is no name.
    const title = page && page !== key ? `${page} | ${PRODUCT}` : PRODUCT;
    if (title === this.shownTitle && title === this.title.getTitle()) return;
    this.shownTitle = title;
    this.title.setTitle(title);
  }
}
