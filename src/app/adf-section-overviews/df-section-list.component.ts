import {
  ChangeDetectionStrategy,
  Component,
  Input,
  inject,
} from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import { DfSetupService } from '../shared/setup/df-setup.service';
import { SetupLink } from '../shared/setup/setup.types';

/** One page of the section: its name, and the state that matters there. */
export interface SectionCard {
  title: string;
  route: string;
  meta?: string;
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
  imports: [NgFor, NgIf, RouterLink],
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
            <span class="title">{{ card.title }}</span>
            <span
              *ngIf="card.meta"
              class="section-card__meta"
              [id]="'meta-' + card.route"
              >{{ card.meta }}</span
            >
          </a>
          <a
            *ngIf="card.next as next"
            class="act"
            [routerLink]="next.link.path"
            [queryParams]="next.link.query"
            >{{ next.label }}</a
          >
        </li>
      </ul>
    </section>
  `,
  styleUrls: ['./df-section-list.component.scss'],
})
export class DfSectionListComponent {
  @Input({ required: true }) groups: readonly SectionGroup[] = [];

  // By place: a group keeps its rows when its title appears later.
  trackGroup = (index: number) => index;
  trackCard = (_: number, card: SectionCard) => card.route;
}

/** How many records a page lists: from the setup reads. Nothing while
 *  unknown. */
export function injectCounts() {
  const setup = inject(DfSetupService);
  const transloco = inject(TranslocoService);
  const meta = (n: number | undefined) =>
    n === undefined
      ? {}
      : { meta: n ? String(n) : transloco.translate('sectionOverviews.none') };
  return {
    services: (groups: string[]) => {
      const n = setup.countIn(groups);
      const builtIn = n === undefined ? 0 : setup.builtInOf(groups);
      return builtIn
        ? {
            meta: transloco.translate(
              `sectionOverviews.${n ? 'andBuiltIn' : 'builtIn'}`,
              { n, builtIn }
            ),
          }
        : meta(n);
    },
  };
}

const navKey = (path: string) => `nav${path.replace(/\//g, '.')}`;

/** The page's name as the sidebar shows it. */
export function injectNavLabel() {
  const transloco = inject(TranslocoService);
  return (route: string): string => transloco.translate(`${navKey(route)}.nav`);
}
