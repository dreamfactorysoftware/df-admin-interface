import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { URLS } from '../shared/constants/urls';
import { toastOff } from '../shared/utilities/http-contexts';

export const HOWS = ['phone', 'mail', 'in_person'] as const;
export type How = (typeof HOWS)[number];

export interface Said {
  answers: Array<{ item: number; answer: string; why?: string }>;
  /** Number of the person. */
  saidBy: number;
  /** A day. */
  saidOn: string;
  how: How;
}

const URL = `${URLS.SYSTEM}/data_decision`;

/** What only the page of deciders does. The lists are in `DfQuestionsService`,
 *  which reads them again after each of these. */
@Injectable({ providedIn: 'root' })
export class DfDecidersService {
  private http = inject(HttpClient);

  /** Each of them alone may answer; nobody: an administrator decides. */
  name(service: string, contactIds: number[]): Observable<unknown> {
    return this.http.put(
      `${URL}/decider`,
      { service, contactIds },
      { context: toastOff() }
    );
  }

  /** Also an answer that waits for an administrator. */
  withdraw(question: number): Observable<unknown> {
    return this.http.delete(`${URL}/question/${question}`, {
      context: toastOff(),
    });
  }

  /** An answer that came another way than by the link. */
  record(question: number, said: Said): Observable<unknown> {
    return this.http.post(`${URL}/question/${question}/record`, said, {
      context: toastOff(),
    });
  }

  /** The reason ends; what somebody gets stays as it is. */
  endReason(id: number): Observable<unknown> {
    return this.http.delete(`${URL}/yes/${id}`, { context: toastOff() });
  }
}
