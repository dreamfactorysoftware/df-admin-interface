import {
  Observable,
  catchError,
  debounceTime,
  defer,
  of,
  shareReplay,
  startWith,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { StateKind, changesOf } from './changes';

/** One action often writes several records. */
const PAUSE_MS = 150;

/**
 * One answer of the server, shared by every page that asks, until something it
 * depends on is changed or it gets too old. A read that was on its way when
 * something changed is not trusted: it is made again.
 */
export class Kept<T> {
  private known?: { at: number; value$: Observable<T> };
  private moved = 0;

  constructor(
    private readonly read: () => Observable<T>,
    private readonly keepMs: number,
    ...kinds: StateKind[]
  ) {
    this.changes$ = changesOf(...kinds);
    this.changes$.subscribe(() => this.forget());
    this.live$ = this.changes$.pipe(
      debounceTime(PAUSE_MS),
      startWith(null),
      switchMap(() => this.get().pipe(catchError(() => of(null)))),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  readonly changes$: Observable<unknown>;
  /** Now, and again after every change. Null when it could not be read; the
   *  next change asks again. */
  readonly live$: Observable<T | null>;

  /** `fresh` asks the server whatever is known. */
  get(fresh = false): Observable<T> {
    return defer(() => {
      const { known } = this;
      if (!fresh && known && Date.now() - known.at < this.keepMs) {
        return known.value$;
      }
      const { moved } = this;
      const value$: Observable<T> = this.read().pipe(
        switchMap(value => (moved === this.moved ? of(value) : this.get())),
        // Null stands for "could not be read".
        tap(value => value === null && this.drop(value$)),
        catchError(error => {
          this.drop(value$);
          return throwError(() => error);
        }),
        shareReplay(1)
      );
      this.known = { at: Date.now(), value$ };
      return value$;
    });
  }

  /** What a change answered, so that nobody has to ask for it. */
  put(value: T): void {
    this.known = { at: Date.now(), value$: of(value) };
  }

  forget(): void {
    this.moved++;
    this.known = undefined;
  }

  private drop(value$: Observable<T>): void {
    if (this.known?.value$ === value$) this.known = undefined;
  }
}
