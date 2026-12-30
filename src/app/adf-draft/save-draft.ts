import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  concatMap,
  defer,
  forkJoin,
  from,
  last,
  map,
  of,
  reduce,
  switchMap,
  throwError,
} from 'rxjs';
import type { SheetNote } from './sheet-notes';
import { serverGrantRows } from 'src/app/adf-mcp/mcp-access';
import { FOR_AGENT } from 'src/app/shared/access/agent-mark';
import {
  ColumnValues,
  DfRealValuesService,
  callerOf,
} from 'src/app/shared/access/df-real-values.service';
import {
  DfScanFirstService,
  needsScan,
} from 'src/app/shared/access/df-scan-first.service';
import { URLS } from 'src/app/shared/constants/urls';
import type { Kind } from 'src/app/shared/rules/rules.types';
import {
  Other,
  SaidColumn,
  SaidLater,
  saidOf,
} from 'src/app/shared/access/caller-columns';
import { wayOf } from 'src/app/shared/access/what-arrives';
import { silent } from 'src/app/shared/utilities/http-contexts';
import {
  BodyLine,
  DraftBody,
  DraftCaller,
  callsAny,
  keyRef,
  roleRef,
} from './draft-model';

export const DRAFT_URL = `${URLS.SYSTEM}/rule_draft`;
const DECISION_URL = `${URLS.SYSTEM}/data_decision`;

/** What the server says about a draft before it is saved. */
export interface DraftCheck {
  ok: boolean;
  seen: string;
  changes: Array<{ role: string; service: string; table: string }>;
  hit: Array<{
    caller: string;
    service: string;
    table: string | null;
    /** What it is where it is no table: `_proc/close_month`. */
    component?: string;
    loses: string;
    /** Where only the rows change: some of them go, or others come. */
    rows?: 'fewer' | 'other';
  }>;
  /** Everybody else who gets something different; null or missing: the server
   *  does not know. */
  others?: Other[] | null;
  data: {
    /** The columns of the tables that are new, and of those that were asked
     *  about. */
    columns?: SaidColumn[];
    moreColumns?: number;
    /** Of personal columns that are added later. */
    later?: SaidLater[];
    newRoles?: Array<{
      role: string;
      columns: Array<{
        service: string;
        table: string;
        column: string;
        class: Kind | null;
        gets: string;
        format: string | null;
        example: string | null;
      }>;
    }>;
    blocks?: Array<{
      role: string;
      service: string;
      table: string;
      code: string;
      columns: number;
    }>;
  } | null;
  missing: string[];
  needs: string[];
}

/** What a draft leaves to do once the access is there. None of it can take
 *  the access back: each says by itself that it did not work. */
export type After = 'question' | 'agent' | 'limits';

export interface Made {
  ref: number;
  role: number;
  key: number | null;
}

export interface Question {
  id: number;
  token: string;
  mailed: boolean;
  answerBy: string;
}

export interface Saved {
  changeId: string | null;
  /** The server has what was said of it. */
  notesKept: boolean;
  made: Made[];
  question: Question | null;
  /** The MCP server of an agent, by the ref of its caller. */
  servers: Record<number, number>;
  failed: After[];
  /** Names of those that were not made, after others were. */
  notMade: string[];
  /** What it was made from, to do a step of `failed` again. */
  draft: ToSave;
}

export interface AskSomebody {
  contactId: number;
  service: string;
  /** table.column */
  columns: string[];
  whatFor: string;
  /** This person is not named yet for the API. */
  name: boolean;
  send: boolean;
}

export interface ToSave {
  body: DraftBody;
  callers: readonly DraftCaller[];
  /** What was on the page; null on a server without drafts. */
  checked: DraftCheck | null;
  ask: AskSomebody | null;
  /** The kept draft it comes from, which is used up then. */
  kept?: string;
  /** What stays with the change, to be read later. Missing: the server keeps
   *  none, or takes those of the kept draft. */
  notes?: readonly SheetNote[];
  /** The name an agent's server gets: free, and good in an address. */
  serverNames: Record<number, string>;
}

/** A scan that was made meanwhile gives them something else than was shown. */
export const SCAN_CHANGED = 'draft.scanChanged';

