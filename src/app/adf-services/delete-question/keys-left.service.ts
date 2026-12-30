import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { reaches } from 'src/app/shared/access/access-rule';
import { isForAgent } from 'src/app/shared/access/agent-mark';
import { Caller } from 'src/app/shared/access/access.types';
import { ServerConfig, opensFor } from 'src/app/shared/access/ai-agents';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { URLS } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { addressesIn } from 'src/app/adf-config/df-cors/cors-address';
import type { CorsConfigData } from 'src/app/shared/types/config';
import { RoleAlone, RoleAloneService } from './role-alone.service';

/** Groups of APIs that only pass on data kept elsewhere. */
const DATA_GROUPS = ['Database', 'Big Data', 'File', 'Excel'];

/** Named addresses only: "*" was there before any API. */
export function pagesFor(
  api: string,
  entries: ReadonlyArray<Pick<CorsConfigData, 'path' | 'origin' | 'enabled'>>
): string[] {
  const call = `api/v2/${api}/_table`;
  const covers = (path: string) => {
    const plain = path.replace(/^\/+/, '');
    return plain.endsWith('*')
      ? call.startsWith(plain.slice(0, -1))
      : plain === call;
  };
  return [
    ...new Set(
      entries
        .filter(({ enabled, path }) => enabled && covers(path))
        .flatMap(({ origin }) => addressesIn(origin))
        .filter(origin => origin !== '*')
    ),
  ];
}

/** What to say of an API that goes, as a translation key. */
export const apiNote = (group: string | null | undefined): string =>
  DATA_GROUPS.includes(group ?? '') ? 'deleteNote.data' : 'deleteNote.service';

/** The API or MCP server that is about to go. */
export interface Ending {
  id: number;
  name: string;
  /** An MCP server: it also passes on what a key may do with its APIs. */
  server?: boolean;
  /** It is deleted: keys that were only for it can go with it. */
  gone?: boolean;
}

export interface KeyRef {
  id: number;
  name: string;
  /** To be deleted, with its role, and not only stopped. */
  gone?: { role?: RoleAlone };
}

/** A key, and what it opens once the API is gone. */
export interface KeyLeft extends KeyRef {
  opens: string[];
  /** Its role covers every API there is. */
  all: boolean;
  /** Made for the agent that ends, and for nothing else. */
  made?: boolean;
  /** Nobody gets in with it: it is stopped, or its role is off. */
  off?: 'key' | 'role';
  /** The role that nothing but this key uses. */
  role?: RoleAlone;
}

/** An MCP server that offers the API, and whether it offers nothing else. */
export interface ServerLeft {
  name: string;
  label: string;
  empty: boolean;
}

/** Whether a key has nothing left to do, so that it can be deleted as well. */
export const canGo = (
  { opens, all, made }: KeyLeft,
  { gone }: Pick<Ending, 'gone'>
): boolean => !!gone && !all && (!!made || !opens.length);

interface Service {
  name: string;
  label: string | null;
  isActive?: boolean;
}

/** What the page that makes a server writes into the role it makes with it. */
export const FOR_SERVER = /^Reads through the MCP server /;

const offOf = ({ active, roleActive }: Caller): KeyLeft['off'] =>
  !active ? 'key' : !roleActive ? 'role' : undefined;

export function keysLeft(
  callers: Caller[],
  services: Service[],
  name: string,
  /** The APIs of an MCP server that lets in any key. */
  offers: string[] = [],
  server = false,
  /** With those that nobody gets in with at the moment. */
  all = false
): KeyLeft[] {
  // One that is switched off answers nobody.
  const others = services.filter(
    service => service.name !== name && service.isActive !== false
  );
  return callers
    .filter(
      ({ active, roleActive, rows }) =>
        (all || (active && roleActive)) &&
        [name, ...offers].some(service => reaches(rows, service))
    )
    .sort((a, b) => Number(!!offOf(a)) - Number(!!offOf(b)))
    .map(caller => {
      const { keyId, name: key, rows, description, roleDescription } = caller;
      const off = offOf(caller);
      const open = others.filter(service => reaches(rows, service.name));
      // A row for one API can take it out again.
      const all =
        rows.some(row => !row.service) && open.length === others.length;
      return {
        id: keyId,
        name: key,
        all,
        ...(off && { off }),
        ...(server &&
          !all &&
          reaches(rows, name) &&
          (isForAgent(description) ||
            FOR_SERVER.test(roleDescription ?? '')) && {
            made: true,
          }),
        opens: open.map(service => service.label || service.name),
      };
    });
}

/** Which keys keep working without an API, and stopping them with it. */
@Injectable({ providedIn: 'root' })
export class KeysLeftService {
  private http = inject(HttpClient);
  private callers = inject(DfCallersService);
  private roles = inject(RoleAloneService);

