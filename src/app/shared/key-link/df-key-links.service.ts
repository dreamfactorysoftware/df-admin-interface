import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable, Subject, map, tap } from 'rxjs';
import { DfServerAddressService } from '../access/df-server-address.service';
import { URLS } from '../constants/urls';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { ROUTES } from '../types/routes';
import { silent } from '../utilities/http-contexts';

export const LINK_TIMES = ['1h', '24h', '7d'] as const;
export type LinkTime = (typeof LINK_TIMES)[number];

/** A link that shows a key once, as the server lists it. */
export interface KeyLink {
  id: number;
  appId: number;
  state: 'open' | 'opened' | 'expired' | 'ended' | 'key_changed';
  /** What its maker wrote. Not there on servers that do not keep it. */
  forWhom?: string | null;
  /** Null when the account is gone. */
  madeBy: string | null;
  madeAt: string;
  expiresAt: string;
  openedAt: string | null;
  endedAt: string | null;
}

/** What only the answer to making one has. */
export interface NewKeyLink {
  id: number;
  token: string;
  expiresAt: string;
  /** Contacts it was sent to by mail, and those it could not be sent to. */
  mailed?: number[];
  notMailed?: number[];
}

/** What a link can have besides. */
export interface LinkAbout {
  /** `rows`: a few of them, as the key gets them, for whoever opens it. */
  rows?: boolean;
  /** To tell several links apart. */
  forWhom?: string;
  /** Contacts who get it by mail. */
  mailTo?: number[];
}

/** So many characters the server keeps. */
export const MOST_WHOM = 80;

/** Links that show a key once and are used up then. */
@Injectable({ providedIn: 'root' })
export class DfKeyLinksService {
  private http = inject(HttpClient);
  private server = inject(DfServerAddressService);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$
  );
  /** The server said that this person may not, or that it cannot. */
  private refused = signal(false);

  private readonly said = computed(
    () => this.environment()?.platform?.keyLinks
  );
  /** One was made or opened, so lists of them are out of date. */
  readonly changed$ = new Subject<number>();
  /** Links can be made here. */
  readonly on = computed(() => !!this.said() && !this.refused());
  /** Those that were made can be listed and ended, also while making them is
   *  switched off. */
  readonly known = computed(() => this.said() !== undefined);

  /** The page of a link can also show rows and give a file to call by. */
  readonly page = computed(
    () => !!this.environment()?.platform?.rules?.receiverPage
  );

  /** For whom a link is can be kept. */
  readonly names = computed(
    () => !!this.environment()?.platform?.rules?.linkNames
  );
  /** A link can be sent by mail. */
  readonly mails = computed(
    () => this.environment()?.platform?.rules?.mail === 'ready'
  );

  make(
    appId: number,
    validFor: LinkTime,
    { rows = false, forWhom = '', mailTo = [] }: LinkAbout = {}
  ): Observable<NewKeyLink> {
    return this.http
      .post<NewKeyLink>(
        URLS.KEY_LINK,
        {
          appId,
          validFor,
          ...(this.page() && { show: rows ? ['rows', 'file'] : ['file'] }),
          ...(this.names() && forWhom.trim() && { forWhom: forWhom.trim() }),
          ...(mailTo.length && { mailTo }),
        },
        { context: silent() }
      )
      .pipe(
        tap({
          next: () => this.changed$.next(appId),
          error: (err: HttpErrorResponse) =>
            this.refused.set([403, 404].includes(err.status)),
        })
      );
  }

  list(appId: number): Observable<KeyLink[]> {
    return this.http
      .get<{ resource?: KeyLink[] }>(URLS.KEY_LINK, {
        params: { app_id: appId },
        context: silent(),
      })
      .pipe(map(({ resource }) => resource ?? []));
  }

  /** As it is now: somebody can have opened it a moment before. */
  end(id: number): Observable<KeyLink> {
    return this.http.delete<KeyLink>(`${URLS.KEY_LINK}/${id}`, {
      context: silent(),
    });
  }

  /** Where the page is for whoever gets the link. Behind the "#", so no server
   *  sees the token in an address. */
  addressOf(token: string): string {
    return `${this.server.origin()}${window.location.pathname}#/${ROUTES.KEY_LINK}/${token}`;
  }
}
