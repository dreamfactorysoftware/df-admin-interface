import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  concatMap,
  map,
  of,
  switchMap,
} from 'rxjs';
import type {
  RealValues,
  ValuesCaller,
  ValuesRequest,
} from '../access/real-values';
import { BASE_URL } from '../constants/urls';
import { DfUserDataService } from '../services/df-user-data.service';
import { silent } from '../utilities/http-contexts';
import {
  Decided,
  NOTHING_DECIDED,
  openedBy,
  stillOpened,
  withOpened,
  withUnlimited,
} from './decisions.logic';

const URL = `${BASE_URL}/system/custom`;
/** "Not needed", for an item or for one API, as earlier versions saved it. */
const MARKS_NAME = 'ui_setup';
const DECIDED_NAME = 'ui_decisions';
const DECIDED_KEY = 'uiDecisions';

type Change = (decided: Decided) => Decided;
interface Saved {
  resource?: Array<{ name: string; value?: Record<string, unknown> }>;
}

/**
 * What somebody on this instance decided on purpose: a step that is not
 * needed, a column opened for a key, a key without a limit. Whoever would ask
 * for something looks here first. Shared by all administrators.
 */
@Injectable({ providedIn: 'root' })
export class DfDecisionsService {
  private http = inject(HttpClient);
  private user = inject(DfUserDataService);

  readonly marks = signal<ReadonlySet<string>>(new Set());
  readonly decided = signal<Decided>(NOTHING_DECIDED);
  readonly me = computed(() => {
    this.decided();
    return this.user.userData?.id;
  });

  private change$ = new Subject<Change>();

  constructor() {
    // Others decide too, so each change goes on top of what is there now.
    this.change$
      .pipe(
        concatMap(change =>
          this.readAll().pipe(
            switchMap(res => {
              if (!res) return EMPTY;
              const there = res.resource?.find(r => r.name === DECIDED_NAME);
              const next = change(decidedIn(there?.value));
              this.keep(next);
              return this.write(DECIDED_NAME, { version: 1, ...next }, !!there);
            })
          )
        )
      )
      .subscribe();
  }

  load(): void {
    this.decided.set(decidedIn(stored(DECIDED_KEY, {})));
    const known = this.decided();
    // The list, not the record: a missing record is a 404.
    this.readAll().subscribe(res => {
      const find = (name: string) => res?.resource?.find(r => r.name === name);
      const dismissed = find(MARKS_NAME)?.value?.['dismissed'];
      if (Array.isArray(dismissed)) this.marks.set(new Set(dismissed));
      // Something decided while this was read is newer than the answer.
      if (res && known === this.decided()) {
        this.keep(decidedIn(find(DECIDED_NAME)?.value));
      }
    });
  }

  /** A change of who gets real values was saved. */
  noteValues(
    request: ValuesRequest,
    before: RealValues | null,
    now: RealValues
  ): void {
    const changed = openedBy(request, before, now);
    const by = this.decider();
    const keepsReal =
      now.newKeys === 'real' &&
      (request.newKeys === 'real' || request.defaultsAnswered);
    this.change(decided =>
      changed.reduce(
        (all, { caller, columns }) => withOpened(all, caller, columns, by),
        {
          ...stillOpened(decided, now),
          ...(keepsReal && { newKeys: by }),
        }
      )
    );
  }

  /** A change was taken back, and with it what it decided. */
  noteTakenBack(before: Decided | undefined, now: RealValues): void {
    this.change(decided =>
      stillOpened(
        before
          ? { ...decided, opened: before.opened, newKeys: before.newKeys }
          : decided,
        now
      )
    );
  }

  /** Somebody saw what this caller gets and wanted it so. */
  noteOpened(caller: ValuesCaller, columns: string[]): void {
    this.change(all => withOpened(all, caller, columns, this.decider()));
  }

  /** "No limit" was chosen for a key, or no longer is. */
  noteUnlimited(key: { id: number; name: string }, on: boolean): void {
    this.change(all =>
      withUnlimited(
        all,
        { who: `key:${key.id}`, name: key.name },
        on ? this.decider() : null
      )
    );
  }

  private change(change: Change): void {
    const before = this.decided();
    const next = change(before);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    this.keep(next);
    this.change$.next(change);
  }

  private keep(decided: Decided): void {
    this.decided.set(decided);
    try {
      localStorage.setItem(DECIDED_KEY, JSON.stringify(decided));
    } catch {
      // Full or blocked storage only costs the head start.
    }
  }

  private decider() {
    const user = this.user.userData;
    return {
      by: user?.id ?? null,
      byName: user?.name || user?.email || '',
    };
  }

  private readAll(): Observable<Saved | null> {
    return this.http
      .get<Saved>(URL, { context: silent() })
      .pipe(catchError(() => of(null)));
  }

  private write(
    name: string,
    value: unknown,
    there: boolean
  ): Observable<boolean> {
    return this.http
      .request(there ? 'PUT' : 'POST', URL, {
        body: { resource: [{ name, value }] },
        context: silent(),
      })
      .pipe(
        map(() => true),
        catchError(() => of(false))
      );
  }
}

/** An empty list can come back as text. */
function decidedIn(value?: Record<string, unknown>): Decided {
  const list = <T>(name: string): T[] => {
    const entries = value?.[name];
    return Array.isArray(entries) ? entries : [];
  };
  return {
    opened: list<Decided['opened'][number]>('opened').filter(e =>
      Array.isArray(e?.columns)
    ),
    unlimited: list('unlimited'),
    ...(isDecider(value?.['newKeys']) && { newKeys: value?.['newKeys'] }),
  };
}

const isDecider = (value: unknown): value is NonNullable<Decided['newKeys']> =>
  !!value && typeof value === 'object' && 'byName' in value;

function stored<T>(key: string, none: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? none;
  } catch {
    localStorage.removeItem(key);
    return none;
  }
}
