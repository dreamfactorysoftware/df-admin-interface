import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Observable, map, of, tap } from 'rxjs';
import { URLS } from '../constants/urls';
import { DfSystemConfigDataService } from '../services/df-system-config-data.service';
import { Kept } from '../state/kept';
import { silent } from '../utilities/http-contexts';

/** Somebody who owns a key or decides about data, with or without an account
 *  here. */
export interface Contact {
  id: number;
  name: string;
  email: string | null;
  note: string | null;
  userId: number | null;
  deputy: { id: number; name: string } | null;
  /** Keys this person owns. */
  apps: number[];
}

export type ContactInput = Partial<
  Pick<Contact, 'name' | 'email' | 'note' | 'userId'> & {
    deputyId: number | null;
  }
>;

const CONTACT = `${URLS.SYSTEM}/contact`;
const KEEP_MS = 30_000;

/** Contacts and who owns which key, for every page that names a person. */
@Injectable({ providedIn: 'root' })
export class DfPeopleService {
  private http = inject(HttpClient);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$,
    { requireSync: true }
  );
  private kept = new Kept(() => this.read(), KEEP_MS, 'keys', 'people');

  /** False on a server that keeps no contacts: then no page asks for one. */
  readonly available = computed(
    () => !!this.environment().platform?.rules?.contacts
  );

  /** Now, and again after every change. Null: could not be read. */
  readonly live$: Observable<Contact[] | null> = this.kept.live$;

  all(fresh = false): Observable<Contact[]> {
    return this.kept.get(fresh);
  }

  add(contact: ContactInput & { name: string }): Observable<Contact> {
    return this.http.post<Contact>(CONTACT, contact).pipe(this.changed());
  }

  change(id: number, contact: ContactInput): Observable<Contact> {
    return this.http
      .patch<Contact>(`${CONTACT}/${id}`, contact)
      .pipe(this.changed());
  }

  /** Answers this person gave keep the name. */
  remove(id: number): Observable<unknown> {
    return this.http.delete(`${CONTACT}/${id}`).pipe(this.changed());
  }

  /** Null: nobody. */
  own(appId: number, contactId: number | null): Observable<unknown> {
    return this.http
      .put(`${CONTACT}/app/${appId}`, { contactId })
      .pipe(this.changed());
  }

  private changed<T>() {
    return tap<T>(() => this.kept.forget());
  }

  private read(): Observable<Contact[]> {
    if (!this.available()) return of([]);
    return this.http
      .get<{ resource?: Contact[] }>(CONTACT, { context: silent() })
      .pipe(map(answer => answer.resource ?? []));
  }
}
