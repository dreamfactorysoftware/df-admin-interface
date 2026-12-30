import { NgFor } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { filter, map } from 'rxjs';
import { ROUTES } from '../types/routes';
import { DfEmptyServerService } from './df-empty-server.service';
import { isWithin } from './everything-map';
import { DfMayOpenService } from './may-open.service';

type WordId = 'rules' | 'calls' | 'changes' | 'everything';

const HOME = `/${ROUTES.HOME}`;
const ACTIVITY = `/${ROUTES.ACTIVITY}`;
const EVERYTHING = `/${ROUTES.EVERYTHING}`;
const WORDS: ReadonlyArray<{
  id: WordId;
  path: string;
  query?: Record<string, string>;
}> = [
  { id: 'rules', path: HOME },
  { id: 'calls', path: ACTIVITY },
  { id: 'changes', path: ACTIVITY, query: { view: 'changes' } },
  { id: 'everything', path: EVERYTHING },
];

/** The word an address belongs to. What is in none of the first three is found
 *  under Everything. */
export function wordOf(url: string): WordId {
  const [path, query] = url.split('#')[0].split('?');
  if (isWithin(path, HOME)) return 'rules';
  if (isWithin(path, ACTIVITY)) {
    return new URLSearchParams(query).get('view') === 'changes'
      ? 'changes'
      : 'calls';
  }
  return 'everything';
}

/** Rules, Calls, Changes, Everything: on top, and at the bottom of a phone. */
@Component({
  selector: 'df-shell-menu',
  standalone: true,
  imports: [NgFor, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav [attr.aria-label]="'shell.nav' | transloco">
      <a
        *ngFor="let word of words(); trackBy: byId"
        [routerLink]="word.path"
        [queryParams]="word.query"
        [attr.data-testid]="'menu-' + word.id"
        [attr.aria-current]="word.id === now() ? 'page' : null"
        >{{ 'shell.menu.' + word.id | transloco }}</a
      >
    </nav>
  `,
  styleUrls: ['./df-shell-menu.component.scss'],
})
export class DfShellMenuComponent {
  private router = inject(Router);
  private may = inject(DfMayOpenService);
  private server = inject(DfEmptyServerService);

  private url = toSignal(
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      map(() => this.router.url)
    ),
    { initialValue: this.router.url }
  );
  readonly words = computed(() =>
    WORDS.filter(
      ({ id, path }) =>
        id === 'everything' ||
        // Nothing to look at yet. While that is not known, the words stand: a
        // menu that shrinks for a moment is worse than a word too many.
        (this.server.empty() !== true && this.may.mayOpen(path))
    )
  );
  /** The first page of somebody without Rules is Everything. The first page of
   *  an empty server is none of the words. */
  readonly now = computed<WordId | null>(() => {
    const word = wordOf(this.url());
    if (word === 'rules' && this.server.empty()) return null;
    return this.words().some(({ id }) => id === word) ? word : 'everything';
  });

  byId = (_: number, { id }: { id: WordId }) => id;
}
