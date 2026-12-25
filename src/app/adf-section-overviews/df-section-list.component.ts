import {
  ChangeDetectionStrategy,
  Component,
  Input,
  Signal,
  computed,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { catchError, map, of } from 'rxjs';
import { BASE_URL } from '../shared/constants/urls';
import { ROUTES } from '../shared/types/routes';
import { silent } from '../shared/utilities/http-contexts';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfSetupTextService } from '../shared/setup/setup-text.service';
import { SetupId, SetupLink } from '../shared/setup/setup.types';
import { DfNavService } from '../shared/components/df-side-nav/df-nav.service';

/** One page of the section: its name, and the state that matters there. */
export interface SectionCard {
  title: string;
  route: string;
  meta?: string;
  /** Not in this licence; the page itself says more. */
  locked?: boolean;
  /** A shortcut to what people do there. */
  next?: { label: string; link: SetupLink };
}

export interface SectionGroup {
  title?: string;
  cards: SectionCard[];
}

/** The pages of a section as rows: name, the fact that matters, a shortcut. */
@Component({
  selector: 'df-section-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgFor, NgIf, RouterLink, MatIconModule, TranslocoPipe],
  template: `
    <section
      *ngFor="let group of groups; trackBy: trackGroup"
      [class.df-section]="group.title">
      <h2 *ngIf="group.title">{{ group.title }}</h2>
      <ul class="df-list">
        <li *ngFor="let card of group.cards; trackBy: trackCard">
          <a
            class="section-card"
            [routerLink]="card.route"
            [attr.aria-label]="card.title"
            [attr.aria-describedby]="card.meta ? 'meta-' + card.route : null">
            <span class="title">
              {{ card.title }}
              <mat-icon
                *ngIf="card.locked"
                svgIcon="lock"
                role="img"
                [attr.aria-label]="'shell.locked' | transloco"></mat-icon>
              <span
                class="mark"
                *ngIf="marks().get(card.route) as mark"
                [attr.data-mark]="mark"
                role="img"
                [attr.aria-label]="'shell.mark.' + mark | transloco"></span>
            </span>
            <span
              *ngIf="card.meta"
              class="section-card__meta"
              [id]="'meta-' + card.route">
              {{ card.meta }}
            </span>
          </a>
          <a
            *ngIf="card.next as next"
            class="next"
            [routerLink]="next.link.path"
            [queryParams]="next.link.query"
            >{{ next.label }}</a
          >
        </li>
      </ul>
    </section>
  `,
  styles: [
    `
      li {
        display: flex;
        align-items: center;
      }
      li:hover {
        background: var(--df-hover);
      }
      .section-card {
        flex: 1;
        display: grid;
        grid-template-columns: minmax(180px, 300px) 1fr;
        align-items: center;
        gap: 4px 24px;
        min-height: 54px;
        padding: 0 24px;
        font-size: var(--df-font-size-md);
        text-decoration: none;
      }
      .section-card:focus-visible {
        outline-offset: -2px;
      }
      .title {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .title .mat-icon {
        width: 14px;
        height: 14px;
        color: var(--df-text-2);
      }
      .mark {
        box-sizing: border-box;
        width: 7px;
        height: 7px;
        border-radius: 50%;
      }
      .mark[data-mark='needs'] {
        background: var(--df-led-open);
      }
      .mark[data-mark='new'] {
        border: 1px solid var(--df-text-2);
      }
      .section-card__meta {
        font-size: var(--df-font-size-sm);
        color: var(--df-text-2);
      }
      .next {
        padding: 12px 24px;
        font-size: var(--df-font-size-sm);
      }
      @media (max-width: 720px) {
        .section-card {
          grid-template-columns: 1fr;
          padding: 12px 16px;
        }
        .next {
          padding: 12px 16px;
        }
      }
    `,
  ],
})
export class DfSectionListComponent {
  @Input({ required: true }) groups: readonly SectionGroup[] = [];
  /** The same marks as in the sidebar. */
  readonly marks = inject(DfNavService).marks;

  trackGroup = (_: number, group: SectionGroup) => group.title;
  trackCard = (_: number, card: SectionCard) => card.route;
}

type CardFacts = Omit<SectionCard, 'title' | 'route'>;