/** The same with the columns, `table.column`, that come otherwise. */
export class ScanChanged extends Error {
  constructor(readonly columns: string[]) {
    super(SCAN_CHANGED);
  }
}

/** How the columns of its tables arrive for whom the draft is made. */
function arriving({ data }: DraftCheck): Map<string, string> {
  const ways = [
    ...(data?.newRoles ?? []).flatMap(({ role, columns }) =>
      columns.map(one => ({ ...one, role, way: wayOf(one) }))
    ),
    ...(data?.columns ?? []).map(one => ({ ...one, way: wayOf(saidOf(one)) })),
  ];
  return new Map(
    ways.map(({ role, service, table, column, way }) => [
      [role, service, table, column].join('\n'),
      way,
    ])
  );
}

/** What the draft would do otherwise than it was shown: the columns that came
 *  with the scan, or none where something else has changed. Null: the same.
 *  What a scan says about other tables is no part of it. */
function otherIn(was: DraftCheck, now: DraftCheck): string[] | null {
  const before = arriving(was);
  // One that nobody has decided about is new, also where it comes as stored.
  const open = new Set(
    (now.data?.columns ?? [])
      .filter(({ undecided, decided }) => undecided && !decided)
      .map(({ role, service, table, column }) =>
        [role, service, table, column].join('\n')
      )
  );
  const columns = [...arriving(now)]
    .filter(([place, way]) =>
      before.has(place)
        ? before.get(place) !== way
        : way !== 'stored' || open.has(place)
    )
    .map(([place]) => place.split('\n').slice(2).join('.'));
  const rest = ({ changes, hit, others, missing, needs, data }: DraftCheck) =>
    JSON.stringify([
      changes,
      hit,
      others?.map(({ caller, tables, columns: all }) => [caller, tables, all]),
      missing,
      needs,
      data?.blocks?.map(({ role, service, table }) => [role, service, table]),
    ]);
  return columns.length || rest(was) !== rest(now)
    ? [...new Set(columns)]
    : null;
}

const VERB_BITS: Record<string, number> = { r: 1, c: 2, u: 12, d: 16 };
const maskOf = (can: string): number =>
  [...can].reduce((mask, letter) => mask | (VERB_BITS[letter] ?? 0), 0);

type Created = { resource?: Array<{ id: number }> };

/** Makes a draft live: all of it at once where the server can, else step by
 *  step, with the key working last. */
@Injectable({ providedIn: 'root' })
export class SaveDraftService {
  private http = inject(HttpClient);
  private values = inject(DfRealValuesService);
  private scanFirst = inject(DfScanFirstService);

  check(body: DraftBody): Observable<DraftCheck> {
    return this.http.post<DraftCheck>(`${DRAFT_URL}/check`, body, {
      context: silent(),
    });
  }

  save(draft: ToSave): Observable<Saved> {
    const { checked } = draft;
    return (checked ? this.atOnce(draft, checked) : this.byHand(draft)).pipe(
      switchMap(saved => this.after(draft, saved))
    );
  }

  /** Where nothing was scanned yet, that is offered; it goes on only with
   *  what was on the page. */
  private atOnce(draft: ToSave, checked: DraftCheck): Observable<Saved> {
    const { body } = draft;
    return this.apply(draft, checked.seen).pipe(
      catchError(error => {
        if (!needsScan(error)) return throwError(() => error);
        return this.scanFirst
          .ask([
            ...new Set(
              (body.data.length
                ? body.data
                : body.roles.flatMap(({ access }) => access)
              ).map(({ service }) => service)
            ),
          ])
          .pipe(
            switchMap(done =>
              done ? this.check(body) : throwError(() => error)
            ),
            switchMap(now => {
              const other = otherIn(checked, now);
              return other
                ? throwError(() => new ScanChanged(other))
                : this.apply(draft, now.seen);
            })
          );
      })
    );
  }

