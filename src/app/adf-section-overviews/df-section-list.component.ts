import {
  ChangeDetectionStrategy,
  Component,
  Input,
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
import { silent } from '../shared/utilities/http-contexts';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { DfSetupTextService } from '../shared/setup/setup-text.service';
import { PortState, SetupId, SetupLink } from '../shared/setup/setup.types';

/** One page of the section: its name, and the state that matters there. */
export interface SectionCard {
  title: string;
  route: string;
  meta?: string;
  state?: PortState;
  /** Not in this licence; the page itself says more. */
  locked?: boolean;
  /** What to do there next; `name` when the label alone is ambiguous. */
  next?: { label: string; name?: string; link: SetupLink };
}

export interface SectionGroup {
  title?: string;
  cards: SectionCard[];
}

/** The pages of a section as rows: name, state, next step. */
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
            </span>
            <span
              *ngIf="card.meta"
              class="section-card__meta"
              [id]="'meta-' + card.route">
              <span class="port" *ngIf="card.state" [attr.data-st]="card.state"
                ><i class="lk"></i><i class="ac"></i
              ></span>
              {{ card.meta }}
            </span>
          </a>
          <a
            *ngIf="card.next as next"
            class="next"
            [routerLink]="next.link.path"
            [queryParams]="next.link.query"
            [attr.aria-label]="next.name || null"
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
      .section-card__meta {
        display: flex;
        align-items: center;
        gap: 12px;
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
  @Input({ required: true }) groups: SectionGroup[] = [];

  trackGroup = (_: number, group: SectionGroup) => group.title;
  trackCard = (_: number, card: SectionCard) => card.route;
}

type SetupStatus = Omit<SectionCard, 'title' | 'route'>;

/** What the setup reads already know about a page. Call it in a computed. */
export function injectSetupStatus() {
  const setup = inject(DfSetupService);
  const text = inject(DfSetupTextService);
  const transloco = inject(TranslocoService);
  const t = (key: string, params?: Record<string, unknown>) =>
    transloco.translate(`sectionOverviews.${key}`, params);

  return (id: SetupId): SetupStatus => {
    const state = setup.state();
    const item = state?.items.find(i => i.id === id);
    if (!state || !item) return {};
    if (item.locked) return { locked: true };
    if (item.dismissed) {
      return { meta: transloco.translate('setup.idle.dismissed') };
    }
    const next =
      item.state === 'open' && !setup.hidden()
        ? { label: text.action(item), link: item.link }
        : undefined;
    if (id === 'api') {
      const n = state.rows.length;
      return { meta: t(n === 1 ? 'oneApi' : n ? 'apis' : 'noApis', { n }) };
    }
    if (item.of !== undefined) {
      // Per API. Without an API it applies to, there is nothing to count.
      return item.of
        ? {
            meta: t('coverage', { done: item.done, of: item.of }),
            state: item.state,
            next,
          }
        : item.none
          ? { meta: t('none') }
          : {};
    }
    return { meta: t(`${id}.${item.state}`), state: item.state, next };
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
    services: (groups: string[]) => meta(setup.countIn(groups)),
    /** Call it once, outside a computed; read the result inside. */
    records: (path: string) => {
      const count = toSignal(
        http
          .get<{ resource?: unknown[]; meta?: { count?: number } }>(
            `${BASE_URL}/${path}`,
            {
              params: { fields: 'id', limit: 1, include_count: true },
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

/** The page's name as the sidebar shows it. */
export function injectNavLabel() {
  const transloco = inject(TranslocoService);
  return (route: string): string =>
    transloco.translate(`nav${route.replace(/\//g, '.')}.nav`);
}
