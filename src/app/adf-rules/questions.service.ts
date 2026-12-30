import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { URLS } from '../shared/constants/urls';
import { Kept } from '../shared/state/kept';
import { silent, toastOff } from '../shared/utilities/http-contexts';

/** One thing somebody is asked: a kind for a role, or what columns are. */
export interface QuestionItem {
  item: number;
  who: string | null;
  role: string | null;
  kind: string | null;
  columns: Array<{ table: string; column: string }>;
  ask: string | null;
  answer: string | null;
  why: string | null;
  until: string | null;
  applied: boolean | null;
  lapsed: boolean;
}

export interface Question {
  id: number;
  service: string;
  contact: { contactId: number; name: string | null; deputy: string | null };
  state: 'open' | 'answered' | 'no_answer' | 'withdrawn';
  whatFor: string | null;
  askedBy: string | null;
  askedAt: string;
  answerBy: string;
  remindedAt: string | null;
  openedAt: string | null;
  answeredBy: string | null;
  waitsFor: 'administrator' | null;
  items: QuestionItem[];
}

/** Somebody said that real values are wanted, and when to ask again. */
export interface SaidYes {
  id: number;
  who: string;
  service: string;
  kind: string;
  by: string;
  until: string | null;
  due: boolean;
  stillSo: boolean;
  /** `real`, `covered` or a format. */
  answer?: string;
}

export interface Decisions {
  deciders: Array<{
    service: string;
    deciders: Array<{ contactId: number; name: string; deputy: string | null }>;
  }>;
  questions: Question[];
  yes: SaidYes[];
  meta: { mail: 'ready' | 'not_set_up' | 'no_address' };
}

export interface Asked {
  id: number;
  mailed: boolean;
  /** Told once: where the question is answered. */
  link: { token: string; expiresAt: string };
}

export interface AskedItem {
  who: string | null;
  kind: string | null;
  columns: string[];
  ask?: 'real';
}

const URL = `${URLS.SYSTEM}/data_decision`;
const KEEP_MS = 30_000;

/** The address of a question for the person who answers it. */
export const askAddress = (token: string): string =>
  `${location.href.split('#')[0]}#/ask/${token}`;

/** Who decides about data, what they were asked and what they said. */
@Injectable({ providedIn: 'root' })
export class DfQuestionsService {
  private http = inject(HttpClient);
  private kept = new Kept(() => this.ask$(), KEEP_MS, 'people', 'values');

  /** Null where the server keeps none, or not for this person. */
  readonly live$: Observable<Decisions | null> = this.kept.live$;

  private ask$(): Observable<Decisions | null> {
    return this.http
      .get<Decisions>(URL, { context: silent() })
      .pipe(catchError(() => of(null)));
  }

  private changed<T>() {
    return tap<T>(() => this.kept.forget());
  }

  ask(question: {
    service: string;
    contactId: number;
    whatFor?: string;
    answerBy?: string;
    send: boolean;
    items: AskedItem[];
  }): Observable<Asked> {
    return this.http
      .post<Asked>(`${URL}/question`, question, { context: toastOff() })
      .pipe(this.changed());
  }

  remind(id: number): Observable<unknown> {
    return this.http
      .post(`${URL}/question/${id}/remind`, {}, { context: toastOff() })
      .pipe(this.changed());
  }

  /** A new link, where no mail goes out; the one before ends. */
  link(id: number): Observable<string> {
    return this.http
      .post<{
        link?: { token: string };
        token?: string;
      }>(`${URL}/question/${id}/link`, {}, { context: toastOff() })
      .pipe(
        this.changed(),
        map(answer => askAddress(answer.link?.token ?? answer.token ?? ''))
      );
  }

  /** What somebody allowed takes effect. */
  apply(id: number): Observable<unknown> {
    return this.http
      .post(`${URL}/question/${id}/apply`, {}, { context: toastOff() })
      .pipe(this.changed());
  }

  /** Writes down why something is as it is. It changes nothing else. */
  yes(record: {
    who: string;
    service: string;
    kind: string;
    why: string;
    until: string | null;
  }): Observable<unknown> {
    return this.http
      .post(
        `${URL}/yes`,
        { ...record, answer: 'real', apply: false },
        { context: toastOff() }
      )
      .pipe(this.changed());
  }
}
