import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  Observable,
  ReplaySubject,
  catchError,
  concatMap,
  defer,
  finalize,
  map,
  of,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { BASE_URL } from '../constants/urls';
import { silent, toastOff } from '../utilities/http-contexts';
import {
  SAMPLE_CLAIMS,
  SAMPLE_LABEL,
  SAMPLE_MEMBERS,
  SAMPLE_NAME,
  SAMPLE_TABLES,
} from './sample-data';

type Created = { id: number; name: string };
type List<T> = { resource?: T[] };

/** What is being made right now, in order. */
export type SampleStep = 'api' | 'tables' | 'members' | 'claims';
export const SAMPLE_STEPS: SampleStep[] = [
  'api',
  'tables',
  'members',
  'claims',
];

/** A small made-up database, for people without one at hand. */
@Injectable({ providedIn: 'root' })
export class DfSampleDataService {
  private http = inject(HttpClient);
  private running?: ReplaySubject<Created>;

  /** The step in progress, or null when nothing is being made. */
  readonly step = signal<SampleStep | null>(null);

  /**
   * Creates the service with two filled tables and emits it once. Goes on to
   * the end when the page is left, so no half-made API stays behind; a second
   * call meanwhile joins the first.
   */
  create(): Observable<Created> {
    if (this.running) return this.running.asObservable();
    const run = (this.running = new ReplaySubject<Created>(1));
    this.build()
      .pipe(
        finalize(() => {
          this.step.set(null);
          this.running = undefined;
        })
      )
      .subscribe(run);
    return run.asObservable();
  }

  private build(): Observable<Created> {
    return this.at('api', () => this.freeName()).pipe(
      concatMap(name => this.createService(name)),
      concatMap(service =>
        this.fill(service.name).pipe(
          map(() => service),
          catchError(error =>
            this.remove(service).pipe(switchMap(() => throwError(() => error)))
          )
        )
      )
    );
  }

  private fill(name: string): Observable<unknown> {
    const url = `${BASE_URL}/${name}`;
    return this.at('tables', () =>
      this.post<List<{ name: string }>>(`${url}/_schema`, SAMPLE_TABLES)
    ).pipe(
      tap(res => {
        // Check that both tables are there.
        const made = new Set(res.resource?.map(table => table.name));
        const missing = SAMPLE_TABLES.find(table => !made.has(table.name));
        if (missing) throw new Error(`No table "${missing.name}" was created.`);
      }),
      concatMap(() =>
        this.at('members', () =>
          this.post(`${url}/_table/members`, SAMPLE_MEMBERS)
        )
      ),
      concatMap(() =>
        this.at('claims', () =>
          this.post(`${url}/_table/claims`, SAMPLE_CLAIMS)
        )
      )
    );
  }

  private createService(name: string): Observable<Created> {
    return this.post<List<{ id: number }>>(
      `${BASE_URL}/system/service?fields=id,name`,
      [
        {
          name,
          label: name === SAMPLE_NAME ? SAMPLE_LABEL : labelOf(name),
          description: 'Made-up members and claims',
          type: 'sqlite',
          is_active: true,
          // A file of its own for each sample.
          config: { database: `${name}_${Date.now().toString(36)}.sqlite` },
        },
      ]
    ).pipe(
      map(res => {
        const id = res.resource?.[0]?.id;
        if (!id) throw new Error('The API was not created.');
        return { id, name };
      })
    );
  }

  /** sample_claims, or sample_claims_2 when that one exists. */
  private freeName(): Observable<string> {
    return this.http
      .get<List<{ name: string }>>(`${BASE_URL}/system/service?fields=name`, {
        context: toastOff(),
      })
      .pipe(
        map(res => {
          const taken = new Set(res.resource?.map(s => s.name.toLowerCase()));
          let name = SAMPLE_NAME;
          for (let n = 2; taken.has(name); n++) name = `${SAMPLE_NAME}_${n}`;
          return name;
        })
      );
  }

  /** Never fails: the reason to clean up is what people need to read. */
  private remove({ id, name }: Created): Observable<unknown> {
    const drop = (url: string) =>
      this.http
        .delete(`${BASE_URL}/${url}`, { context: silent() })
        .pipe(catchError(() => of(null)));
    return drop(`${name}/_schema/claims`).pipe(
      concatMap(() => drop(`${name}/_schema/members`)),
      concatMap(() => drop(`system/service/${id}`))
    );
  }

  private at<T>(step: SampleStep, run: () => Observable<T>): Observable<T> {
    return defer(() => {
      this.step.set(step);
      return run();
    });
  }

  /** The caller shows a failure at its own button. */
  private post<T>(url: string, resource: unknown[]): Observable<T> {
    return this.http.post<T>(url, { resource }, { context: toastOff() });
  }
}

function labelOf(name: string): string {
  return `${SAMPLE_LABEL} ${name.slice(SAMPLE_NAME.length + 1)}`;
}