  /** Running MCP servers that name this API as one of theirs. */
  servers({ name, server }: Ending): Observable<ServerLeft[]> {
    if (server) return of([]);
    return this.http
      .get<{ resource?: Array<Service & { config?: ServerConfig }> }>(
        URLS.SYSTEM_SERVICE,
        {
          // A list with `fields` comes without the config.
          params: { filter: 'type=mcp', limit: 0 },
          context: silent(),
        }
      )
      .pipe(
        map(({ resource }) =>
          (resource ?? [])
            .filter(
              ({ isActive, config }) =>
                isActive !== false && config?.exposedServices?.includes(name)
            )
            .map(({ name, label, config }) => ({
              name,
              label: label || name,
              empty: config?.exposedServices?.length === 1,
            }))
        ),
        catchError(() => of([]))
      );
  }

  /** The rate limits on the API itself; the server deletes them with it. */
  limits({ id, gone }: Ending): Observable<string[]> {
    if (!gone) return of([]);
    return this.http
      .get<{ resource?: Array<{ name: string }> }>(URLS.LIMITS, {
        params: { filter: `service_id=${id}`, fields: 'name', limit: 0 },
        context: silent(),
      })
      .pipe(
        map(({ resource }) => (resource ?? []).map(({ name }) => name)),
        catchError(() => of([]))
      );
  }

  /** Addresses of web pages that may call the API and go on calling others: an
   *  entry is for a path, mostly for that of every API. */
  pages({ name, server, gone }: Ending): Observable<string[]> {
    if (!gone || server) return of([]);
    return this.http
      .get<{ resource?: CorsConfigData[] }>(URLS.SYSTEM_CORS, {
        context: silent(),
      })
      .pipe(
        map(({ resource }) => pagesFor(name, resource ?? [])),
        // Not for this person.
        catchError(() => of([]))
      );
  }

  /** Null when the keys, their roles or the APIs could not be read. */
  of(ending: Ending): Observable<KeyLeft[] | null> {
    return forkJoin([
      this.callers.all(true),
      this.http.get<{ resource?: Service[] }>(URLS.SYSTEM_SERVICE, {
        params: { fields: 'name,label,is_active', sort: 'label', limit: 0 },
        context: silent(),
      }),
      ending.server ? this.offers(ending.id) : of([]),
      this.servers(ending),
    ]).pipe(
      map(([callers, { resource }, offers, servers]) =>
        !resource || callers.some(caller => caller.accessKnown === false)
          ? null
          : keysLeft(
              callers,
              // One that offered only this API opens nothing without it.
              resource.filter(
                service =>
                  !servers.some(
                    ({ name, empty }) => empty && name === service.name
                  )
              ),
              ending.name,
              offers,
              ending.server,
              ending.gone
            )
      ),
      switchMap(keys => {
        const going = keys?.filter(key => canGo(key, ending)) ?? [];
        return keys && going.length
          ? this.roles
              .of(going.map(({ id }) => id))
              .pipe(
                map(roles =>
                  keys.map(key =>
                    going.includes(key) && roles.has(key.id)
                      ? { ...key, role: roles.get(key.id) }
                      : key
                  )
                )
              )
          : of(keys);
      }),
      catchError(() => of(null))
    );
  }

  private offers(id: number): Observable<string[]> {
    return this.http
      .get<{
        config?: ServerConfig;
      }>(`${URLS.SYSTEM_SERVICE}/${id}`, { context: silent() })
      .pipe(map(({ config }) => opensFor(config)));
  }

  /** Stops or deletes them. Emits the names of those that are still there. */
  stop(keys: KeyRef[]): Observable<string[]> {
    if (!keys.length) return of([]);
    return forkJoin(
      keys.map(key => (key.gone ? this.remove(key) : this.halt(key)))
    ).pipe(
      switchMap(names => {
        // A role goes once, and not while one of its keys is still there.
        const roles = new Map(
          keys.flatMap(({ gone }) =>
            gone?.role ? [[gone.role.id, gone.role] as const] : []
          )
        );
        keys.forEach(({ gone }, i) => {
          if (gone?.role && names[i]) roles.delete(gone.role.id);
        });
        if (!roles.size) return of(names);
        return forkJoin(
          [...roles.values()].map(({ id, name }) =>
            this.roles.remove(id).pipe(map(done => (done ? null : name)))
          )
        ).pipe(map(left => [...names, ...left]));
      }),
      map(names => names.filter((name): name is string => name !== null)),
      tap(() => this.callers.all(true).subscribe({ error: () => undefined }))
    );
  }

  private halt({ id, name }: KeyRef): Observable<string | null> {
    return this.http
      .patch<{
        isActive?: boolean;
      }>(
        `${URLS.APP}/${id}`,
        { isActive: false },
        { params: { fields: 'id,is_active' }, context: silent() }
      )
      .pipe(
        map(saved => (saved?.isActive === false ? null : name)),
        catchError(() => of(name))
      );
  }

  private remove({ id, name }: KeyRef): Observable<string | null> {
    return this.http.delete(`${URLS.APP}/${id}`, { context: silent() }).pipe(
      map(() => null),
      catchError(() => of(name))
    );
  }
}