  private apply(draft: ToSave, seen: string): Observable<Saved> {
    const { body, callers, kept, notes } = draft;
    return this.http
      .post<{
        changeId: string;
        // The refs are keys, and the interface leaves short ones alone.
        made: Record<string, { roleId?: number; appId?: number }>;
        notesKept?: boolean;
      }>(
        `${DRAFT_URL}/apply`,
        {
          ...body,
          seen,
          ...(kept && { kept }),
          ...(notes?.length && { notes }),
        },
        { context: silent() }
      )
      .pipe(
        map(({ changeId, made, notesKept }) => ({
          ...nothingYet(draft),
          changeId,
          notesKept: notesKept === true,
          made: callers.map(caller => ({
            ref: caller.ref,
            role: caller.existing?.role ?? made[roleRef(caller)]?.roleId ?? NaN,
            key: made[keyRef(caller)]?.appId ?? null,
          })),
        }))
      );
  }

  /** On a server without drafts. A new key works once its values are covered,
   *  and nothing is left behind when a step before that fails. */
  private byHand(draft: ToSave): Observable<Saved> {
    const { body, callers } = draft;
    let problem: unknown = null;
    return this.serviceIds().pipe(
      switchMap(ids =>
        from(callers).pipe(
          // Nothing more is made after one that did not work.
          concatMap(caller =>
            problem
              ? of(null)
              : this.oneByHand(caller, body, ids).pipe(
                  catchError(error => {
                    problem = error;
                    return of(null);
                  })
                )
          ),
          reduce(
            (all, one, i) =>
              one
                ? {
                    ...all,
                    made: [...all.made, one.made],
                    failed: [...new Set([...all.failed, ...one.failed])],
                  }
                : { ...all, notMade: [...all.notMade, callers[i].name] },
            nothingYet(draft)
          )
        )
      ),
      switchMap(saved =>
        saved.made.length ? of(saved) : throwError(() => problem)
      )
    );
  }

  private oneByHand(
    caller: DraftCaller,
    body: DraftBody,
    ids: Map<string, number>
  ): Observable<{ made: Made; failed: After[] }> {
    const ref = roleRef(caller);
    const role = body.roles.find(one => one.ref === ref);
    const lines = role?.access.map(line => toRow(line, ids)) ?? [];
    const { existing } = caller;
    const columns = body.data.filter(one => one.role === ref);
    // Covered before it can be read. A role that is there is changed last, a
    // new key works last.
    const made$: Observable<Made> = existing
      ? of({ ref: caller.ref, role: existing.role, key: null }).pipe(
          switchMap(made =>
            this.cover(made, columns).pipe(
              switchMap(() =>
                this.changeRole(existing.role, caller.touched, lines, ids)
              ),
              map(() => made)
            )
          )
        )
      : this.makeRole(caller, lines).pipe(
          switchMap(made =>
            this.cover(made, columns).pipe(
              switchMap(() => this.start(made)),
              map(() => made),
              catchError(error =>
                this.remove(made).pipe(switchMap(() => throwError(() => error)))
              )
            )
          )
        );
    return made$.pipe(
      switchMap(made =>
        this.limit(made, body, ref).pipe(map(failed => ({ made, failed })))
      )
    );
  }

  private start({ key }: Made): Observable<unknown> {
    return key
      ? this.http.patch(
          `${URLS.APP}/${key}`,
          { isActive: true },
          { context: silent() }
        )
      : of(null);
  }

  /** The key is made by itself: one that comes with its role has no value. */
  private makeRole(caller: DraftCaller, rows: object[]): Observable<Made> {
    const name = caller.name.trim();
    const context = silent();
    return this.http
      .post<{ resource: Array<{ id: number }> }>(
        `${URLS.ROLES}?fields=id`,
        {
          resource: [{ name, isActive: true, roleServiceAccessByRoleId: rows }],
        },
        { context }
      )
      .pipe(
        switchMap(({ resource: [{ id: role }] }) =>
          this.http
            .post<{ resource: Array<{ id: number }> }>(
              `${URLS.APP}?fields=id`,
              {
                resource: [
                  {
                    name,
                    type: 0,
                    isActive: false,
                    roleId: role,
                    ...(caller.kind === 'agent' && { description: FOR_AGENT }),
                  },
                ],
              },
              { context }
            )
            .pipe(
              map(({ resource: [{ id: key }] }) => ({
                ref: caller.ref,
                role,
                key,
              })),
              catchError(error =>
                this.remove({ ref: caller.ref, role, key: null }).pipe(
                  switchMap(() => throwError(() => error))
                )
              )
            )
        )
      );
  }

