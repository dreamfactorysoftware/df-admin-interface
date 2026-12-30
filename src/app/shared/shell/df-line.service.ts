import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subject, filter } from 'rxjs';
import { DfUserDataService } from '../services/df-user-data.service';
import { isKeyLink } from '../utilities/key-link-page';
import { coverSecrets, inOneLine, secretsIn, uncover } from './line-text';
import { visitAddress } from './visits';

const RECENT_MAX = 12;

/**
 * The line on top: what stands in it, and which pages this person opened. What
 * somebody types or pastes stays in memory: it is in no address, no history
 * and no log.
 */
@Injectable({ providedIn: 'root' })
export class DfLineService {
  private router = inject(Router);
  private user = inject(DfUserDataService);

  /** As it was typed or pasted, with every line and every secret. Readers get
   *  this; nothing shows it. */
  private raw = signal('');
  readonly text = this.raw.asReadonly();
  /** What the line shows. */
  readonly shown = computed(() => inOneLine(coverSecrets(this.raw())));
  /** Something in it is covered. */
  readonly secret = computed(() => secretsIn(this.raw()).length > 0);
  /** Opened to find or stop a key: the panel begins with them. */
  readonly ofKeys = signal(false);

  private asks = new Subject<void>();
  /** Somebody wants the line, wherever the focus is. */
  readonly focus$ = this.asks.asObservable();

  constructor() {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => this.noteVisit(this.router.url));
  }

  /** `keys`: begins with the keys, each with Stop. */
  open(keys = false): void {
    this.ofKeys.set(keys);
    this.asks.next();
  }

  /** `text` as the line shows it: behind each bar is what it covered. */
  set(text: string): void {
    this.raw.set(uncover(text, this.raw()));
  }

  clear(): void {
    this.raw.set('');
    this.ofKeys.set(false);
  }

  /** Addresses, newest first. */
  recent(): string[] {
    try {
      const saved = JSON.parse(localStorage.getItem(this.recentKey) ?? '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  private get recentKey(): string {
    return `searchRecent.${this.user.userData?.id ?? 0}`;
  }

  private noteVisit(url: string): void {
    // The address of a link to a key is not to be kept.
    if (!this.user.userData || isKeyLink(url)) return;
    const address = visitAddress(url);
    try {
      localStorage.setItem(
        this.recentKey,
        JSON.stringify(
          [address, ...this.recent().filter(a => a !== address)].slice(
            0,
            RECENT_MAX
          )
        )
      );
    } catch {
      // Storage is full or blocked; the list is only a shortcut.
    }
  }
}
