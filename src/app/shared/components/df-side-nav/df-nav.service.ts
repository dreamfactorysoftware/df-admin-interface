import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { DfUserDataService } from '../../services/df-user-data.service';
import { DfSetupService } from '../../setup/df-setup.service';
import { Nav } from '../../types/nav';
import { isWithin, navPages } from './nav-sections';

/** needs = act now; new = available here and not used yet. */
export type NavMark = 'needs' | 'new';

/**
 * What the sidebar lists for this person. The search and the section pages
 * read the same list, so all three always offer the same.
 */
@Injectable({ providedIn: 'root' })
export class DfNavService {
  private setup = inject(DfSetupService);
  private router = inject(Router);
  private user = toSignal(inject(DfUserDataService).userData$);

  readonly nav = signal<readonly Nav[]>([]);
  readonly pages = computed(() => navPages(this.nav()));

  /** Changes when a page is opened. */
  private opened = signal(0);
  private seen = computed(() => {
    this.opened();
    return readSeen(this.user()?.id);
  });

  /** Path -> mark, for pages and for the sections around them. */
  readonly marks = computed(() => {
    const [needs, fresh, seen] = [
      this.setup.navNeeds?.(),
      this.setup.navNew?.(),
      this.seen(),
    ];
    const marks = new Map<string, NavMark>();
    const visit = (entry: Nav): NavMark | undefined => {
      const inner = (entry.subRoutes ?? []).map(visit);
      const mark =
        needs?.has(entry.path) || inner.includes('needs')
          ? 'needs'
          : (fresh?.has(entry.path) && !seen.has(entry.path)) ||
              inner.includes('new')
            ? 'new'
            : undefined;
      if (mark) marks.set(entry.path, mark);
      return mark;
    };
    this.nav().forEach(visit);
    return marks;
  });

  constructor() {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => this.noteOpened());
  }

  /** Pages of the section with this address, as the sidebar lists them. */
  pagesOf(section: string): readonly Nav[] {
    return this.nav().find(entry => entry.path === section)?.subRoutes ?? [];
  }

  /** The circle goes away once this person has opened the page. */
  noteOpened(): void {
    const id = this.user()?.id;
    if (!id) return;
    const url = this.router.url.split(/[?#]/)[0];
    const seen = this.seen();
    const opened = this.pages()
      .filter(page => isWithin(url, page.linkPath ?? page.path))
      .map(page => page.path)
      .filter(path => !seen.has(path));
    if (!opened.length) return;
    try {
      localStorage.setItem(seenKey(id), JSON.stringify([...seen, ...opened]));
      this.opened.update(n => n + 1);
    } catch {
      // Without storage the circle stays.
    }
  }
}

const seenKey = (id: number) => `navSeen.${id}`;

function readSeen(id?: number): ReadonlySet<string> {
  try {
    const saved = id && JSON.parse(localStorage.getItem(seenKey(id)) ?? '[]');
    return new Set(Array.isArray(saved) ? saved : []);
  } catch {
    return new Set();
  }
}