  /** The lines of the APIs it is about are taken out and written new. */
  private changeRole(
    id: number,
    apis: string[],
    rows: object[],
    ids: Map<string, number>
  ): Observable<unknown> {
    const services = new Set(apis.map(api => ids.get(api)));
    return this.http
      .get<{
        roleServiceAccessByRoleId?: Array<{ id: number; serviceId: number }>;
      }>(`${URLS.ROLES}/${id}?related=role_service_access_by_role_id`, {
        context: silent(),
      })
      .pipe(
        switchMap(({ roleServiceAccessByRoleId: old = [] }) =>
          this.http.patch(
            `${URLS.ROLES}/${id}`,
            {
              roleServiceAccessByRoleId: [
                ...old
                  .filter(({ serviceId }) => services.has(serviceId))
                  .map(line => ({ ...line, roleId: null })),
                ...rows,
              ],
            },
            { context: silent() }
          )
        )
      );
  }

  private cover(
    { role, key }: Made,
    data: DraftBody['data']
  ): Observable<unknown> {
    if (!data.length) return of(null);
    // Without holding back, what nobody has decided about comes covered.
    const columns: ColumnValues[] = data.map(
      ({ service, table, column, gets }) => ({
        service,
        table,
        column,
        values: gets === 'real' ? 'real' : 'masked',
        ...(gets.startsWith('format:') && { format: gets.slice(7) }),
      })
    );
    if (key !== null) {
      return this.values.set([{ kind: 'key', id: `${key}`, columns }]);
    }
    // Values are set for a role by any of its callers.
    return this.values.read().pipe(
      switchMap(now => {
        const caller = now && callerOf(now, { role });
        return caller
          ? this.values.set([{ kind: caller.kind, id: caller.id, columns }])
          : throwError(() => new Error('giveAccess.values.notSet'));
      })
    );
  }

  private limit(
    { role }: Made,
    body: DraftBody,
    ref: string
  ): Observable<After[]> {
    const limit = body.limits.find(one => one.role === ref);
    if (!limit) return of([]);
    return this.http
      .post(
        URLS.LIMITS,
        {
          resource: [
            {
              name: `${body.name} ${limit.calls}/${limit.per}`,
              type: 'instance.role',
              roleId: role,
              rate: limit.calls,
              period: limit.per,
              isActive: true,
            },
          ],
        },
        { context: silent() }
      )
      .pipe(
        map((): After[] => []),
        catchError(() => of<After[]>(['limits']))
      );
  }

  private remove({ role, key }: Made): Observable<unknown> {
    const drop = (url: string) =>
      this.http
        .delete(url, { context: silent() })
        .pipe(catchError(() => of(null)));
    return (key ? drop(`${URLS.APP}/${key}`) : of(null)).pipe(
      switchMap(() => drop(`${URLS.ROLES}/${role}`))
    );
  }

  private serviceIds(): Observable<Map<string, number>> {
    return this.http
      .get<{
        resource: Array<{ id: number; name: string }>;
      }>(URLS.SYSTEM_SERVICE, {
        params: { fields: 'id,name', limit: 0 },
        context: silent(),
      })
      .pipe(
        map(
          ({ resource }) => new Map(resource.map(({ id, name }) => [name, id]))
        )
      );
  }

