import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import {
  EMPTY,
  Observable,
  catchError,
  defer,
  map,
  of,
  shareReplay,
  finalize,
  switchMap,
  tap,
} from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';
import {
  isLocalAddress,
  saveShareOrigin,
  shareOrigin,
} from '../utilities/local-address';

const URL_CUSTOM = `${BASE_URL}/system/custom`;
const NAME = 'ui_server_address';

/** Where the address of the server belongs, while nobody knows it. */
export const ADDRESS_PLACE = 'https://YOUR_SERVER';

/** Where it is kept, and can be changed. */
export const ADDRESS_SETTING = `/${ROUTES.SYSTEM_SETTINGS}/${ROUTES.CONFIG}/${ROUTES.SERVER_SETTINGS}`;

interface Stored {
  resource?: Array<{
    name: string;
    value?: Record<string, unknown> & { origin?: string };
  }>;
}

/** "https://api.example.com" out of what was typed. Null when it is no address
 *  that another computer could open. */
export function originIn(text: string): string | null {
  const typed = text.trim();
  try {
    const { origin, hostname, protocol } = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`
    );
    return /^https?:$/.test(protocol) && !isLocalAddress(hostname)
      ? origin
      : null;
  } catch {
    return null;
  }
}

/**
 * The address other computers use for this server. One admin enters it, and
 * every text that is copied from these pages has it.
 */
@Injectable({ providedIn: 'root' })
export class DfServerAddressService {
  private http = inject(HttpClient);

  /** Null while nobody has said it. */
  readonly address = signal(
    shareOrigin() === window.location.origin ? null : shareOrigin()
  );
  readonly localPage = isLocalAddress();
  /** The server had its say, so nobody is asked too early. */
  readonly loaded = signal(false);
  /** Texts have an address that only works on this computer. */
  readonly onlyHere = computed(
    () => this.loaded() && this.localPage && !this.address()
  );
  /** This page is open at an address that others can reach, and nobody has
   *  said yet that it is the one. */
  readonly proposal = computed(() =>
    this.loaded() && !this.localPage && !this.address()
      ? window.location.origin
      : null
  );
  /** Somebody goes on without the address: nobody is asked again before the
   *  page is loaded anew, whatever they copy. */
  readonly left = signal(false);
  /** The record exists, so it is changed, not created. */
  private exists = false;
  /** What else is kept there, such as the name of the server. */
  private rest: Record<string, unknown> = {};
  private read$?: Observable<string | null>;
  /** Keys whose hand-over waits until somebody has said the address. */
  readonly waiting = signal<number[]>([]);

  /** Asks the server once. */
  load(): Observable<string | null> {
    return (this.read$ ??= this.http
      .get<Stored>(URL_CUSTOM, { context: silent() })
      .pipe(
        map(res => {
          const record = res?.resource?.find(({ name }) => name === NAME);
          this.exists = !!record;
          this.rest = record?.value ?? {};
          this.waiting.set((this.rest['waiting'] as number[]) ?? []);
          this.keep(record?.value?.origin || null);
          return this.address();
        }),
        catchError(() => {
          // Asked again next time; until then the last known one stands.
          this.read$ = undefined;
          return of(this.address());
        }),
        finalize(() => this.loaded.set(true)),
        shareReplay(1)
      ));
  }

  /** Keeps it for all admins; null forgets it. Fails when it was not saved. */
  save(origin: string | null): Observable<unknown> {
    return defer(() => this.load()).pipe(
      switchMap(() => this.write({ ...this.rest, origin: origin ?? '' })),
      tap(() => this.keep(origin))
    );
  }

  /** Notes that this key still has to be handed over, or that it was. */
  wait(keyId: number, waits = true): void {
    this.load()
      .pipe(
        switchMap(() => {
          const others = this.waiting().filter(id => id !== keyId);
          const waiting = waits ? [...others, keyId] : others;
          if (waits === this.waiting().includes(keyId)) return EMPTY;
          this.waiting.set(waiting);
          return this.write({ ...this.rest, waiting });
        }),
        // It is a reminder; without it the key can be handed over as well.
        catchError(() => EMPTY)
      )
      .subscribe();
  }

  private write(value: Record<string, unknown>): Observable<unknown> {
    const kept = { origin: '', ...value, version: 1 };
    return this.http
      .request(this.exists ? 'PUT' : 'POST', URL_CUSTOM, {
        body: { resource: [{ name: NAME, value: kept }] },
        context: silent(),
      })
      .pipe(
        tap(() => {
          this.exists = true;
          this.rest = kept;
        })
      );
  }

  /** What to put into a text for others. */
  origin(): string {
    return this.address() ?? window.location.origin;
  }

  /** The same for a text that somebody else reads: a gap where only this
   *  computer could open it. */
  forOthers(): string {
    return this.localPage && !this.address() ? ADDRESS_PLACE : this.origin();
  }

  /** The same text with the address others use. `written` are the ones it may
   *  have been made with. */
  apply(text: string, written: string[] = []): string {
    const to = this.address();
    if (!to) return text;
    return [window.location.origin, ...written]
      .filter(from => from !== to)
      .reduce((out, from) => replaceOrigin(out, from, to), text);
  }

  private keep(origin: string | null): void {
    // Pages that write a text ask for it there.
    saveShareOrigin(origin ?? '');
    this.address.set(origin);
    if (origin) this.left.set(false);
  }
}

/** Not http://10.0.0.1:8080 for http://10.0.0.1:80. */
function replaceOrigin(text: string, from: string, to: string): string {
  const literal = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`${literal}(?![\\w.:-])`, 'g'), () => to);
}
