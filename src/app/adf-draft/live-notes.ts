import { Injectable } from '@angular/core';
import type { Person } from './draft.store';
import type { Saved } from './save-draft';

export interface Notes {
  saved: Saved;
  /** The keys it is about, also those that were there before. */
  keys: number[];
  /** Who was asked about the undecided columns. */
  asked: string;
  receiver: Person;
}

/** What only the page that made something live knows, for the page after it.
 *  Gone after a reload; that page says what it can find out again. */
@Injectable({ providedIn: 'root' })
export class LiveNotes {
  private notes: Notes | null = null;
  private seen = new Set<number>();

  keep(notes: Notes): void {
    this.notes = notes;
  }

  /** Something was made live by a press. */
  begin(notes: Notes): void {
    this.seen.clear();
    this.keep(notes);
  }

  /** Made live a moment ago. True once for each. */
  isNew(keyId: number): boolean {
    const is = !!this.notes?.keys.includes(keyId) && !this.seen.has(keyId);
    this.seen.add(keyId);
    return is;
  }

  of(keyId: number): Notes | null {
    return this.notes?.keys.includes(keyId) ? this.notes : null;
  }
}