/**
 * The rows of a section: the pages the sidebar lists in it, in its order, with
 * what `facts` knows about them. Facts are read in a computed.
 */
export function injectSectionGroups(
  section: string,
  facts: Record<string, () => CardFacts> = {}
): Signal<SectionGroup[]> {
  const nav = inject(DfNavService);
  const label = injectNavLabel();
  const transloco = inject(TranslocoService);
  const create = (path: string) => ({
    next: {
      label: transloco.translate(`${navKey(path)}.create.header`),
      link: { path: `${path}/${ROUTES.CREATE}` },
    },
  });
  return computed(() => [
    {
      cards: nav.pagesOf(section).map(({ path, linkPath }) => ({
        title: label(path),
        route: linkPath ?? path,
        ...(HAS_CREATE.has(path) && create(path)),
        ...facts[path]?.(),
      })),
    },
  ]);
}

/** Lists that people come to in order to add something. */
const HAS_CREATE = new Set([
  `/${ROUTES.API_CONNECTIONS}/${ROUTES.EVENT_SCRIPTS}`,
  `/${ROUTES.API_CONNECTIONS}/${ROUTES.API_KEYS}`,
  `/${ROUTES.API_CONNECTIONS}/${ROUTES.ROLE_BASED_ACCESS}`,
  `/${ROUTES.ADMIN_SETTINGS}/${ROUTES.USERS}`,
  `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.CORS}`,
  `/${ROUTES.API_SECURITY}/${ROUTES.RATE_LIMITING}`,
  `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.SCHEDULER}`,
]);

/** What the setup reads already know about a page. Call it in a computed. */
export function injectSetupStatus() {
  const setup = inject(DfSetupService);
  const text = inject(DfSetupTextService);
  const transloco = inject(TranslocoService);
  const t = (key: string, params?: Record<string, unknown>) =>
    transloco.translate(`sectionOverviews.${key}`, params);

  return (id: SetupId): CardFacts => {
    const state = setup.state();
    const item = state?.items.find(i => i.id === id);
    if (!state || !item) return {};
    if (item.locked) return { locked: true };
    if (id === 'api') {
      const n = state.rows.length;
      return { meta: t(n === 1 ? 'oneApi' : n ? 'apis' : 'noApis', { n }) };
    }
    const next =
      item.state === 'open' && !item.dismissed && !setup.hidden()
        ? { next: { label: text.action(item), link: item.link } }
        : {};
    // Per API. Without an API it applies to, there is nothing to count.
    if (item.of !== undefined) {
      if (item.done) {
        return {
          meta: t('coverage', { done: item.done, of: item.of }),
          ...next,
        };
      }
      return item.of || item.none ? { meta: t('none'), ...next } : {};
    }
    // "Not needed" is an answer to a suggestion, not the state of the page.
    return { meta: t(`${id}.${item.state === 'ok' ? 'ok' : 'open'}`), ...next };
  };
}

/** How many records a page lists: from the setup reads for services, with one
 *  small request for the rest. Nothing while unknown. */
export function injectCounts() {
  const setup = inject(DfSetupService);
  const http = inject(HttpClient);
  const transloco = inject(TranslocoService);
  const meta = (n: number | undefined) =>
    n === undefined
      ? {}
      : { meta: n ? String(n) : transloco.translate('sectionOverviews.none') };
  return {
    services: (groups: string[], none?: string) => {
      const n = setup.countIn(groups);
      return n === 0 && none ? { meta: transloco.translate(none) } : meta(n);
    },
    /** Call it once, outside a computed; read the result inside. */
    records: (path: string, fields = 'id') => {
      const count = toSignal(
        http
          .get<{ resource?: unknown[]; meta?: { count?: number } }>(
            `${BASE_URL}/${path}`,
            {
              params: { fields, limit: 1, include_count: true },
              context: silent(),
            }
          )
          .pipe(
            map(res => res.meta?.count ?? res.resource?.length),
            catchError(() => of(undefined))
          )
      );
      return () => meta(count());
    },
  };
}

const navKey = (path: string) => `nav${path.replace(/\//g, '.')}`;

/** The page's name as the sidebar shows it. */
export function injectNavLabel() {
  const transloco = inject(TranslocoService);
  return (route: string): string => transloco.translate(`${navKey(route)}.nav`);
}
