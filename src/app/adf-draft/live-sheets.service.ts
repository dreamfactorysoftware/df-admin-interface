import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { DRAFT_URL } from './save-draft';
import { ABOUT, About, SheetNote } from './sheet-notes';

/** What stands in an address where the server keeps no changes. */
export const NOT_KEPT = 'now';

/** What was said of a draft at the moment it was made live. */
export interface LiveSheet {
  /** The change; null on a server that keeps none. */
  change: string | null;
  name: string;
  at: Date | null;
  by: string;
  notes: readonly SheetNote[];
  prepared: { name: string; client: string; ai: boolean } | null;
  undone: { at: Date | null; by: string } | null;
  /** False: only this window has it, until it is loaded again. */
  kept: boolean;
}

/** `system/rule_draft/live` */
export interface LiveAnswer {
  changeId: string;
  name: string | null;
  at: string;
  by: string | null;
  notes: Array<{ about: string | null; text: string }>;
  madeBy: { name: string | null; client: string | null; ai: boolean } | null;
  undone: { at: string; actor: string | null } | null;
}

const PREFIX = /^Prepared by [^:]{1,80}: /;
const aboutIn = (about: string | null): About | null =>
  ABOUT.find(one => one === about) ?? null;

export const sheetIn = ({
  changeId,
  name,
  at,
  by,
  notes,
  madeBy,
  undone,
}: LiveAnswer): LiveSheet => ({
  change: changeId,
  name: (name ?? '').replace(PREFIX, ''),
  at: parseDfDate(at),
  by: by ?? '',
  notes: notes.map(({ about, text }) => ({ about: aboutIn(about), text })),
  prepared: madeBy && {
    name: madeBy.name ?? '',
    client: madeBy.client ?? '',
    ai: madeBy.ai,
  },
  undone: undone && { at: parseDfDate(undone.at), by: undone.actor ?? '' },
  kept: true,
});

/** The sheets of drafts that are live, from the server; from this window where
 *  the server keeps none. */
@Injectable({ providedIn: 'root' })
export class LiveSheetsService {
  private http = inject(HttpClient);
  private config = inject(DfSystemConfigDataService);
  private here: LiveSheet | null = null;

  /** The server keeps them. */
  keeps(): boolean {
    return this.config.environment.platform?.rules?.draftNotes === true;
  }

  /** What was just made live, for the pages after it. */
  hold(sheet: LiveSheet): void {
    this.here = sheet;
  }

  held(change: string | null): LiveSheet | null {
    return this.here && this.here.change === change ? this.here : null;
  }

  /** The newest of a change or of a key. Null: there is none, or it is not for
   *  this person. An error: nobody knows. */
  of(at: { change: string } | { key: number }): Observable<LiveSheet | null> {
    if ('change' in at) {
      const held = this.held(at.change);
      if (held && !held.kept) return of(held);
    }
    if (!this.keeps()) return of(null);
    const params: Record<string, string> =
      'change' in at ? { change_id: at.change } : { app_id: `${at.key}` };
    return this.http
      .get<{
        resource?: LiveAnswer[];
      }>(`${DRAFT_URL}/live`, { params, context: silent() })
      .pipe(
        map(({ resource: [first] = [] }) => (first ? sheetIn(first) : null))
      );
  }

  /** The same for a page that can do without. */
  ifAny(
    at: { change: string } | { key: number }
  ): Observable<LiveSheet | null> {
    return this.of(at).pipe(catchError(() => of(null)));
  }
}