  /** The access is there; what follows cannot take it back. */
  private after(draft: ToSave, saved: Saved, only?: After): Observable<Saved> {
    const { changeId } = saved;
    const steps: Array<Observable<Partial<Saved>>> = [];
    const step = (name: After, run: () => Observable<Partial<Saved>>) => {
      if (only && only !== name) return;
      steps.push(
        defer(run).pipe(
          catchError(() => of({ failed: [name] } as Partial<Saved>))
        )
      );
    };
    const { ask } = draft;
    if (ask) {
      step('question', () =>
        this.ask(ask).pipe(map(question => ({ question })))
      );
    }
    for (const caller of draft.callers) {
      const made = saved.made.find(({ ref }) => ref === caller.ref);
      const name = draft.serverNames[caller.ref];
      if (caller.kind === 'agent' && !caller.existing && made && name) {
        step('agent', () =>
          this.agentServer(caller, made, name, changeId).pipe(
            map(id => ({ servers: { [caller.ref]: id } }))
          )
        );
      }
    }
    return from([of<Partial<Saved>>({}), ...steps]).pipe(
      concatMap(one => one),
      reduce(
        (all, one) => ({
          ...all,
          ...one,
          servers: { ...all.servers, ...one.servers },
          failed: [...all.failed, ...(one.failed ?? [])],
        }),
        saved
      ),
      last()
    );
  }

  /** One step again that did not work. */
  again(saved: Saved, step: After): Observable<Saved> {
    return this.after(
      saved.draft,
      { ...saved, failed: saved.failed.filter(one => one !== step) },
      step
    );
  }

  ask({
    contactId,
    service,
    columns,
    whatFor,
    name,
    send,
  }: AskSomebody): Observable<Question> {
    const named$: Observable<unknown> = name
      ? this.http.put(
          `${DECISION_URL}/decider`,
          { service, contactIds: [contactId] },
          { context: silent() }
        )
      : of(null);
    return named$.pipe(
      switchMap(() =>
        this.http.post<{
          id: number;
          answerBy: string;
          mailed: boolean;
          link: { token: string };
        }>(
          `${DECISION_URL}/question`,
          {
            service,
            contactId,
            whatFor,
            send,
            items: [{ who: null, kind: null, columns }],
          },
          { context: silent() }
        )
      ),
      map(({ id, answerBy, mailed, link }) => ({
        id,
        answerBy,
        mailed,
        token: link.token,
      }))
    );
  }

  /** What an agent connects to: a server that offers just what its role may
   *  use, and lets its key in. */
  agentServer(
    caller: DraftCaller,
    { role, key }: Made,
    name: string,
    changeId: string | null
  ): Observable<number> {
    const params = changeId ? { change_id: changeId } : undefined;
    const context = silent();
    const label = caller.name.trim();
    const writes = Object.values(caller.access).some(
      access =>
        // A server that is read-only has no tool to run a procedure.
        callsAny(access) ||
        [
          access.every,
          access.whole,
          ...Object.values(access.tables).map(({ verbs }) => verbs),
        ].some(verbs => verbs?.some(verb => verb !== 'read'))
    );
    return this.http
      .post<Created>(
        `${URLS.SYSTEM_SERVICE}?fields=id`,
        {
          resource: [
            {
              name,
              label,
              isActive: true,
              type: 'mcp',
              config: {
                exposedServices: Object.keys(caller.access),
                disabledTools: [],
                toolStyle: 'merged',
                lazyMode: 'auto',
                allowApiKeyAuth: true,
                allowWrites: writes,
                requireRoleAccess: true,
              },
            },
          ],
        },
        { params, context }
      )
      .pipe(
        map(({ resource }) => {
          const id = resource?.[0]?.id;
          if (!id) throw new HttpErrorResponse({ status: 500 });
          return id;
        }),
        switchMap(id =>
          forkJoin([
            this.http.patch(
              `${URLS.ROLES}/${role}`,
              { roleServiceAccessByRoleId: serverGrantRows(id, []) },
              { params, context }
            ),
            key
              ? this.http.patch(
                  `${URLS.APP}/${key}`,
                  { description: FOR_AGENT },
                  { params, context }
                )
              : of(null),
          ]).pipe(map(() => id))
        )
      );
  }
}

const nothingYet = (draft: ToSave): Saved => ({
  draft,
  changeId: null,
  notesKept: false,
  made: [],
  question: null,
  servers: {},
  failed: [],
  notMade: [],
});

function toRow(
  { service, component, can, filters, filterOp, requestorMask }: BodyLine,
  ids: Map<string, number>
): object {
  return {
    serviceId: ids.get(service),
    component,
    verbMask: maskOf(can),
    requestorMask,
    filters,
    filterOp: filterOp ?? 'AND',
  };
}
