/**
 * Everything the pages of one MCP server need to say what a client can do:
 * its roles and their keys, the tables behind its APIs and where personal
 * data sits. Read once per server and shared by the tabs.
 */
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, shareReplay } from 'rxjs';
import { AccessRow } from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { looksPersonal } from 'src/app/shared/access/personal-data';
import { McpAgentApiService } from './mcp-agent-api.service';
import {
  DfMcpAccessApiService,
  McpAccess,
  McpRole,
} from './mcp-access-api.service';
import { McpBackendService } from './mcp-effective';
import { specsFor } from './mcp-access';
import { ADMIN_ROWS, AgentReach, toAccessRows } from './mcp-reach';
import { McpEditorStore } from './mcp-store';

/** Somebody a client can connect as. */
export interface Identity {
  id: string;
  roleId: number | null;
  /** The role; "An administrator" for the one without. */
  name: string;
  keyId: number | null;
  keyName: string;
  apiKey: string;
  rows: AccessRow[];
}

export const ADMIN_IDENTITY: Identity = {
  id: 'admin',
  roleId: null,
  name: 'An administrator',
  keyId: null,
  keyName: '',
  apiKey: '',
  rows: ADMIN_ROWS,
};

/** Where personal data was found, or is likely by name. */
export interface PersonalTable {
  api: string;
  table: string;
  columns: string[];
}

export interface McpContext {
  /** Null when the list of keys could not be read. */
  callers: Caller[] | null;
  access: McpAccess | null;
  /** Those that may connect, the ones with a key first. */
  identities: Identity[];
  tables: Map<string, string[] | null>;
  personal: PersonalTable[];
  /** Null when not known. */
  maskingOn: boolean | null;
}

/** The APIs behind the saved server. */
export function savedApis(store: McpEditorStore): McpBackendService[] {
  return store.savedCfg.exposedServices
    .map(name => store.backendServices.find(s => s.name === name))
    .filter((s): s is McpBackendService => !!s && s.active);
}

export function identitiesOf(
  serverId: number,
  requireRole: boolean,
  roles: McpRole[],
  callers: Caller[],
  names: ReadonlyMap<number, string>
): Identity[] {
  const out: Identity[] = [];
  for (const role of roles) {
    if (role.isActive === false) continue;
    const granted = specsFor(role.rows, [serverId])[serverId].level !== 'none';
    if (requireRole && !granted) continue;
    const rows = toAccessRows(role.rows, names);
    const keys = callers.filter(
      c => c.roleId === role.id && c.active && !!c.apiKey
    );
    for (const key of keys) {
      out.push({
        id: `key-${key.keyId}`,
        roleId: role.id,
        name: role.name,
        keyId: key.keyId,
        keyName: key.name,
        apiKey: key.apiKey,
        rows,
      });
    }
    if (!keys.length) {
      out.push({
        id: `role-${role.id}`,
        roleId: role.id,
        name: role.name,
        keyId: null,
        keyName: '',
        apiKey: '',
        rows,
      });
    }
  }
  return out.sort(
    (a, b) =>
      Number(!!b.apiKey) - Number(!!a.apiKey) || a.name.localeCompare(b.name)
  );
}

export function identityLabel(who: Identity): string {
  return who.keyName && who.keyName !== who.name
    ? `${who.keyName}, as ${who.name}`
    : who.name;
}

/** Tables with personal data that this reach opens for reading. */
export function personalIn(
  reach: AgentReach,
  personal: PersonalTable[]
): PersonalTable[] {
  return personal.filter(p =>
    reach.apis.some(api => api.name === p.api && api.reads.includes(p.table))
  );
}

@Injectable({ providedIn: 'root' })
export class McpContextService {
  private api = inject(McpAgentApiService);
  private accessApi = inject(DfMcpAccessApiService);
  private callers = inject(DfCallersService);
  private cache = new WeakMap<
    McpEditorStore,
    { key: string; context$: Observable<McpContext> }
  >();

  /** Ask once the services are loaded. `fresh` after access has changed. */
  load(store: McpEditorStore, fresh = false): Observable<McpContext> {
    const apis = savedApis(store);
    const key = JSON.stringify([
      apis.map(a => a.name),
      store.savedCfg.requireRoleAccess,
    ]);
    const known = this.cache.get(store);
    if (!fresh && known?.key === key) return known.context$;
    const context$ = this.read(store, apis, fresh).pipe(shareReplay(1));
    this.cache.set(store, { key, context$ });
    return context$;
  }

  /** Tables with personal data of these APIs. */
  personal(apis: McpBackendService[]): Observable<PersonalTable[]> {
    return this.api
      .personal(apis.filter(a => a.kind === 'db').map(a => a.name))
      .pipe(
        map(found =>
          [...found].flatMap(([api, tables]) =>
            [...tables]
              .filter(([, columns]) => columns.length)
              .map(([table, columns]) => ({ api, table, columns }))
          )
        )
      );
  }

  private read(
    store: McpEditorStore,
    apis: McpBackendService[],
    fresh: boolean
  ): Observable<McpContext> {
    const dbs = apis.filter(a => a.kind === 'db').map(a => a.name);
    const names = new Map(
      store.backendServices
        .filter(s => s.id != null)
        .map(s => [s.id as number, s.name])
    );
    return forkJoin({
      callers: this.callers.all(fresh).pipe(catchError(() => of(null))),
      access: this.accessApi.access(store.service.id),
      roles: this.accessApi.roles(),
      tables: this.api.tables(dbs),
      personal: this.personal(apis),
      maskingOn: this.api.maskingOn(),
    }).pipe(
      map(({ callers, access, roles, tables, personal, maskingOn }) => ({
        callers,
        access,
        identities: identitiesOf(
          store.service.id,
          store.savedCfg.requireRoleAccess,
          roles,
          callers ?? [],
          names
        ),
        tables,
        // Nothing scanned: a name such as "patients_ssn" still says enough.
        personal: personal.length
          ? personal
          : [...tables].flatMap(([api, list]) =>
              (list ?? [])
                .filter(looksPersonal)
                .map(table => ({ api, table, columns: [] }))
            ),
        maskingOn,
      }))
    );
  }
}
