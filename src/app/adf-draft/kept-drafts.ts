import { Injectable, inject } from '@angular/core';
import { DfUserDataService } from '../shared/services/df-user-data.service';
import type { ReadLine } from './line/read-text';
import type { DraftSaved } from './draft.store';

/** A draft as it was left. */
export interface KeptDraft {
  store: DraftSaved;
  view: 'lines' | 'draft';
  lines: readonly ReadLine[];
  unknown: readonly string[];
  naming: number | null;
}

/** What a draft began with, as its address says it. */
export const addressIn = (query: {
  keys: string[];
  get(name: string): string | null;
}): string =>
  new URLSearchParams(
    [...query.keys].sort().map(key => [key, query.get(key) ?? ''])
  ).toString();

/**
 * Drafts that somebody left without making them live. They wait in this tab
 * until it is loaded again: they name people and say why somebody gets real
 * values, so nothing of them is written down.
 */
@Injectable({ providedIn: 'root' })
export class KeptDrafts {
  private kept = new Map<string, KeptDraft>();
  /** What a pasted text was, in this tab. */
  private pasted: 'rule' | 'connection' | null = null;
  private person: unknown;

  constructor() {
    inject(DfUserDataService).userData$.subscribe(user => {
      // Whoever signs in again after a pause finds them.
      if (!user || user.id === this.person) return;
      this.person = user.id;
      this.kept.clear();
      this.pasted = null;
    });
  }

  keep(address: string, draft: KeptDraft): void {
    // The last one left is the last in the list.
    this.kept.delete(address);
    this.kept.set(address, draft);
  }

  of(address: string): KeptDraft | null {
    return this.kept.get(address) ?? null;
  }

  drop(address: string): void {
    this.kept.delete(address);
  }

  /** The one that was left last, but for this address. */
  other(address: string): { address: string; draft: KeptDraft } | null {
    const [last] = [...this.kept].filter(([at]) => at !== address).slice(-1);
    return last ? { address: last[0], draft: last[1] } : null;
  }

  notePasted(what: 'rule' | 'connection'): void {
    this.pasted = what;
  }

  /** Null: nothing was pasted since the page was loaded. */
  get lastPasted(): 'rule' | 'connection' | null {
    return this.pasted;
  }
}
